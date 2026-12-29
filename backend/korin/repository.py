from __future__ import annotations

from collections import Counter
from collections.abc import Awaitable, Callable
from typing import Any, TypeVar
from uuid import uuid4

from neo4j import AsyncDriver, AsyncManagedTransaction

from .models import (
    CalendarEntry,
    CalendarKind,
    CalendarLink,
    Details,
    Home,
    ParentDetails,
    PartnerDetails,
    Person,
    PersonFields,
    Relationship,
    RelativeInput,
    RelativeResult,
    ResearchNote,
    ResearchNoteFields,
    Sex,
)
from .storage import (
    ArchiveError,
    Properties,
    flatten_date,
    normalize,
    one,
    person_properties,
    person_row,
    relationship_row,
    rows,
)

T = TypeVar("T")
EDGE = (
    "RETURN properties(r) AS relationship, type(r) AS type, "
    "startNode(r).id AS source, endNode(r).id AS target, "
    "startNode(r).sex AS source_sex"
)


async def archive_parentage_and_surnames(
    tx: AsyncManagedTransaction,
) -> tuple[dict[str, list[str]], dict[str, int]]:
    records = await rows(
        tx,
        "MATCH (person:Person) "
        "OPTIONAL MATCH (parent:Person)-[:PARENT_OF]->(person) "
        "RETURN person.id AS id, person.surname AS surname, "
        "collect(DISTINCT parent.id) AS parents",
    )
    parents = {record["id"]: record["parents"] for record in records}
    surnames = Counter(record["surname"] for record in records if record["surname"])
    return parents, surnames


async def get_person(tx: AsyncManagedTransaction, person_id: str) -> Person:
    return await one(
        tx,
        "MATCH (p:Person {id: $id}) RETURN properties(p) AS person",
        person_row,
        id=person_id,
    )


async def research_notes(
    tx: AsyncManagedTransaction, person_id: str
) -> list[ResearchNote]:
    await get_person(tx, person_id)
    records = await rows(
        tx,
        "MATCH (:Person {id: $id})-[:HAS_RESEARCH_NOTE]->(n:ResearchNote) "
        "RETURN properties(n) AS note ORDER BY n.researched_on DESC, n.id",
        id=person_id,
    )
    return [ResearchNote.model_validate(record["note"]) for record in records]


async def insert_research_note(
    tx: AsyncManagedTransaction,
    person_id: str,
    note_id: str,
    fields: ResearchNoteFields,
) -> ResearchNote:
    await get_person(tx, person_id)
    return await one(
        tx,
        "MATCH (p:Person {id: $id}) "
        "CREATE (p)-[:HAS_RESEARCH_NOTE]->(n:ResearchNote) "
        "SET n = $properties RETURN properties(n) AS note",
        lambda record: ResearchNote.model_validate(record["note"]),
        id=person_id,
        properties={**fields.model_dump(mode="json", exclude_none=True), "id": note_id},
    )


async def calendar_people(tx: AsyncManagedTransaction) -> list[Person]:
    records = await rows(
        tx,
        "MATCH (p:Person) RETURN properties(p) AS person ORDER BY p.search_name, p.id",
    )
    return [person_row(record) for record in records]


async def calendar_links(
    tx: AsyncManagedTransaction, person_id: str | None = None
) -> list[CalendarLink]:
    records = await rows(
        tx,
        "MATCH (p:Person)-[:HAS_SERIES]->(s:CalendarSeries) "
        "WHERE $person_id IS NULL OR p.id = $person_id RETURN s.payload AS payload",
        person_id=person_id,
    )
    return [CalendarLink.model_validate_json(row["payload"]) for row in records]


async def check_calendar_entry(
    tx: AsyncManagedTransaction, entry: CalendarEntry, previous: CalendarLink | None
) -> None:
    person_id = str(entry.person_id)
    person = await get_person(tx, person_id)
    if CalendarEntry.for_person(person, entry.kind) != entry:
        raise ArchiveError(409, "Review the current name and exact date in Korin.")
    await check_calendar_link(tx, person_id, entry.kind, previous)


async def check_calendar_link(
    tx: AsyncManagedTransaction,
    person_id: str,
    kind: CalendarKind,
    previous: CalendarLink | None,
) -> None:
    current = next(
        (
            link
            for link in await calendar_links(tx, person_id)
            if link.entry.kind == kind
        ),
        None,
    )
    if current != previous:
        raise ArchiveError(409, "Calendar links changed. Review the matches again.")


async def save_calendar_links(
    tx: AsyncManagedTransaction,
    links: list[CalendarLink],
    previous: CalendarLink | None = None,
) -> None:
    # Called under Repository.write. Never issue Google requests in a retryable transaction.
    for link in links:
        entry = link.entry
        await check_calendar_entry(tx, entry, previous)
        if previous:
            await unlink_calendar(tx, previous)
        taken = await rows(
            tx,
            "MATCH (s:CalendarSeries {calendar_id: $calendar, event_id: $event}) "
            "RETURN s.event_id LIMIT 1",
            calendar=link.calendar_id,
            event=link.series.event_id,
        )
        if taken:
            raise ArchiveError(409, "This series is already linked to someone.")
        await (
            await tx.run(
                "MATCH (p:Person {id: $person}) "
                "CREATE (p)-[:HAS_SERIES]->(:CalendarSeries {calendar_id: $calendar, "
                "event_id: $event, kind: $kind, payload: $payload})",
                person=str(entry.person_id),
                calendar=link.calendar_id,
                event=link.series.event_id,
                kind=entry.kind,
                payload=link.model_dump_json(),
            )
        ).consume()


async def unlink_calendar(tx: AsyncManagedTransaction, previous: CalendarLink) -> None:
    person_id = str(previous.entry.person_id)
    await check_calendar_link(tx, person_id, previous.entry.kind, previous)
    await one(
        tx,
        "MATCH (:Person {id: $person})-[r:HAS_SERIES]->"
        "(s:CalendarSeries {kind: $kind, event_id: $event}) "
        "DELETE r, s RETURN 1 AS removed",
        lambda _: None,
        person=person_id,
        kind=previous.entry.kind,
        event=previous.series.event_id,
    )


async def insert_person(
    tx: AsyncManagedTransaction, person_id: str, fields: PersonFields
) -> Person:
    return await one(
        tx,
        "CREATE (p:Person) SET p = $properties RETURN properties(p) AS person",
        person_row,
        properties=person_properties(person_id, fields),
    )


async def insert_relationship(
    tx: AsyncManagedTransaction, source: str, target: str, details: Details
) -> Relationship:
    if source == target:
        raise ArchiveError(409, "A person cannot be linked to themselves.")
    if isinstance(details, PartnerDetails):
        source, target = sorted((source, target))
    await get_person(tx, source)
    await get_person(tx, target)
    if isinstance(details, ParentDetails):
        cycle = await rows(
            tx,
            "MATCH (child:Person {id: $target}), (parent:Person {id: $source}) "
            "RETURN EXISTS { MATCH (child)-[:PARENT_OF*1..]->(parent) } AS cycle",
            source=source,
            target=target,
        )
        if cycle[0]["cycle"]:
            raise ArchiveError(409, "This link would make someone their own ancestor.")
    edge_id = str(uuid4())
    properties = await checked_edge_properties(tx, source, target, edge_id, details)
    kind = "PARENT_OF" if isinstance(details, ParentDetails) else "PARTNER_OF"
    return await one(
        tx,
        f"MATCH (a:Person {{id: $source}}), (b:Person {{id: $target}}) "
        f"CREATE (a)-[r:{kind}]->(b) SET r = $properties {EDGE}",
        relationship_row,
        source=source,
        target=target,
        properties=properties,
    )


async def checked_edge_properties(
    tx: AsyncManagedTransaction,
    source: str,
    target: str,
    edge_id: str,
    details: Details,
) -> Properties:
    params = {"source": source, "target": target, "edge_id": edge_id}
    properties: Properties = {"id": edge_id, "kind": details.kind}
    if isinstance(details, ParentDetails):
        duplicates = await rows(
            tx,
            "MATCH (:Person {id: $source})-[r:PARENT_OF]->(:Person {id: $target}) "
            "WHERE r.id <> $edge_id AND r.kind = $kind RETURN r.id LIMIT 1",
            kind=details.kind,
            **params,
        )
    else:
        dates = flatten_date("start", details.start)
        duplicates = await rows(
            tx,
            "MATCH (:Person {id: $source})-[r:PARTNER_OF]->(:Person {id: $target}) "
            "WHERE r.id <> $edge_id "
            "RETURN properties(r) AS properties",
            **params,
        )
        duplicates = [
            candidate
            for candidate in duplicates
            if {
                key: value
                for key, value in candidate["properties"].items()
                if key.startswith("start_")
            }
            == dates
        ]
        properties.update(dates)
        properties.update(flatten_date("end", details.end))
        properties["ended_without_date"] = (
            details.end.qualifier == "unknown" and details.ended_without_date
        )
    if duplicates:
        raise ArchiveError(409, "This relationship is already recorded.")
    return properties


class Repository:
    def __init__(self, driver: AsyncDriver, database: str) -> None:
        self.driver = driver
        self.database = database

    async def read(self, operation: Callable[..., Awaitable[T]], *args: Any) -> T:
        async with self.driver.session(database=self.database) as session:
            return await session.execute_read(operation, *args)

    async def write(self, operation: Callable[..., Awaitable[T]], *args: Any) -> T:
        async def serialized(tx: AsyncManagedTransaction) -> T:
            # A dependent property update holds a Neo4j write lock until commit.
            # Read graph invariants only after acquiring it, across backend processes.
            await (
                await tx.run(
                    "MATCH (s:KorinState {id: 'archive'}) "
                    "SET s.revision = s.revision + 1 RETURN s.id"
                )
            ).single(strict=True)
            return await operation(tx, *args)

        async with self.driver.session(database=self.database) as session:
            return await session.execute_write(serialized)

    async def search(self, query: str, sex: Sex | None = None) -> list[Person]:
        async def find(tx: AsyncManagedTransaction) -> list[Person]:
            tokens = normalize(query).split()
            records = await rows(
                tx,
                "MATCH (p:Person) "
                "WHERE p.search_name CONTAINS $first "
                "AND all(word IN $rest WHERE p.search_name CONTAINS word) "
                "AND ($sex IS NULL OR p.sex = $sex) "
                "RETURN properties(p) AS person "
                "ORDER BY p.search_name, p.id LIMIT 20",
                first=tokens[0] if tokens else "",
                rest=tokens[1:],
                sex=sex,
            )
            return [person_row(record) for record in records]

        return await self.read(find)

    async def home(self) -> Home:
        async def read_home(tx: AsyncManagedTransaction) -> Home:
            return await one(
                tx,
                "MATCH (s:KorinState {id: 'archive'}) RETURN s.home_id AS id",
                Home.model_validate,
            )

        return await self.read(read_home)

    async def set_home(self, person_id: str) -> Home:
        async def save(tx: AsyncManagedTransaction) -> Home:
            await get_person(tx, person_id)
            return await one(
                tx,
                "MATCH (s:KorinState {id: 'archive'}) SET s.home_id = $id RETURN s.home_id AS id",
                Home.model_validate,
                id=person_id,
            )

        return await self.write(save)

    async def create_person(
        self, fields: PersonFields, *, first: bool = False
    ) -> Person:
        person_id = str(uuid4())

        async def create(tx: AsyncManagedTransaction) -> Person:
            if first:
                existing = await rows(
                    tx, "MATCH (s:KorinState {id: 'archive'}) RETURN s.home_id AS id"
                )
                if existing[0]["id"]:
                    raise ArchiveError(409, "A home person has already been set.")
            person = await insert_person(tx, person_id, fields)
            await (
                await tx.run(
                    "MATCH (s:KorinState {id: 'archive'}) "
                    "SET s.home_id = coalesce(s.home_id, $id)",
                    id=person_id,
                )
            ).consume()
            return person

        return await self.write(create)

    async def update_person(self, person_id: str, fields: PersonFields) -> Person:
        async def update(tx: AsyncManagedTransaction) -> Person:
            properties = person_properties(person_id, fields)
            if "verification_status" not in fields.model_fields_set:
                # Older clients must not confirm an alleged person by omission.
                current = await get_person(tx, person_id)
                properties["verification_status"] = current.verification_status
            return await one(
                tx,
                "MATCH (p:Person {id: $id}) SET p = $properties RETURN properties(p) AS person",
                person_row,
                id=person_id,
                properties=properties,
            )

        return await self.write(update)

    async def update_relationship(self, edge_id: str, details: Details) -> Relationship:
        async def update(tx: AsyncManagedTransaction) -> Relationship:
            previous = await one(
                tx,
                f"MATCH (:Person)-[r:PARENT_OF|PARTNER_OF {{id: $id}}]->(:Person) {EDGE}",
                relationship_row,
                id=edge_id,
            )
            if previous.details.type != details.type:
                raise ArchiveError(
                    422, "Keep the existing relationship type when editing."
                )
            properties = await checked_edge_properties(
                tx, str(previous.source), str(previous.target), edge_id, details
            )
            return await one(
                tx,
                f"MATCH (:Person)-[r:PARENT_OF|PARTNER_OF {{id: $id}}]->(:Person) "
                f"SET r = $properties {EDGE}",
                relationship_row,
                id=edge_id,
                properties=properties,
            )

        return await self.write(update)

    async def unlink(self, edge_id: str) -> None:
        async def remove(tx: AsyncManagedTransaction) -> None:
            await one(
                tx,
                "MATCH (:Person)-[r:PARENT_OF|PARTNER_OF {id: $id}]->(:Person) "
                "DELETE r RETURN 1 AS removed",
                lambda _: None,
                id=edge_id,
            )

        await self.write(remove)

    async def add_relative(self, anchor: str, request: RelativeInput) -> RelativeResult:
        person_id = str(request.existing_id or uuid4())

        async def create(tx: AsyncManagedTransaction) -> RelativeResult:
            await get_person(tx, anchor)
            if person_id == anchor:
                raise ArchiveError(409, "Select a different person.")
            if request.second_parent and str(request.second_parent.id) == anchor:
                raise ArchiveError(409, "Select a different second parent.")
            person = (
                await insert_person(tx, person_id, request.person)
                if request.person
                else await get_person(tx, person_id)
            )
            if request.action == "father" and person.sex != "male":
                raise ArchiveError(422, "Select a male person to link as the father.")
            if request.action == "mother" and person.sex != "female":
                raise ArchiveError(422, "Select a female person to link as the mother.")
            relationships: list[Relationship] = []
            if request.action == "sibling":
                parents = await rows(
                    tx,
                    "MATCH (parent:Person)-[:PARENT_OF]->(:Person {id: $anchor}) "
                    "RETURN DISTINCT parent.id AS id",
                    anchor=anchor,
                )
                known = {parent["id"] for parent in parents}
                for parent in request.shared_parents:
                    if str(parent.id) not in known:
                        raise ArchiveError(
                            409, "Select parents already linked to this person."
                        )
                    relationships.append(
                        await insert_relationship(
                            tx, str(parent.id), person_id, parent.details
                        )
                    )
            else:
                source, target = (
                    (person_id, anchor)
                    if request.action in ("father", "mother", "parent")
                    else (anchor, person_id)
                )
                default = (
                    PartnerDetails() if request.action == "partner" else ParentDetails()
                )
                relationships.append(
                    await insert_relationship(
                        tx, source, target, request.details or default
                    )
                )
                if request.second_parent:
                    relationships.append(
                        await insert_relationship(
                            tx,
                            str(request.second_parent.id),
                            person_id,
                            request.second_parent.details,
                        )
                    )
            return RelativeResult(person=person, relationships=relationships)

        return await self.write(create)
