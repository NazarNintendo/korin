import os
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from neo4j import GraphDatabase

from korin.google_calendar import Connection
from korin.main import app
from korin.storage import ArchiveError

pytestmark = pytest.mark.integration
PARENT = {"type": "parent", "kind": "biological"}
PARTNER = {"type": "partner", "kind": "marriage"}


def body(response, status=200):
    assert response.status_code == status, response.text
    return response.json()


def test_archive_with_real_neo4j(monkeypatch, tmp_path):
    if os.environ.get("KORIN_INTEGRATION") != "isolated-empty":
        pytest.skip(
            "Set KORIN_INTEGRATION=isolated-empty for a fresh disposable database."
        )
    assert os.environ.get("NEO4J_URI"), "Set the isolated database URI explicitly."
    assert os.environ.get("NEO4J_PASSWORD"), (
        "Set the isolated database password explicitly."
    )
    monkeypatch.delenv("NEO4J_DATABASE", raising=False)
    monkeypatch.setenv("KORIN_CALENDAR_DIR", str(tmp_path))

    # Seed an old-format record before the application runs its migrations.
    legacy = {
        "id": str(uuid4()),
        "surname": "Legacy fixture",
        "search_name": "legacy fixture",
    }
    parent = {
        "id": str(uuid4()),
        "surname": "Parent fixture",
        "search_name": "parent fixture",
        "sex": "female",
        "verification_status": "alleged",
    }
    edge = {"id": str(uuid4()), "kind": "unspecified"}
    with GraphDatabase.driver(
        os.environ["NEO4J_URI"],
        auth=(os.getenv("NEO4J_USER", "neo4j"), os.environ["NEO4J_PASSWORD"]),
    ) as driver:
        before, _, _ = driver.execute_query(
            "MATCH (p:Person) RETURN count(p) AS people", database_="neo4j"
        )
        assert before[0]["people"] == 0, "Use a fresh disposable database."
        driver.execute_query(
            "CREATE (p:Person)-[r:PARENT_OF]->(c:Person) "
            "SET p = $parent, r = $edge, c = $legacy",
            parent=parent,
            edge=edge,
            legacy=legacy,
            database_="neo4j",
        )
        with TestClient(app) as client:
            migrated = body(client.get(f"/api/people/{legacy['id']}"))
            assert migrated["verification_status"] == "real"
        # Inspect stored properties so model defaults cannot mask a missing backfill.
        records, _, _ = driver.execute_query(
            "MATCH (p:Person)-[r:PARENT_OF]->(c:Person) "
            "RETURN properties(p) AS parent, properties(r) AS edge, properties(c) AS child",
            database_="neo4j",
        )
        assert len(records) == 1
        assert records[0]["parent"] == parent
        assert records[0]["edge"] == edge
        assert records[0]["child"] == {
            **legacy,
            "sex": "male",
            "verification_status": "real",
        }
        driver.execute_query(
            "MATCH (p:Person {id: $parent})-[r:PARENT_OF]->(c:Person {id: $child}) "
            "DELETE r, p, c",
            parent=parent["id"],
            child=legacy["id"],
            database_="neo4j",
        )

    with TestClient(app) as client:
        assert body(client.get("/api/home")) == {"id": None}, (
            "Use a fresh disposable database."
        )
        assert body(client.get("/api/people")) == []
        assert body(client.get("/api/stats")) == {
            "people": 0,
            "generations": 0,
            "surnames": {},
        }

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
                        "verification_status": "alleged",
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
        assert body(client.get("/api/stats")) == {
            "people": 9,
            "generations": 3,
            "surnames": {
                "Навчальний": 3,
                "Мар’єнко‑Тест": 2,
                "Дитина другої сім’ї": 1,
                "Пракорінь": 1,
            },
        }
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
        assert {
            p["id"] for p in g["people"] if p["verification_status"] == "alleged"
        } == {ancestor}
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
        ancestor_record.pop("verification_status")
        ancestor_record["sex"] = "male"
        edited = body(client.put(f"/api/people/{ancestor}", json=ancestor_record))
        assert edited["verification_status"] == "alleged"
        updated_parents = body(client.get(f"/api/people/{home}/relationships"))
        assert (
            next(
                edge["details"]["role"]
                for edge in updated_parents["relationships"]
                if edge["source"] == ancestor
            )
            == "father"
        )
        notes = check_research_notes(client, ancestor, home)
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
        assert body(client.get(f"/api/people/{ancestor}/research-notes")) == notes
        restored = body(client.get(f"/api/people/{ancestor}"))
        assert restored["birth"]["qualifier"] == "circa"
        assert restored["birth"]["start"] == {"year": 1850, "month": None, "day": None}
        assert restored["death"]["qualifier"] == "unknown"
        assert restored["verification_status"] == "alleged"
        restored.pop("id")
        restored["verification_status"] = "real"
        body(client.put(f"/api/people/{ancestor}", json=restored))
        assert (
            body(client.get(f"/api/people/{ancestor}"))["verification_status"] == "real"
        )
        check_calendar_series(client)


def check_research_notes(client, person_id, other_id):
    person_url = f"/api/people/{person_id}"
    notes_url = f"{person_url}/research-notes"
    missing_url = f"/api/people/{uuid4()}/research-notes"
    before = body(client.get(person_url))
    family = body(client.get(f"{person_url}/relationships"))
    assert body(client.get(notes_url)) == []
    fields = {
        "archive_reference": "Register 42, folio 5",
        "finding": "Possible match, check the next volume.",
        "researched_on": "2026-06-03",
    }
    body(client.get(missing_url), 404)
    body(client.post(missing_url, json=fields), 404)
    body(client.post(notes_url, json={**fields, "source_url": "file:///private"}), 422)
    first = body(client.post(notes_url, json=fields), 201)
    assert str(UUID(first["id"])) == first["id"]
    assert first == {**fields, "source_url": None, "id": first["id"]}
    earlier = body(
        client.post(notes_url, json={**fields, "researched_on": "2025-11-16"}), 201
    )
    linked = {**fields, "source_url": "https://архів.укр/метрики?аркуш=1"}
    second = body(client.post(notes_url, json=linked), 201)
    assert second == {**linked, "id": second["id"]}
    expected = [*sorted([first, second], key=lambda note: note["id"]), earlier]
    assert body(client.get(notes_url)) == expected
    assert body(client.get(f"/api/people/{other_id}/research-notes")) == []
    assert body(client.get(person_url)) == before
    assert body(client.get(f"{person_url}/relationships")) == family
    return expected


def check_calendar_series(client):
    def exact(year, month, day):
        return {
            "qualifier": "exact",
            "start": {"year": year, "month": month, "day": day},
        }

    fields = {
        "sex": "female",
        "surname": "Sample",
        "given_name": "Ada",
        "birth_surname": "Early",
        "aliases": ["Ada Example"],
        "life_status": "deceased",
        "birth": exact(1945, 5, 6),
        "death": exact(2020, 8, 9),
    }
    first = body(client.post("/api/people", json=fields), 201)["id"]
    second = body(
        client.post("/api/people", json={**fields, "given_name": "Other"}), 201
    )["id"]
    events = {
        "birth": [
            {
                "summary": "Ada Example",
                "start": {"date": "2025-05-06"},
                "end": {"date": "2025-05-07"},
                "description": "<b>Date of birth:</b> 06.05.1945<br><b>Origin:</b> Google form<br>Keep this note.",
                "id": "original",
                "etag": '"first"',
                "recurrence": ["RRULE:FREQ=YEARLY"],
                "htmlLink": "https://calendar.google.com/calendar/event?eid=sample",
            },
        ],
        "death": [],
    }
    writes = []
    fail_delete = True

    async def google(method, url, **kwargs):
        path = url.split("/calendars/")[1].split("/")
        bucket = events[path[0]]
        if method == "GET":
            if len(path) == 2:
                if kwargs["params"].get("fields") == "kind":
                    return {"kind": "calendar#events"}
                assert kwargs["params"]["singleEvents"] == "false"
                return {"items": bucket}
            if not bucket:
                raise ArchiveError(404, "Missing series")
            return next(event for event in bucket if event["id"] == path[2])
        if method == "DELETE":
            assert path[2] == bucket[0]["id"]
            assert kwargs["headers"]["If-Match"] == bucket[0]["etag"]
            if fail_delete:
                raise ArchiveError(503, "Google Calendar is unavailable. Try again.")
            writes.append(method)
            bucket.pop(0)
            return {}
        writes.append(method)
        if method == "POST":
            assert path[0] == "death"
            bucket.append(
                {
                    **kwargs["json"],
                    "etag": '"new"',
                    "htmlLink": "https://calendar.google.com/calendar/event?eid=new",
                }
            )
        else:
            assert method == "PATCH" and path[2] == "original"
            assert kwargs["headers"]["If-Match"] == '"first"'
            bucket[0].update(kwargs["json"], etag='"second"')
        return bucket[-1]

    base = "/api/calendar"
    status = f"{base}/people/{first}"
    body(client.get(status), 403)
    client.headers["X-Korin-Calendar"] = "1"
    assert body(client.get(status)) == {"connected": False, "links": []}
    service = app.state.calendar
    service.connection = Connection(
        client_id="local",
        client_secret="fixture",
        refresh_token="fake",
        calendars={"birth": "birth", "death": "death"},
    )
    service._cache({"access_token": "fixture"})
    service._request = google
    review = body(client.get(f"{base}/review/birth"))
    assert len(review["choices"]) == 1
    assert {"person_id": first, "reason": "strong"} in review["choices"][0]["matches"]

    def entry(review, person_id):
        return next(
            row["entry"]
            for row in review["people"]
            if row["entry"]["person_id"] == person_id
        )

    match = {"entry": entry(review, first), "event_id": "original", "etag": '"first"'}
    other = {**match, "entry": entry(review, second)}
    url = f"{base}/link/birth"
    body(client.post(url, json=[match, other]), 409)
    assert body(client.get(status))["links"] == []
    assert client.post(url, json=[match]).status_code == 204
    body(client.post(url, json=[other]), 409)
    assert body(client.get(f"{base}/review/birth"))["choices"] == []
    assert not writes
    death = entry(
        body(client.get(f"{base}/review/death", params={"person_id": first})), first
    )
    client.headers["Creation-Id"] = str(uuid4())
    assert client.post(f"{base}/create", json=death).status_code == 204
    body(client.post(f"{base}/create", json=death), 409)
    assert len(body(client.get(status))["links"]) == 2
    assert events["death"][0]["summary"] == "Ada Sample"
    assert (
        events["death"][0]["description"]
        == "<b>Date of death:</b> 09.08.2020<br><b>Origin:</b> korin"
    )
    body(
        client.put(
            f"/api/people/{first}",
            json={**fields, "surname": "Changed", "birth": exact(1946, 6, 7)},
        )
    )
    assert writes == ["POST"]
    assert body(client.get(status + "/birth"))["title"] == "Ada Example"
    update = {
        **match,
        "entry": {**match["entry"], "name": "Ada Changed", "day": "1946-06-07"},
    }
    body(client.post(f"{base}/update", json={**update, "etag": '"stale"'}), 409)
    assert client.post(f"{base}/update", json=update).status_code == 204
    assert (
        events["birth"][0]["description"]
        == "<b>Date of birth:</b> 07.06.1946<br><b>Origin:</b> korin<br>Keep this note."
    )
    assert events["birth"][0]["start"] == {"date": "2025-06-07"}
    deletion = status + "/birth/original"
    version = {"If-Match": '"second"'}
    body(
        client.delete(deletion), 422
    )  # A legacy unlink request cannot delete remotely.
    body(client.delete(status + "/birth/wrong", headers=version), 409)
    body(client.delete(deletion, headers={"If-Match": '"first"'}), 409)
    service.connection.calendars["birth"] = "different"
    body(client.delete(deletion, headers=version), 409)
    service.connection.calendars["birth"] = "birth"
    events["birth"][0]["locked"] = True
    body(client.delete(deletion, headers=version), 409)
    events["birth"][0]["locked"] = False
    body(client.delete(deletion, headers=version), 503)
    assert len(body(client.get(status))["links"]) == 2
    fail_delete = False
    assert client.delete(deletion, headers=version).status_code == 204
    assert not events["birth"]
    assert [item["entry"]["kind"] for item in body(client.get(status))["links"]] == [
        "death"
    ]
    body(
        client.put(
            f"/api/people/{first}",
            json={**fields, "birth": {"qualifier": "circa", "start": {"year": 1945}}},
        )
    )
    body(client.post(f"{base}/create", json=match["entry"]), 409)
    assert writes == ["POST", "PATCH", "DELETE"]

    # Recover after a remote deletion and re-create the series with a fresh ID.
    old_id = events["death"].pop()["id"]
    assert body(client.get(status + "/death")) is None
    path = f"{status}/death/{old_id}"
    body(client.delete(path, headers={"If-Match": '"new"'}), 409)
    assert client.delete(path, headers={"If-Match": "missing"}).status_code == 204
    assert not body(client.get(status))["links"]
    client.headers["Creation-Id"] = str(uuid4())
    assert client.post(f"{base}/create", json=death).status_code == 204
    assert events["death"][0]["id"] != old_id
    assert writes == ["POST", "PATCH", "DELETE", "POST"]
