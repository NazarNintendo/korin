import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from neo4j import GraphDatabase

from korin.main import app

pytestmark = pytest.mark.integration
PARENT = {"type": "parent", "kind": "biological"}
PARTNER = {"type": "partner", "kind": "marriage"}


def body(response, status=200):
    assert response.status_code == status, response.text
    return response.json()


def test_archive_with_real_neo4j(monkeypatch):
    if os.environ.get("KORIN_INTEGRATION") != "isolated-empty":
        pytest.skip(
            "Set KORIN_INTEGRATION=isolated-empty for a fresh disposable database."
        )
    assert os.environ.get("NEO4J_URI"), "Set the isolated database URI explicitly."
    assert os.environ.get("NEO4J_PASSWORD"), (
        "Set the isolated database password explicitly."
    )
    monkeypatch.delenv("NEO4J_DATABASE", raising=False)

    # Seed an old-format record before the application runs its migrations.
    legacy_id = str(uuid4())
    with GraphDatabase.driver(
        os.environ["NEO4J_URI"],
        auth=(os.getenv("NEO4J_USER", "neo4j"), os.environ["NEO4J_PASSWORD"]),
    ) as driver:
        before, _, _ = driver.execute_query(
            "MATCH (p:Person) RETURN count(p) AS people", database_="neo4j"
        )
        assert before[0]["people"] == 0, "Use a fresh disposable database."
        driver.execute_query(
            "CREATE (:Person {id: $id, surname: 'Legacy fixture', "
            "search_name: 'legacy fixture'})",
            id=legacy_id,
            database_="neo4j",
        )
        with TestClient(app) as client:
            migrated = body(client.get(f"/api/people/{legacy_id}"))
            assert migrated["sex"] == "male"
            assert migrated["surname"] == "Legacy fixture"
        driver.execute_query(
            "MATCH (p:Person {id: $id}) DELETE p", id=legacy_id, database_="neo4j"
        )

    with TestClient(app) as client:
        assert body(client.get("/api/home")) == {"id": None}, (
            "Use a fresh disposable database."
        )
        assert body(client.get("/api/people")) == []
        assert body(client.get("/api/stats")) == {"people": 0, "generations": 0}

        def person(given, surname="Навчальний", **fields):
            return body(
                client.post(
                    "/api/people",
                    json={
                        "given_name": given,
                        "surname": surname,
                        "sex": "male",
                        **fields,
                    },
                ),
                201,
            )["id"]

        def link(source, target, details=PARENT):
            return client.post(
                "/api/relationships",
                json={
                    "source": source,
                    "target": target,
                    "details": details,
                },
            )

        home = body(
            client.post(
                "/api/home",
                json={
                    "given_name": "Ярина",
                    "surname": "Навчальний",
                    "life_status": "living",
                    "sex": "male",
                },
            ),
            201,
        )["id"]
        assert (
            client.post(
                "/api/home", json={"surname": "Повтор", "sex": "male"}
            ).status_code
            == 409
        )
        partner = person(
            "Тестовий", "Мар’єнко‑Тест", sex="female", aliases=["Синтетичний Псевдонім"]
        )
        second_partner = person("Другий")
        marriage = body(link(home, partner, PARTNER), 201)
        assert link(partner, home, PARTNER).status_code == 409
        assert body(link(home, second_partner, PARTNER), 201)
        newborn = body(
            client.post(
                f"/api/people/{home}/relatives",
                json={
                    "action": "child",
                    "person": {
                        "given_name": "Новонароджена",
                        "life_status": "living",
                        "sex": "female",
                    },
                    "details": PARENT,
                    "second_parent": {"id": partner, "details": PARENT},
                },
            ),
            201,
        )
        child = newborn["person"]["id"]
        assert {edge["source"] for edge in newborn["relationships"]} == {home, partner}
        assert {edge["details"]["role"] for edge in newborn["relationships"]} == {
            "father",
            "mother",
        }
        assert body(
            client.post(
                f"/api/people/{home}/relatives",
                json={
                    "action": "child",
                    "person": {"surname": "Дитина другої сім’ї", "sex": "female"},
                    "second_parent": {"id": second_partner},
                },
            ),
            201,
        )
        assert (
            client.post(
                f"/api/people/{home}/relatives",
                json={
                    "action": "child",
                    "person": {"surname": "Відкат", "sex": "male"},
                    "second_parent": {"id": str(uuid4())},
                },
            ).status_code
            == 404
        )
        assert body(client.get("/api/people", params={"q": "Відкат"})) == []
        assert link(home, home).status_code == 409

        ancestor = body(
            client.post(
                f"/api/people/{home}/relatives",
                json={
                    "action": "mother",
                    "person": {
                        "surname": "Пракорінь",
                        "sex": "female",
                        "birth": {"qualifier": "circa", "start": {"year": 1850}},
                        "life_status": "deceased",
                    },
                    "details": {
                        "type": "parent",
                        "kind": "biological",
                        "role": "mother",
                    },
                },
            ),
            201,
        )["person"]["id"]
        assert body(link(ancestor, partner), 201)
        assert link(child, ancestor).status_code == 409
        adopted = person("Всиновлена")
        assert body(link(home, adopted, {"type": "parent", "kind": "adoptive"}), 201)
        sibling = body(
            client.post(
                f"/api/people/{child}/relatives",
                json={
                    "action": "sibling",
                    "person": {"given_name": "Спільний", "sex": "male"},
                    "shared_parents": [{"id": partner}],
                },
            ),
            201,
        )
        assert [edge["source"] for edge in sibling["relationships"]] == [partner]
        assert sibling["relationships"][0]["details"]["role"] == "mother"
        assert (
            client.post(
                f"/api/people/{child}/relatives",
                json={
                    "action": "sibling",
                    "person": {"given_name": "Відсутній", "sex": "male"},
                    "shared_parents": [{"id": second_partner}],
                },
            ).status_code
            == 409
        )
        namesake = person("Тестовий", "Мар’єнко‑Тест")
        assert body(client.get("/api/stats")) == {"people": 9, "generations": 3}
        assert {
            match["id"]
            for match in body(client.get("/api/people", params={"q": "МАР'ЄНКО-ТЕСТ"}))
        } == {partner, namesake}
        assert [
            match["id"]
            for match in body(
                client.get(
                    "/api/people", params={"q": "МАР'ЄНКО-ТЕСТ", "sex": "female"}
                )
            )
        ] == [partner]
        assert (
            client.post(
                f"/api/people/{home}/relatives",
                json={"action": "mother", "existing_id": namesake},
            ).status_code
            == 422
        )
        assert [
            match["id"]
            for match in body(client.get("/api/people", params={"q": "псевдонім"}))
        ] == [partner]

        g = body(
            client.get(f"/api/graph/{child}", params={"view": "ancestors", "depth": 2})
        )
        assert {item["id"] for item in g["people"]} == {ancestor, partner, home, child}
        assert len(g["people"]) == len({item["id"] for item in g["people"]})
        assert len(g["relationships"]) == 4
        assert g["generations"] == 3
        assert g["collapsible"] == [child]
        assert all(edge["details"]["type"] == "parent" for edge in g["relationships"])
        g = body(
            client.get(
                f"/api/graph/{ancestor}", params={"view": "descendants", "depth": 2}
            )
        )
        assert {child, adopted, home, partner}.issubset(
            {item["id"] for item in g["people"]}
        )
        assert second_partner not in {item["id"] for item in g["people"]}
        g = body(
            client.get(f"/api/graph/{home}", params={"view": "extended", "depth": 2})
        )
        assert (
            sum(edge["details"]["type"] == "partner" for edge in g["relationships"])
            == 2
        )
        assert len(g["relationships"]) == len(
            {edge["id"] for edge in g["relationships"]}
        )
        assert set(g["collapsible"]) == {home, partner}
        shallow = body(client.get(f"/api/graph/{home}", params={"depth": 1}))
        assert shallow["more"] == [partner]
        body(client.get(f"/api/graph/{home}", params={"depth": 20}))
        for depth in (0, 21):
            body(client.get(f"/api/graph/{home}", params={"depth": depth}), 422)
        collapsed = body(
            client.get(
                f"/api/graph/{child}", params={"view": "ancestors", "blocked": child}
            )
        )
        assert [item["id"] for item in collapsed["people"]] == [child]
        assert collapsed["generations"] == 1
        assert collapsed["more"] == [child]
        assert collapsed["collapsible"] == []
        expanded = body(
            client.get(
                f"/api/graph/{child}",
                params={
                    "view": "ancestors",
                    "depth": 1,
                    "expanded": [home, partner],
                },
            )
        )
        assert ancestor in {item["id"] for item in expanded["people"]}

        updated = body(
            client.put(
                f"/api/relationships/{marriage['id']}",
                json={
                    **PARTNER,
                    "start": {
                        "qualifier": "exact",
                        "start": {"year": 1999, "month": 2},
                    },
                },
            )
        )
        assert updated["details"]["start"]["start"]["day"] is None
        assert client.delete(f"/api/relationships/{marriage['id']}").status_code == 204
        assert body(client.get(f"/api/people/{partner}"))["id"] == partner
        assert body(client.get("/api/people", params={"q": "Ярина"}))[0]["id"] == home
        r = client.put(
            f"/api/people/{ancestor}",
            json={
                "surname": "Пракорінь",
                "sex": "female",
                "birth": {
                    "qualifier": "exact",
                    "start": {"year": 1800, "month": 2, "day": 30},
                },
            },
        )
        assert r.status_code == 422
        assert "input" not in r.json()["issues"][0]
        ancestor_record = body(client.get(f"/api/people/{ancestor}"))
        ancestor_record.pop("id")
        ancestor_record["sex"] = "male"
        body(client.put(f"/api/people/{ancestor}", json=ancestor_record))
        updated_parents = body(client.get(f"/api/people/{home}/relationships"))
        assert (
            next(
                edge["details"]["role"]
                for edge in updated_parents["relationships"]
                if edge["source"] == ancestor
            )
            == "father"
        )
        first, second = person("Паралельний А"), person("Паралельний Б")
        with ThreadPoolExecutor(max_workers=2) as pool:
            a = pool.submit(link, first, second)
            b = pool.submit(link, second, first)
            assert sorted([a.result().status_code, b.result().status_code]) == [
                201,
                409,
            ]

    with TestClient(app) as client:
        assert body(client.get("/api/home")) == {"id": home}
        restored = body(client.get(f"/api/people/{ancestor}"))
        assert restored["birth"]["qualifier"] == "circa"
        assert restored["birth"]["start"] == {"year": 1850, "month": None, "day": None}
        assert restored["death"]["qualifier"] == "unknown"
