from neo4j import AsyncManagedTransaction

from .models import Graph, View
from .repository import EDGE, get_person
from .storage import person_row, relationship_row, rows

LIMIT = 180
PATHS = {
    View.ancestors: "(origin)<-[:PARENT_OF]-(next:Person)",
    View.descendants: "(origin)-[:PARENT_OF]->(next:Person)",
    View.extended: "(origin)-[:PARENT_OF|PARTNER_OF]-(next:Person)",
}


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


async def neighborhood(
    tx: AsyncManagedTransaction,
    focus: str,
    view: View,
    depth: int,
    blocked: set[str],
    expanded: set[str],
) -> Graph:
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
        neighbors = await rows(
            tx,
            f"MATCH (origin:Person) WHERE origin.id IN $origins MATCH {PATHS[view]} "
            "WHERE NOT next.id IN $visible "
            "RETURN DISTINCT next.id AS id ORDER BY id LIMIT $limit",
            origins=sorted(origins),
            visible=sorted(visible),
            limit=capacity + 1,
        )
        frontier = {row["id"] for row in neighbors[:capacity]}
        visible.update(frontier)
        if len(neighbors) > capacity:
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
    return Graph(
        people=[person_row(row) for row in people],
        relationships=[relationship_row(row) for row in edges],
        more=[row["id"] for row in more],
        limited=limited,
    )
