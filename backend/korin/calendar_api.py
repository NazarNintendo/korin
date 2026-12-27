from collections.abc import AsyncIterator
from datetime import datetime
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import Field

from .calendar_events import (
    Match,
    event_fields,
    match_series,
    name_keys,
    new_event,
)
from .google_calendar import CALLBACK, CHANGED, GoogleCalendar, OAuthClient
from .models import CalendarEntry, CalendarKind, CalendarLink, CalendarSeries, Model
from .repository import (
    Repository,
    calendar_links,
    calendar_people,
    check_calendar_entry,
    check_calendar_link,
    get_person,
    save_calendar_links,
    unlink_calendar,
)
from .storage import ArchiveError

router = APIRouter(prefix="/api/calendar")
COOKIE = "korin_calendar_state"


def repository(request: Request) -> Repository:
    result: Repository = request.app.state.repository
    return result


async def session(request: Request) -> AsyncIterator[GoogleCalendar]:
    # Require a non-simple same-origin request. Only Google's state-bound callback is exempt.
    if request.url.path != CALLBACK and request.headers.get("X-Korin-Calendar") != "1":
        raise ArchiveError(403, "Open Google Calendar from Korin.")
    async with request.app.state.calendar_lock:
        yield request.app.state.calendar


Repo = Annotated[Repository, Depends(repository)]
Google = Annotated[GoogleCalendar, Depends(session)]


@router.post("/oauth")
async def begin(
    request: Request, response: Response, client: OAuthClient, google: Google
) -> dict[str, str]:
    url, state = google.begin(request.headers.get("origin", ""), client)
    response.set_cookie(
        COOKIE, state, httponly=True, samesite="lax", path=CALLBACK, max_age=600
    )
    return {"url": url}


@router.get("/oauth/callback")
async def finish(
    request: Request, google: Google, code: str = "", state: str = ""
) -> RedirectResponse:
    try:
        await google.finish(code, state, request.cookies.get(COOKIE, ""))
        result = "connected"
    except ArchiveError as exc:
        result = "calendars" if exc.status == 409 else "failed"
    response = RedirectResponse(f"/#calendar={result}", status_code=303)
    response.delete_cookie(COOKIE, path=CALLBACK)
    return response


@router.delete("/oauth", status_code=204)
async def disconnect(google: Google) -> None:
    google.disconnect()


class LinkedSeries(Model):
    entry: CalendarEntry
    series: CalendarSeries


class CalendarState(Model):
    connected: bool
    links: list[LinkedSeries]


@router.get("/people/{person_id}")
async def status(person_id: UUID, repo: Repo, google: Google) -> CalendarState:
    links = await repo.read(calendar_links, str(person_id))
    return CalendarState(
        connected=bool(google.connection),
        links=[LinkedSeries(entry=link.entry, series=link.series) for link in links],
    )


class Suggestion(Model):
    person_id: UUID
    reason: Match


class Choice(Model):
    series: CalendarSeries
    matches: list[Suggestion]


class Candidate(Model):
    entry: CalendarEntry
    aliases: list[str]


class Review(Model):
    people: list[Candidate]
    choices: list[Choice]


@router.get("/review/{kind}")
async def review(
    kind: CalendarKind, repo: Repo, google: Google, person_id: UUID | None = None
) -> Review:
    links = [
        link for link in await repo.read(calendar_links) if link.entry.kind == kind
    ]
    occupied = {link.entry.person_id for link in links}
    taken = {
        link.series.event_id
        for link in links
        if link.calendar_id == google.calendar_id(kind)
    }
    people = (
        [await repo.read(get_person, str(person_id))]
        if person_id
        else await repo.read(calendar_people)
    )
    candidates: list[Candidate] = []
    keys = {}
    for person in people:
        entry = CalendarEntry.for_person(person, kind)
        if entry and person.id not in occupied:
            candidates.append(Candidate(entry=entry, aliases=person.aliases))
            keys[person.id] = name_keys(person, entry)
    if person_id and not candidates:
        raise ArchiveError(409, "Review the current name and exact date in Korin.")
    choices: list[Choice] = []
    for series in await google.series(kind):
        if series.event_id in taken:
            continue
        matches = []
        for candidate in candidates:
            entry = candidate.entry
            reason = match_series(keys[entry.person_id], entry, series)
            if reason:
                matches.append(Suggestion(person_id=entry.person_id, reason=reason))
        matches.sort(key=lambda m: ("strong", "name", "date").index(m.reason))
        choices.append(Choice(series=series, matches=matches))
    choices.sort(
        key=lambda item: (
            0
            if item.matches and item.matches[0].reason == "strong"
            else 1
            if item.matches
            else 2,
            item.series.title.casefold(),
        )
    )
    return Review(people=candidates, choices=choices)


class Selection(Model):
    entry: CalendarEntry
    event_id: str
    etag: str


@router.post("/link/{kind}", status_code=204)
async def link_existing(
    kind: CalendarKind,
    selections: Annotated[list[Selection], Field(min_length=1)],
    repo: Repo,
    google: Google,
) -> None:
    # Re-read the masters, never trust event links or dates supplied by the browser.
    masters = {s.event_id: s for s in await google.series(kind)}
    links = []
    for item in selections:
        series = masters.get(item.event_id)
        if not series or item.entry.kind != kind or series.etag != item.etag:
            raise ArchiveError(409, CHANGED)
        links.append(
            CalendarLink(
                calendar_id=google.calendar_id(kind), entry=item.entry, series=series
            )
        )
    await repo.write(save_calendar_links, links)


@router.post("/create", status_code=204)
async def create(
    entry: CalendarEntry,
    repo: Repo,
    google: Google,
    creation_id: Annotated[UUID | None, Header()] = None,
) -> None:
    await repo.write(check_calendar_entry, entry, None)
    calendar_id = google.calendar_id(entry.kind)
    year = datetime.now(ZoneInfo("Europe/Kyiv")).year
    payload = new_event(entry, year, creation_id)
    person = await repo.read(get_person, str(entry.person_id))
    keys = name_keys(person, entry)
    for series in await google.series(entry.kind):
        if (
            series.event_id == payload["id"]
            or match_series(keys, entry, series) == "strong"
        ):
            raise ArchiveError(
                409, "A matching series already exists. Review existing events."
            )
    series, _ = await google.event(entry.kind, "POST", payload=payload)
    link = CalendarLink(calendar_id=calendar_id, entry=entry, series=series)
    await repo.write(save_calendar_links, [link])


async def existing(
    repo: Repository, google: GoogleCalendar, person_id: UUID, kind: CalendarKind
) -> CalendarLink:
    for link in await repo.read(calendar_links, str(person_id)):
        if link.entry.kind == kind and link.calendar_id == google.calendar_id(kind):
            return link
    raise ArchiveError(409, "Calendar links changed. Review the matches again.")


@router.get("/people/{person_id}/{kind}")
async def fetch_series(
    person_id: UUID, kind: CalendarKind, repo: Repo, google: Google
) -> CalendarSeries | None:
    link = await existing(repo, google, person_id, kind)
    return await google.current(kind, link.series.event_id)


@router.post("/update", status_code=204)
async def update(selection: Selection, repo: Repo, google: Google) -> None:
    entry = selection.entry
    previous = await existing(repo, google, entry.person_id, entry.kind)
    if previous.series.event_id != selection.event_id:
        raise ArchiveError(409, CHANGED)
    await repo.write(check_calendar_entry, entry, previous)
    series, description = await google.event(entry.kind, "GET", selection.event_id)
    if not series.editable or series.etag != selection.etag:
        raise ArchiveError(409, CHANGED)
    fields = event_fields(entry, series.start.year, description)
    if fields["start"]["date"] == series.start.isoformat():
        del fields["start"], fields["end"]
    else:
        fields["recurrence"] = ["RRULE:FREQ=YEARLY"]
    updated, _ = await google.event(
        entry.kind, "PATCH", series.event_id, fields, series.etag
    )
    link = CalendarLink(calendar_id=previous.calendar_id, entry=entry, series=updated)
    await repo.write(save_calendar_links, [link], previous)


@router.delete("/people/{person_id}/{kind}/{event_id}", status_code=204)
async def delete_series(
    person_id: UUID,
    kind: CalendarKind,
    event_id: str,
    repo: Repo,
    google: Google,
    if_match: Annotated[str, Header(min_length=1)],
) -> None:
    previous = await existing(repo, google, person_id, kind)
    if previous.series.event_id != event_id:
        raise ArchiveError(409, CHANGED)
    series = await google.current(kind, event_id)
    if series is not None:
        if not series.editable or series.etag != if_match:
            raise ArchiveError(409, CHANGED)
        await repo.write(check_calendar_link, str(person_id), kind, previous)
        await google.delete_series(kind, series)
    elif if_match != "missing":
        raise ArchiveError(409, CHANGED)
    await repo.write(unlink_calendar, previous)
