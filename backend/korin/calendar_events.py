"""Google's recurring masters and the two anniversary conventions used by Korin."""

import re
from datetime import date, timedelta
from html import unescape
from typing import Any, Literal
from uuid import UUID, uuid5

from .models import CalendarEntry, CalendarKind, CalendarSeries, Person
from .storage import ArchiveError, normalize

CALENDARS: dict[CalendarKind, str] = {
    "birth": "Birthdays",
    "death": "Death Anniversaries",
}
REMINDERS = (9540, 900, 0)
Match = Literal["strong", "name", "date"]


def words(value: str) -> frozenset[str]:
    return frozenset(re.findall(r"\w+", normalize(value)))


def name_keys(person: Person, entry: CalendarEntry) -> set[frozenset[str]]:
    keys = {words(entry.name), *(words(alias) for alias in person.aliases)}
    given = [person.given_name, *(a for a in person.aliases if len(words(a)) == 1)]
    for first in given:
        for last in (person.surname, person.birth_surname):
            if first and last:
                keys.add(words(f"{first} {last}"))
                if person.patronymic:
                    keys.add(words(f"{first} {person.patronymic} {last}"))
    return keys - {frozenset()}


def match_series(
    keys: set[frozenset[str]], entry: CalendarEntry, series: CalendarSeries
) -> Match | None:
    names = {words(series.title), words(re.sub(r"\([^()]*\)", "", series.title))}
    same_name = bool(keys & names)
    same_day = (entry.day.month, entry.day.day) == (
        series.start.month,
        series.start.day,
    )
    if same_name:
        if (
            same_day
            and entry.day == series.day
            and any(len(k) > 1 for k in keys & names)
        ):
            return "strong"
        return "name"
    if entry.day == series.day or (series.day is None and same_day):
        return "date"
    return None


def read_notes(kind: CalendarKind, description: str) -> tuple[date | None, str]:
    """Recognize the form's HTML and legacy plain text, leaving comments intact."""
    lines = re.split(
        r"(<br\s*/?>|\r\n?|\n|(?<=</div>)|(?<=</p>))", description, flags=re.I
    )
    original = None
    notes = []
    expect_origin = True
    for i in range(0, len(lines), 2):
        line = lines[i]
        text = unescape(re.sub(r"<[^>]+>", "", line)).replace("**", "").strip()
        found = re.fullmatch(
            rf"Date of {kind}:\s*(\d{{2}})\.(\d{{2}})\.(\d{{4}})", text, re.I
        )
        if found and original is None:
            try:
                original = date(*map(int, reversed(found.groups())))
            except ValueError:
                pass
            expect_origin = True
            continue
        # An origin in the header is metadata. Comments may quote it verbatim.
        if expect_origin and re.fullmatch(r"Origin:\s*(korin|Google form)", text, re.I):
            expect_origin = False
            continue
        if text:
            expect_origin = False
        notes.extend(lines[i : i + 2])
    return original, "".join(notes).strip()


def parse_series(data: dict[str, Any], kind: CalendarKind) -> CalendarSeries | None:
    # A moved occurrence can itself contain a different start date and summary.
    if (
        data.get("recurringEventId")
        or data.get("originalStartTime")
        or data.get("status") == "cancelled"
        or data.get("eventType", "default") != "default"
    ):
        return None
    rules = data.get("recurrence", [])
    if not any(
        r.startswith("RRULE:") and "FREQ=YEARLY" in r[6:].split(";") for r in rules
    ):
        return None
    link = data.get("htmlLink", "")
    if not link.startswith(
        ("https://calendar.google.com/", "https://www.google.com/calendar/")
    ):
        return None
    try:
        start = date.fromisoformat(data["start"]["date"])
        end = date.fromisoformat(data["end"]["date"])
        if end - start != timedelta(days=1):
            return None
    except (ValueError, KeyError, TypeError):
        return None
    day, _ = read_notes(kind, data.get("description", ""))
    simple = len(rules) == 1 and set(rules[0][6:].split(";")) <= {
        "FREQ=YEARLY",
        "INTERVAL=1",
    }
    return CalendarSeries(
        event_id=data["id"],
        title=data.get("summary", ""),
        day=day,
        start=start,
        url=link,
        etag=data["etag"],
        editable=simple and not data.get("attendees") and not data.get("locked"),
    )


def occurrence(day: date, year: int) -> date:
    # Feb 29 follows Calendar's yearly recurrence and skips non-leap years.
    while year <= 9999:
        try:
            return day.replace(year=year)
        except ValueError:
            year += 1
    raise ArchiveError(422, "The date cannot be represented in Google Calendar.")


def event_fields(
    entry: CalendarEntry, year: int, description: str = ""
) -> dict[str, Any]:
    start = occurrence(entry.day, year)
    if start == date.max:
        raise ArchiveError(422, "The date cannot be represented in Google Calendar.")
    _, notes = read_notes(entry.kind, description)
    line = f"<b>Date of {entry.kind}:</b> {entry.day.day:02}.{entry.day.month:02}.{entry.day.year:04}"
    description = "<br>".join(filter(None, (line, "<b>Origin:</b> korin", notes)))
    return {
        "summary": entry.name,
        "description": description,
        "start": {"date": start.isoformat()},
        "end": {"date": (start + timedelta(days=1)).isoformat()},
    }


def new_event(
    entry: CalendarEntry, year: int, creation_id: UUID | None = None
) -> dict[str, Any]:
    # Retries of one confirmation reuse an ID. Re-creation after deletion gets a new one.
    key = f"korin-{entry.kind}"
    if creation_id:
        key += f"-{creation_id}"
    return {
        **event_fields(entry, max(year, entry.day.year)),
        "id": uuid5(entry.person_id, key).hex,
        "recurrence": ["RRULE:FREQ=YEARLY"],
        "transparency": "transparent",
        "reminders": {
            "useDefault": False,
            "overrides": [{"method": "popup", "minutes": n} for n in REMINDERS],
        },
    }
