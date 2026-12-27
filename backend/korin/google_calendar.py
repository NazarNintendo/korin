"""Single-user OAuth and the narrow subset of the Google Calendar API Korin needs."""

import base64
import hashlib
import os
import re
import secrets
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode

import httpx
from pydantic import Field, SecretStr, ValidationError

from .calendar_events import CALENDARS, parse_series
from .models import CalendarKind, CalendarSeries, Model
from .storage import ArchiveError

AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"
API = "https://www.googleapis.com/calendar/v3"
CALLBACK = "/api/calendar/oauth/callback"
SCOPES = " ".join(
    "https://www.googleapis.com/auth/calendar." + scope
    for scope in ("events.owned", "calendarlist.readonly")
)
RECONNECT = "Connect Google Calendar again."
CHANGED = "This series changed. Review it again."


class OAuthClient(Model):
    client_id: str = Field(pattern=r"^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$")
    client_secret: SecretStr = Field(min_length=1, max_length=1024)


class Connection(Model):
    client_id: str
    client_secret: str
    refresh_token: str
    calendars: dict[CalendarKind, str]


@dataclass
class Pending:
    client: OAuthClient
    redirect: str
    state: str
    verifier: str
    expires: float


class GoogleCalendar:
    def __init__(self, http: httpx.AsyncClient, directory: Path) -> None:
        self.http = http
        self.file = directory / "connection.json"
        self.pending: Pending | None = None
        self.token = ""
        self.expires = 0.0
        self.connection: Connection | None = None
        try:
            self.connection = Connection.model_validate_json(self.file.read_bytes())
        except (OSError, ValidationError):
            # The family archive is usable even when Calendar isn't configured.
            pass

    def begin(self, origin: str, client: OAuthClient) -> tuple[str, str]:
        if not re.fullmatch(r"http://(?:127\.0\.0\.1|localhost)(?::\d{1,5})?", origin):
            raise ArchiveError(
                400, "Use Korin on localhost to connect Google Calendar."
            )
        self.pending = pending = Pending(
            client,
            origin + CALLBACK,
            secrets.token_urlsafe(32),
            secrets.token_urlsafe(64),
            time.monotonic() + 600,
        )
        challenge = base64.urlsafe_b64encode(
            hashlib.sha256(pending.verifier.encode()).digest()
        )
        query = urlencode(
            {
                "response_type": "code",
                "client_id": client.client_id,
                "redirect_uri": pending.redirect,
                "scope": SCOPES,
                "access_type": "offline",
                "prompt": "consent select_account",
                "state": pending.state,
                "code_challenge": challenge.rstrip(b"="),
                "code_challenge_method": "S256",
            }
        )
        return f"{AUTH}?{query}", pending.state

    async def _request(self, method: str, url: str, **kwargs: Any) -> dict[str, Any]:
        try:
            response = await self.http.request(method, url, **kwargs)
            if response.status_code == 401 or (
                url == TOKEN and response.status_code == 400
            ):
                self.token = ""
                raise ArchiveError(401, RECONNECT)
            if response.status_code in {404, 410}:
                raise ArchiveError(
                    404, "The linked Google Calendar series is unavailable."
                )
            if response.status_code in {409, 412}:
                raise ArchiveError(409, CHANGED)
            if response.status_code == 403:
                raise ArchiveError(
                    403, "Check the Calendar API and account permissions."
                )
            response.raise_for_status()
            if method == "DELETE":
                return {}
            result = response.json()
            if isinstance(result, dict):
                return result
        except (httpx.HTTPError, ValueError):
            pass
        raise ArchiveError(503, "Google Calendar is unavailable. Try again.")

    async def _pages(self, url: str, token: str, **params: str) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        while True:
            data = await self._request(
                "GET",
                url,
                params=params,
                headers={"Authorization": f"Bearer {token}"},
            )
            items.extend(data.get("items", []))
            if not data.get("nextPageToken"):
                return items
            params["pageToken"] = data["nextPageToken"]

    async def finish(self, code: str, state: str, cookie: str) -> None:
        pending = self.pending
        if (
            not pending
            or not code
            or pending.expires < time.monotonic()
            or pending.state != state
            or cookie != state
        ):
            raise ArchiveError(400, RECONNECT)
        self.pending = None
        tokens = await self._request(
            "POST",
            TOKEN,
            data={
                "client_id": pending.client.client_id,
                "client_secret": pending.client.client_secret.get_secret_value(),
                "redirect_uri": pending.redirect,
                "grant_type": "authorization_code",
                "code": code,
                "code_verifier": pending.verifier,
            },
        )
        if not tokens.get("refresh_token") or not tokens.get("access_token"):
            raise ArchiveError(401, RECONNECT)
        if "scope" in tokens and not set(SCOPES.split()).issubset(
            tokens["scope"].split()
        ):
            raise ArchiveError(403, RECONNECT)
        calendars = await self._pages(
            f"{API}/users/me/calendarList",
            tokens["access_token"],
            minAccessRole="owner",
            showHidden="true",
            fields="nextPageToken,items(id,summary,accessRole,primary)",
        )
        ids: dict[CalendarKind, str] = {}
        for kind, title in CALENDARS.items():
            matches = [
                item["id"]
                for item in calendars
                if item.get("accessRole") == "owner"
                and not item.get("primary")
                and item.get("summary") == title
            ]
            if len(matches) != 1:
                raise ArchiveError(409, "Check the two calendar names and ownership.")
            ids[kind] = matches[0]
        connection = Connection(
            client_id=pending.client.client_id,
            client_secret=pending.client.client_secret.get_secret_value(),
            refresh_token=tokens["refresh_token"],
            calendars=ids,
        )
        try:
            self.file.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(
                dir=self.file.parent, delete=False
            ) as stream:
                stream.write(connection.model_dump_json().encode())
            os.replace(stream.name, self.file)
        except OSError:
            raise ArchiveError(503, "Could not save the Google connection.") from None
        self.connection = connection
        self._cache(tokens)

    def _cache(self, tokens: dict[str, Any]) -> None:
        self.token = tokens["access_token"]
        self.expires = time.monotonic() + int(tokens.get("expires_in", 3600)) - 60

    def disconnect(self) -> None:
        self.file.unlink(missing_ok=True)
        self.connection = None
        self.pending = None
        self.token = ""

    def calendar_id(self, kind: CalendarKind) -> str:
        if not self.connection:
            raise ArchiveError(401, RECONNECT)
        return self.connection.calendars[kind]

    async def _access_token(self) -> str:
        connection = self.connection
        if not connection:
            raise ArchiveError(401, RECONNECT)
        if not self.token or time.monotonic() >= self.expires:
            tokens = await self._request(
                "POST",
                TOKEN,
                data={
                    "grant_type": "refresh_token",
                    "client_id": connection.client_id,
                    "client_secret": connection.client_secret,
                    "refresh_token": connection.refresh_token,
                },
            )
            if connection != self.connection or not tokens.get("access_token"):
                raise ArchiveError(401, RECONNECT)
            self._cache(tokens)
        return self.token

    def _url(self, kind: CalendarKind, event_id: str | None = None) -> str:
        url = f"{API}/calendars/{quote(self.calendar_id(kind), safe='')}/events"
        if event_id is None:
            return url
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", event_id):
            raise ArchiveError(400, "Invalid event ID.")
        return f"{url}/{event_id}"

    async def series(self, kind: CalendarKind) -> list[CalendarSeries]:
        items = await self._pages(
            self._url(kind),
            await self._access_token(),
            singleEvents="false",
            showDeleted="false",
            maxResults="2500",
            fields=(
                "nextPageToken,items(id,etag,summary,description,start,end,recurrence,"
                "htmlLink,status,eventType,recurringEventId,originalStartTime,locked,attendees(self))"
            ),
        )
        return [s for item in items if (s := parse_series(item, kind))]

    async def current(self, kind: CalendarKind, event_id: str) -> CalendarSeries | None:
        try:
            series, _ = await self.event(kind, "GET", event_id)
            return series
        except ArchiveError as exc:
            if exc.status != 404:
                raise
        # A 404 may mean the whole calendar is inaccessible. Verify access before
        # offering to clear a link left over from an interrupted deletion.
        await self._request(
            "GET",
            self._url(kind),
            headers={"Authorization": f"Bearer {await self._access_token()}"},
            params={"maxResults": "1", "fields": "kind"},
        )
        return None

    async def delete_series(self, kind: CalendarKind, series: CalendarSeries) -> None:
        await self._request(
            "DELETE",
            self._url(kind, series.event_id),
            headers={
                "Authorization": f"Bearer {await self._access_token()}",
                "If-Match": series.etag,
            },
        )

    async def event(
        self,
        kind: CalendarKind,
        method: str,
        event_id: str | None = None,
        payload: dict[str, Any] | None = None,
        etag: str | None = None,
    ) -> tuple[CalendarSeries, str]:
        headers = {"Authorization": f"Bearer {await self._access_token()}"}
        if etag:
            headers["If-Match"] = etag
        data = await self._request(
            method,
            self._url(kind, event_id),
            headers=headers,
            json=payload,
        )
        if method == "GET" and data.get("status") == "cancelled":
            raise ArchiveError(404, "The linked Google Calendar series is unavailable.")
        series = parse_series(data, kind)
        if not series or (event_id and event_id != series.event_id):
            raise ArchiveError(409, "Choose a yearly all-day series.")
        return series, data.get("description", "")
