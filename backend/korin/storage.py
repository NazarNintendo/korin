from __future__ import annotations

import unicodedata
from collections.abc import Callable
from typing import Any

from neo4j import AsyncManagedTransaction

from .models import DateValue, Person, PersonFields, Relationship

Properties = dict[str, Any]


class ArchiveError(Exception):
    def __init__(self, status: int, message: str) -> None:
        self.status = status
        self.message = message
        super().__init__(message)


async def rows(
    tx: AsyncManagedTransaction, query: str, **params: Any
) -> list[Properties]:
    return await (await tx.run(query, **params)).data()


async def one[T](
    tx: AsyncManagedTransaction,
    query: str,
    read: Callable[[Properties], T],
    **params: Any,
) -> T:
    record = await (await tx.run(query, **params)).single()
    if record is None:
        raise ArchiveError(404, "The requested record could not be found.")
    return read(record.data())


def normalize(text: str) -> str:
    normalized = unicodedata.normalize("NFKC", text).casefold()
    normalized = normalized.translate(str.maketrans("’ʼ‘‐‑", "'''--"))
    return " ".join(normalized.split())


def flatten_date(prefix: str, value: DateValue) -> Properties:
    properties: Properties = {f"{prefix}_qualifier": value.qualifier}
    for bound in ("start", "end"):
        point = getattr(value, bound)
        if point:
            for part, number in point.model_dump(exclude_none=True).items():
                properties[f"{prefix}_{bound}_{part}"] = number
    return properties


def stored_date(prefix: str, properties: Properties) -> Properties:
    result: Properties = {"qualifier": properties.get(f"{prefix}_qualifier", "unknown")}
    for bound in ("start", "end"):
        if f"{prefix}_{bound}_year" in properties:
            result[bound] = {
                part: properties[f"{prefix}_{bound}_{part}"]
                for part in ("year", "month", "day")
                if f"{prefix}_{bound}_{part}" in properties
            }
    return result


NAME_FIELDS = ("given_name", "patronymic", "surname", "birth_surname")


def person_properties(person_id: str, fields: PersonFields) -> Properties:
    properties = fields.model_dump(
        exclude={"birth", "death", "birthplace"}, exclude_none=True
    )
    if fields.birthplace:
        properties.update(
            (f"birthplace_{key}", value)
            for key, value in fields.birthplace.model_dump().items()
        )
    names = [properties[key] for key in NAME_FIELDS if key in properties]
    return {
        **properties,
        **flatten_date("birth", fields.birth),
        **flatten_date("death", fields.death),
        "id": person_id,
        "search_name": normalize(" ".join([*names, *fields.aliases])),
    }


def person_row(record: Properties) -> Person:
    properties = record["person"]
    birthplace = (
        {
            key: properties[f"birthplace_{key}"]
            for key in ("name", "latitude", "longitude")
        }
        if "birthplace_name" in properties
        else None
    )
    return Person.model_validate(
        {
            **{
                key: properties[key] for key in Person.model_fields if key in properties
            },
            "birth": stored_date("birth", properties),
            "death": stored_date("death", properties),
            "birthplace": birthplace,
        }
    )


def relationship_row(record: Properties) -> Relationship:
    properties = record["relationship"]
    details: Properties = {"kind": properties["kind"]}
    if record["type"] == "PARENT_OF":
        details.update(
            type="parent",
            role="mother" if record["source_sex"] == "female" else "father",
        )
    else:
        details.update(
            type="partner",
            start=stored_date("start", properties),
            end=stored_date("end", properties),
            ended_without_date=properties.get("ended_without_date", False),
        )
    return Relationship.model_validate(
        {
            "id": properties["id"],
            "source": record["source"],
            "target": record["target"],
            "details": details,
        }
    )
