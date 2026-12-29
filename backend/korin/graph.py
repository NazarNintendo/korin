from graphlib import TopologicalSorter
from uuid import UUID

from neo4j import AsyncManagedTransaction

from .models import ArchiveStats, Graph, TreeGraph, View
from .repository import EDGE, archive_parentage_and_surnames, get_person
from .storage import person_row, relationship_row, rows

LIMIT = 180
PATHS = {
    View.ancestors: "(origin)<-[:PARENT_OF]-(next:Person)",
    View.descendants: "(origin)-[:PARENT_OF]->(next:Person)",
    View.extended: "(origin)-[:PARENT_OF|PARTNER_OF]-(next:Person)",
}


def generation_count[PersonId](parents: dict[PersonId, list[PersonId]]) -> int:
    """Count the people on the longest parent–child line, including both ends."""
    ancestry = TopologicalSorter(parents)
    ancestry.prepare()
    generations = 0
    while ancestry.is_active():
        ancestry.done(*ancestry.get_ready())
        generations += 1
    return generations


async def archive_stats(tx: AsyncManagedTransaction) -> ArchiveStats:
    parents, surnames = await archive_parentage_and_surnames(tx)
    return ArchiveStats(
        people=len(parents), generations=generation_count(parents), surnames=surnames
    )


async def adjacent(tx: AsyncManagedTransaction, person_id: str) -> Graph:
    person = await get_person(tx, person_id)
    records = await rows(
        tx,
        "MATCH (:Person {id: $id})-[r:PARENT_OF|PARTNER_OF]-(other:Person) "
        f"{EDGE}, properties(other) AS person ORDER BY person.search_name, relationship.id",
        id=person_id,
    )
    people = {person.id: person}
    for record in records:
        other = person_row(record)
        people[other.id] = other
    return Graph(
        people=list(people.values()),
        relationships=[relationship_row(row) for row in records],
    )


def collapsible_branches(
    focus: str,
    depth: int,
    neighbors: dict[str, set[str]],
    origins: set[str],
    blocked: set[str],
    expanded: set[str],
) -> list[UUID]:
    """Find which branch cuts would hide someone, accounting for alternate paths."""

    def hides_people(cut: str) -> bool:
        seen = {focus}
        frontier = seen
        stopped = blocked | {cut}
        for level in range(depth + len(expanded)):
            allowed = frontier if level < depth else frontier & expanded
            frontier = {
                relative
                for origin in allowed - stopped
                for relative in neighbors[origin]
            } - seen
            if not frontier:
                break
            seen.update(frontier)
            if len(seen) == len(neighbors):
                return False
        return len(seen) < len(neighbors)

    return [
        UUID(origin)
        for origin in sorted(origins)
        if neighbors[origin] and hides_people(origin)
    ]


async def neighborhood(
    tx: AsyncManagedTransaction,
    focus: str,
    view: View,
    depth: int,
    blocked: set[str],
    expanded: set[str],
) -> TreeGraph:
    await get_person(tx, focus)
    visible = {focus}
    frontier = {focus}
    expanded_from: set[str] = set()
    limited = False
    for level in range(depth + len(expanded) + 1):
        origins = (
            (frontier if level < depth else set()) | (visible & expanded)
        ) - blocked
        origins -= expanded_from
        if not origins:
            break
        expanded_from.update(origins)
        capacity = LIMIT - len(visible)
        neighbor_rows = await rows(
            tx,
            f"MATCH (origin:Person) WHERE origin.id IN $origins MATCH {PATHS[view]} "
            "WHERE NOT next.id IN $visible "
            "RETURN DISTINCT next.id AS id ORDER BY id LIMIT $limit",
            origins=sorted(origins),
            visible=sorted(visible),
            limit=capacity + 1,
        )
        frontier = {row["id"] for row in neighbor_rows[:capacity]}
        visible.update(frontier)
        if len(neighbor_rows) > capacity:
            limited = True
            break
    edge_type = "PARENT_OF|PARTNER_OF" if view == View.extended else "PARENT_OF"
    ids = sorted(visible)
    people = await rows(
        tx,
        "MATCH (p:Person) WHERE p.id IN $ids RETURN properties(p) AS person ORDER BY p.id",
        ids=ids,
    )
    edges = await rows(
        tx,
        f"MATCH (a:Person)-[r:{edge_type}]->(b:Person) "
        f"WHERE a.id IN $ids AND b.id IN $ids {EDGE} ORDER BY relationship.id",
        ids=ids,
    )
    more = await rows(
        tx,
        f"MATCH (origin:Person) WHERE origin.id IN $ids MATCH {PATHS[view]} "
        "WHERE NOT next.id IN $ids RETURN DISTINCT origin.id AS id ORDER BY id",
        ids=ids,
    )
    people_in_view = [person_row(row) for row in people]
    relationships = [relationship_row(row) for row in edges]
    parents: dict[UUID, list[UUID]] = {person.id: [] for person in people_in_view}
    neighbors: dict[str, set[str]] = {person_id: set() for person_id in ids}
    for relationship in relationships:
        if relationship.details.type == "parent":
            parents[relationship.target].append(relationship.source)
        source, target = str(relationship.source), str(relationship.target)
        if view != View.ancestors:
            neighbors[source].add(target)
        if view != View.descendants:
            neighbors[target].add(source)
    return TreeGraph(
        people=people_in_view,
        relationships=relationships,
        more=[row["id"] for row in more],
        limited=limited,
        generations=generation_count(parents),
        collapsible=collapsible_branches(
            focus, depth, neighbors, expanded_from, blocked, expanded
        ),
    )
