import pytest
from pydantic import ValidationError

from korin.models import DateValue, PersonFields
from korin.storage import flatten_date, normalize, stored_date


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
