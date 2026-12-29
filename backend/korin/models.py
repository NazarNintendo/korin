from __future__ import annotations

import re
from datetime import date
from enum import StrEnum
from typing import Annotated, Literal, Self
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import (
    AnyHttpUrl,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    TypeAdapter,
    field_validator,
    model_validator,
)


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class DatePoint(Model):
    year: Annotated[int, Field(strict=True, ge=1, le=9999)]
    month: Annotated[int, Field(strict=True, ge=1, le=12)] | None = None
    day: Annotated[int, Field(strict=True, ge=1, le=31)] | None = None

    @model_validator(mode="after")
    def check_calendar(self) -> Self:
        if self.day is not None and self.month is None:
            raise ValueError("A day requires a month.")
        date(self.year, self.month or 1, self.day or 1)
        return self

    def bounds(self) -> tuple[int, int]:
        from calendar import monthrange

        month = self.month or 1
        last_month = self.month or 12
        return (
            date(self.year, month, self.day or 1).toordinal(),
            date(
                self.year, last_month, self.day or monthrange(self.year, last_month)[1]
            ).toordinal(),
        )


class DateValue(Model):
    qualifier: Literal["unknown", "exact", "circa", "before", "after", "range"] = (
        "unknown"
    )
    start: DatePoint | None = None
    end: DatePoint | None = None

    @model_validator(mode="after")
    def check_qualifier(self) -> Self:
        if (self.qualifier == "unknown") != (self.start is None):
            raise ValueError("A known date requires a start value.")
        if (self.qualifier == "range") != (self.end is not None):
            raise ValueError("Only a range has an end value.")
        if self.end and self.start and self.start.bounds()[0] > self.end.bounds()[1]:
            raise ValueError("The range ends before it starts.")
        return self

    def bounds(self) -> tuple[int | None, int | None]:
        if self.start is None or self.qualifier == "circa":
            return None, None
        lower, upper = self.start.bounds()
        if self.qualifier == "before":
            return None, lower - 1
        if self.qualifier == "after":
            return upper + 1, None
        return lower, self.end.bounds()[1] if self.end else upper


def check_order(start: DateValue, end: DateValue, message: str) -> None:
    lower, _ = start.bounds()
    _, upper = end.bounds()
    if lower is not None and upper is not None and lower > upper:
        raise ValueError(message)


Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)
]
Sex = Literal["male", "female"]


class Birthplace(Model):
    name: Annotated[str, StringConstraints(min_length=1, max_length=240)]
    latitude: Annotated[float, Field(strict=True, ge=-90, le=90)]
    longitude: Annotated[float, Field(strict=True, ge=-180, le=180)]


class PersonFields(Model):
    sex: Sex
    given_name: Name | None = None
    patronymic: Name | None = None
    surname: Name | None = None
    birth_surname: Name | None = None
    aliases: list[Name] = Field(default_factory=list, max_length=20)
    birth: DateValue = Field(default_factory=DateValue)
    birthplace: Birthplace | None = None
    biography: (
        Annotated[str, StringConstraints(strip_whitespace=False, max_length=12000)]
        | None
    ) = None
    death: DateValue = Field(default_factory=DateValue)
    life_status: Literal["living", "deceased", "unknown"] = "unknown"
    verification_status: Literal["real", "alleged"] = "real"

    @model_validator(mode="after")
    def check_person(self) -> Self:
        if not any(
            (
                self.given_name,
                self.patronymic,
                self.surname,
                self.birth_surname,
                self.aliases,
            )
        ):
            raise ValueError("Enter at least one name.")
        if self.death.qualifier != "unknown" and self.life_status != "deceased":
            raise ValueError("A recorded death date requires deceased status.")
        check_order(self.birth, self.death, "Death cannot be earlier than birth.")
        return self


class Person(PersonFields):
    id: UUID


_HTTP_URL = TypeAdapter(AnyHttpUrl)


class ResearchNoteFields(Model):
    source_url: str | None = None
    archive_reference: Annotated[str, StringConstraints(min_length=1, max_length=1000)]
    finding: Annotated[str, StringConstraints(min_length=1, max_length=12000)]
    researched_on: date

    @field_validator("source_url")
    @classmethod
    def check_source_url(cls, value: str | None) -> str | None:
        if value is not None:
            # Validate without converting the archive's original Unicode link.
            _HTTP_URL.validate_python(value, strict=True)
            if urlsplit(value).username is not None:
                raise ValueError("Source links must not contain credentials.")
        return value

    @field_validator("researched_on", mode="before")
    @classmethod
    def check_research_date(cls, value: object) -> object:
        if type(value) is date:
            return value
        if not isinstance(value, str) or not re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value
        ):
            raise ValueError("Use YYYY-MM-DD for the research date.")
        return value


class ResearchNote(ResearchNoteFields):
    id: UUID


CalendarKind = Literal["birth", "death"]


class CalendarEntry(Model):
    person_id: UUID
    kind: CalendarKind
    name: str
    day: date

    @classmethod
    def for_person(cls, person: Person, kind: CalendarKind) -> Self | None:
        value = person.birth if kind == "birth" else person.death
        point = value.start
        if value.qualifier != "exact" or not point or not point.month or not point.day:
            return None
        name = " ".join(
            part
            for part in (person.given_name, person.patronymic, person.surname)
            if part
        )
        if not name:
            return None
        return cls(
            person_id=person.id,
            kind=kind,
            name=name,
            day=date(point.year, point.month, point.day),
        )


class CalendarSeries(Model):
    event_id: str
    title: str
    start: date
    day: date | None
    url: str
    etag: str
    editable: bool


class CalendarLink(Model):
    calendar_id: str
    entry: CalendarEntry
    series: CalendarSeries


class ParentDetails(Model):
    type: Literal["parent"] = "parent"
    kind: Literal["biological", "adoptive", "unspecified"] = "unspecified"
    role: Literal["father", "mother", "unspecified"] = "unspecified"


class PartnerDetails(Model):
    type: Literal["partner"] = "partner"
    kind: Literal["marriage", "partnership", "unspecified"] = "unspecified"
    start: DateValue = Field(default_factory=DateValue)
    end: DateValue = Field(default_factory=DateValue)
    ended_without_date: bool = False

    @model_validator(mode="after")
    def check_dates(self) -> Self:
        check_order(
            self.start, self.end, "The partnership cannot end before it starts."
        )
        return self


Details = Annotated[ParentDetails | PartnerDetails, Field(discriminator="type")]


class RelationshipInput(Model):
    source: UUID
    target: UUID
    details: Details


class Relationship(RelationshipInput):
    id: UUID


class SharedParent(Model):
    id: UUID
    details: ParentDetails = Field(default_factory=ParentDetails)


class RelativeInput(Model):
    action: Literal["father", "mother", "parent", "child", "sibling", "partner"]
    person: PersonFields | None = None
    existing_id: UUID | None = None
    details: Details | None = None
    second_parent: SharedParent | None = None
    shared_parents: list[SharedParent] = Field(default_factory=list, max_length=30)

    @model_validator(mode="after")
    def check_action(self) -> Self:
        if (self.person is None) == (self.existing_id is None):
            raise ValueError("Supply a new person or select one existing person.")
        if self.action == "sibling":
            ids = {parent.id for parent in self.shared_parents}
            if not ids or len(ids) != len(self.shared_parents):
                raise ValueError("Select at least one shared parent, once each.")
        elif self.shared_parents:
            raise ValueError("Shared parents apply to siblings.")
        if self.second_parent and self.action != "child":
            raise ValueError("A second parent applies to a child.")
        if self.details:
            expected = {
                "father": "parent",
                "mother": "parent",
                "parent": "parent",
                "child": "parent",
                "partner": "partner",
            }
            if expected.get(self.action) != self.details.type:
                raise ValueError(
                    "Relationship details do not match the selected action."
                )
        return self


class View(StrEnum):
    ancestors = "ancestors"
    descendants = "descendants"
    extended = "extended"


class Graph(Model):
    people: list[Person]
    relationships: list[Relationship]
    more: list[UUID] = Field(default_factory=list)
    limited: bool = False


class TreeGraph(Graph):
    generations: int
    collapsible: list[UUID]


class ArchiveStats(Model):
    people: int
    generations: int
    surnames: dict[str, int]


class Home(Model):
    id: UUID | None = None


class RelativeResult(Model):
    person: Person
    relationships: list[Relationship]
