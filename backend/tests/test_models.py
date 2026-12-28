from uuid import uuid4

import pytest
from pydantic import ValidationError

from korin.models import DateValue, PersonFields, ResearchNoteFields
from korin.storage import (
    flatten_date,
    normalize,
    person_properties,
    person_row,
    stored_date,
)


@pytest.mark.parametrize(
    "value",
    [
        {"qualifier": "unknown"},
        {"qualifier": "exact", "start": {"year": 1902, "month": 1, "day": 17}},
        {"qualifier": "exact", "start": {"year": 1902, "month": 1}},
        {"qualifier": "exact", "start": {"year": 1874}},
        {"qualifier": "circa", "start": {"year": 1850}},
        {"qualifier": "before", "start": {"year": 1917}},
        {"qualifier": "after", "start": {"year": 1917}},
        {
            "qualifier": "range",
            "start": {"year": 1830},
            "end": {"year": 1835, "month": 2},
        },
    ],
)
def test_date_round_trip(value):
    date = DateValue.model_validate(value)
    properties = flatten_date("birth", date)
    assert all(isinstance(part, (str, int)) for part in properties.values())
    assert DateValue.model_validate(stored_date("birth", properties)) == date


@pytest.mark.parametrize(
    "value",
    [
        {"qualifier": "exact", "start": {"year": 1900, "month": 2, "day": 29}},
        {"qualifier": "exact", "start": {"year": 1902, "day": 17}},
        {"qualifier": "range", "start": {"year": 1835}, "end": {"year": 1830}},
        {"qualifier": "unknown", "start": {"year": 1800}},
        {"qualifier": "exact"},
    ],
)
def test_invalid_date(value):
    with pytest.raises(ValidationError):
        DateValue.model_validate(value)


def test_life_status_and_intervals():
    year = {"qualifier": "exact", "start": {"year": 1902}}
    before = {"qualifier": "before", "start": {"year": 1902}}
    with pytest.raises(ValidationError, match="requires deceased"):
        PersonFields.model_validate({"surname": "Test", "sex": "female", "death": year})
    with pytest.raises(ValidationError, match="earlier than birth"):
        PersonFields.model_validate(
            {
                "surname": "Test",
                "sex": "female",
                "life_status": "deceased",
                "birth": year,
                "death": before,
            }
        )
    for birth, death in [
        (year, year),
        ({"qualifier": "circa", "start": {"year": 1905}}, year),
        (year, {"qualifier": "unknown"}),
    ]:
        person = PersonFields.model_validate(
            {
                "surname": "Test",
                "sex": "female",
                "life_status": "deceased",
                "birth": birth,
                "death": death,
            }
        )
        assert person.life_status == "deceased"


def test_search_normalization_preserves_names_at_source():
    person = PersonFields(sex="male", surname="Мар’єнко‑Тест", aliases=["МарʼЄнко"])
    assert normalize(person.surname or "") == "мар'єнко-тест"
    assert person.surname == "Мар’єнко‑Тест"


def test_sex_is_required_and_binary():
    with pytest.raises(ValidationError, match="Field required"):
        PersonFields.model_validate({"surname": "Test"})
    with pytest.raises(ValidationError, match="male.*female"):
        PersonFields.model_validate({"surname": "Test", "sex": "unknown"})
    for sex in ("male", "female"):
        assert PersonFields.model_validate({"surname": "Test", "sex": sex}).sex == sex


def test_person_verification_status():
    fields = {"sex": "female", "surname": "Example"}
    assert PersonFields.model_validate(fields).verification_status == "real"
    for status in ("real", "alleged"):
        person = PersonFields.model_validate({**fields, "verification_status": status})
        properties = person_properties(str(uuid4()), person)
        assert properties["verification_status"] == status
        assert person_row({"person": properties}).verification_status == status
    for invalid in ("unknown", None):
        with pytest.raises(ValidationError, match="verification_status"):
            PersonFields.model_validate({**fields, "verification_status": invalid})


NOTE = {
    "archive_reference": "  Register 42, folio 5  ",
    "finding": "  No matching entry.\nCheck the next volume.  ",
    "researched_on": "2024-02-29",
}


@pytest.mark.parametrize(
    "url", [None, "http://archive.test", "https://архів.укр/метрики?аркуш=1"]
)
def test_research_note_keeps_original_link_and_trims_text(url):
    note = ResearchNoteFields.model_validate({**NOTE, "source_url": url})
    assert note.source_url == url
    assert note.archive_reference == NOTE["archive_reference"].strip()
    assert note.finding == NOTE["finding"].strip()
    assert note.model_dump(mode="json")["researched_on"] == NOTE["researched_on"]


@pytest.mark.parametrize(
    "field,value",
    [
        ("archive_reference", "  "),
        ("archive_reference", "x" * 1001),
        ("finding", "\n"),
        ("finding", "x" * 12001),
        ("source_url", ""),
        ("source_url", "javascript:alert(1)"),
        ("source_url", "file:///private"),
        ("source_url", "https:archive.test"),
        ("source_url", "https://archive.test:bad"),
        ("source_url", "https://user:secret@archive.test"),
        ("source_url", "https://:secret@archive.test"),
        ("researched_on", "2025-02-29"),
        ("researched_on", "2024-02-29T00:00:00"),
        ("researched_on", 1709164800),
    ],
)
def test_invalid_research_note(field, value):
    with pytest.raises(ValidationError, match=field):
        ResearchNoteFields.model_validate({**NOTE, field: value})
