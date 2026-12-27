import asyncio
from datetime import date
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from korin.calendar_events import (
    event_fields,
    match_series,
    name_keys,
    new_event,
    parse_series,
)
from korin.google_calendar import API, TOKEN, Connection, GoogleCalendar, OAuthClient
from korin.models import CalendarEntry, Person
from korin.storage import ArchiveError


def person(**overrides):
    return Person.model_validate(
        {
            "id": uuid4(),
            "given_name": "Олена",
            "surname": "Навчальна",
            "patronymic": "Юріївна",
            "birth_surname": "Умовна",
            "sex": "female",
            "aliases": ["Гелена", "Оленка Тестова"],
            "birth": {
                "qualifier": "exact",
                "start": {"year": 1980, "month": 2, "day": 29},
            },
            **overrides,
        }
    )


def master(**overrides):
    return {
        "id": "testseries",
        "etag": '"1"',
        "htmlLink": "https://calendar.google.com/event?eid=sample",
        "summary": "Олена Умовна",
        "description": "Date of birth: 29.02.1980\n\nExtra notes",
        "start": {"date": "2024-02-29"},
        "end": {"date": "2024-03-01"},
        "recurrence": ["RRULE:FREQ=YEARLY"],
        **overrides,
    }


@pytest.mark.parametrize(
    "birth",
    [
        {},
        {"qualifier": "exact", "start": {"year": 1990}},
        {"qualifier": "exact", "start": {"year": 1990, "month": 5}},
        *[
            {"qualifier": q, "start": {"year": 1990, "month": 5, "day": 1}}
            for q in ("circa", "before", "after")
        ],
        {
            "qualifier": "range",
            "start": {"year": 1990, "month": 5, "day": 1},
            "end": {"year": 1991},
        },
    ],
)
def test_calendar_requires_day_precision(birth):
    record = person(birth=birth)
    assert CalendarEntry.for_person(record, "birth") is None
    assert CalendarEntry.for_person(record, "death") is None


@pytest.mark.parametrize(
    "name",
    [
        "Олена Умовна",
        "УМОВНА Олена Юріївна",
        "Гелена Навчальна",
        "Оленка Тестова",
        "Олена Юріївна Навчальна (Умовна)",
        "Навчальна Олена",
    ],
)
def test_backfill_uses_aliases_birth_surnames_and_original_year(name):
    record = person()
    entry = CalendarEntry.for_person(record, "birth")
    keys = name_keys(record, entry)
    series = parse_series(master(summary=name), "birth")
    assert series.day == date(1980, 2, 29)
    assert match_series(keys, entry, series) == "strong"
    assert (
        match_series(keys, entry, series.model_copy(update={"day": date(1984, 2, 29)}))
        == "name"
    )
    assert (
        match_series(keys, entry, series.model_copy(update={"title": "Other person"}))
        == "date"
    )
    assert parse_series(master(), "death").day is None


@pytest.mark.parametrize(
    "changes",
    [
        {"status": "cancelled"},
        {"recurringEventId": "parent"},
        {"originalStartTime": {"date": "2024-02-29"}},
        {"recurrence": []},
        {"recurrence": ["RRULE:FREQ=WEEKLY"]},
        {"start": {"dateTime": "2024-02-29T00:00Z"}},
        {"htmlLink": "https://example.org/calendar/"},
    ],
)
def test_ignore_instances_and_unrelated_events(changes):
    assert parse_series(master(**changes), "birth") is None


def test_create_and_update_calendar_format():
    entry = CalendarEntry.for_person(person(), "birth")
    assert entry.name == "Олена Юріївна Навчальна"
    assert (
        CalendarEntry.for_person(
            person(given_name=None, patronymic=None, surname=None), "birth"
        )
        is None
    )
    creation = uuid4()
    event = new_event(entry, 2026, creation)
    assert event["start"] == {"date": "2028-02-29"}
    assert event["end"] == {"date": "2028-03-01"}
    assert (
        event["description"]
        == "<b>Date of birth:</b> 29.02.1980<br><b>Origin:</b> korin"
    )
    assert parse_series(master(**event), "birth").day == entry.day
    assert event["recurrence"] == ["RRULE:FREQ=YEARLY"]
    assert event["transparency"] == "transparent"
    assert event["reminders"] == {
        "useDefault": False,
        "overrides": [{"method": "popup", "minutes": m} for m in (9540, 900, 0)],
    }
    death = entry.model_copy(update={"kind": "death", "day": date(2020, 12, 31)})
    assert (
        new_event(entry, 2027, creation)["id"]
        == event["id"]
        != new_event(death, 2027, creation)["id"]
    )
    assert new_event(entry, 2027, uuid4())["id"] != event["id"]
    changes = event_fields(death, 2025, "Date of death: 18.11.2021\r\n\r\nExtra notes")
    assert (
        changes["description"]
        == "<b>Date of death:</b> 31.12.2020<br><b>Origin:</b> korin<br>Extra notes"
    )
    assert changes["end"] == {"date": "2026-01-01"}
    assert "reminders" not in changes
    assert not parse_series(master(attendees=[{}]), "birth").editable


@pytest.mark.parametrize(
    "header",
    [
        "<b>Date of birth:</b> 07.08.1970<br><b>Origin:</b> Google form<br>",
        "<strong>Date of birth:</strong>&nbsp;07.08.1970<BR/><b>Origin:</b> korin<br />",
        "**Date of birth:** 07.08.1970  \n**Origin:** Google form\n",
        "Date of birth: 07.08.1970\r\n",
        "<div>Date of birth: 07.08.1970</div><div>Origin: Google form</div>",
        "",
    ],
)
def test_sync_replaces_managed_lines_and_keeps_form_comments(header):
    entry = CalendarEntry.for_person(person(), "birth")
    comment = "A &amp; B<br>Another <i>note</i><br>Origin: family archive"
    before = header + comment
    assert parse_series(master(description=before), "birth").day == (
        date(1970, 8, 7) if header else None
    )
    updated = event_fields(entry, 2024, before)
    assert updated["description"] == (
        "<b>Date of birth:</b> 29.02.1980<br><b>Origin:</b> korin<br>" + comment
    )
    assert event_fields(entry, 2024, updated["description"]) == updated


def test_comment_can_quote_a_managed_line():
    entry = CalendarEntry.for_person(person(), "birth")
    header = "<b>Date of birth:</b> 29.02.1980<br><b>Origin:</b> "
    comment = "<br>From the old invitation:<br>Origin: Google form<br>Date of birth: 12.12.1980"
    description = header + "Google form" + comment
    synced = event_fields(entry, 2028, description)["description"]
    assert synced == header + "korin" + comment
    assert event_fields(entry, 2028, synced)["description"] == synced


def test_delete_sends_version_to_google_and_accepts_empty_response(tmp_path):
    replies = [412, 204]

    def handle(request: httpx.Request):
        assert request.method == "DELETE"
        assert str(request.url) == API + "/calendars/birth/events/testseries"
        assert request.headers["if-match"] == '"1"'
        assert request.headers["authorization"] == "Bearer test"
        return httpx.Response(replies.pop(0))

    async def verify():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http:
            google = GoogleCalendar(http, tmp_path)
            google.connection = Connection(
                client_id="fixture",
                client_secret="fixture",
                refresh_token="fake",
                calendars={"birth": "birth", "death": "death"},
            )
            google._cache({"access_token": "test"})
            series = parse_series(master(), "birth")
            with pytest.raises(ArchiveError) as err:
                await google.delete_series("birth", series)
            assert err.value.status == 409
            await google.delete_series("birth", series)
            assert not replies

    asyncio.run(verify())


def test_oauth_state_pagination_refresh_and_disconnect(tmp_path):
    def handle(request: httpx.Request):
        url = str(request.url).split("?")[0]
        if url == TOKEN:
            values = parse_qs(request.content.decode())
            if values["grant_type"] == ["authorization_code"]:
                assert values["code_verifier"]
                return httpx.Response(
                    200, json={"access_token": "initial", "refresh_token": "offline"}
                )
            assert values["refresh_token"] == ["offline"]
            return httpx.Response(200, json={"access_token": "refreshed"})
        if url == API + "/users/me/calendarList":
            assert request.headers["authorization"] == "Bearer initial"
            return httpx.Response(
                200,
                json={
                    "items": [
                        {"id": "birth", "summary": "Birthdays", "accessRole": "owner"},
                        {
                            "id": "death",
                            "summary": "Death Anniversaries",
                            "accessRole": "owner",
                        },
                        {"id": "other", "summary": "Other", "accessRole": "owner"},
                    ]
                },
            )
        assert request.headers["authorization"] == "Bearer refreshed"
        assert url == API + "/calendars/birth/events"
        assert request.url.params["singleEvents"] == "false"
        if "pageToken" not in request.url.params:
            return httpx.Response(
                200,
                json={
                    "items": [master(recurringEventId="parent")],
                    "nextPageToken": "more",
                },
            )
        assert request.url.params["pageToken"] == "more"
        return httpx.Response(200, json={"items": [master()]})

    async def verify():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as http:
            google = GoogleCalendar(http, tmp_path)
            client = OAuthClient(
                client_id="fixture.apps.googleusercontent.com",
                client_secret=SecretStr("test"),
            )
            with pytest.raises(ArchiveError):
                google.begin("https://example.com", client)
            url, state = google.begin("http://127.0.0.1:8081", client)
            params = parse_qs(urlsplit(url).query)
            assert params["state"] == [state]
            assert params["redirect_uri"] == [
                "http://127.0.0.1:8081/api/calendar/oauth/callback"
            ]
            assert params["code_challenge_method"] == ["S256"]
            with pytest.raises(ArchiveError):
                await google.finish("code", state, "wrong")
            await google.finish("code", state, state)
            with pytest.raises(ArchiveError):
                await google.finish("code", state, state)
            restored = GoogleCalendar(http, tmp_path)
            assert (await restored.series("birth")) == [parse_series(master(), "birth")]
            restored.disconnect()
            assert GoogleCalendar(http, tmp_path).connection is None

    asyncio.run(verify())
