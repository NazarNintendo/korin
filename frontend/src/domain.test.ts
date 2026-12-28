import { describe, expect, it } from "vitest";
import {
  emptyPerson,
  formatDate,
  lifeLabel,
  personAge,
  personLabel,
  personName,
  verificationLabel,
  type DateValue,
} from "./domain";
import { translation } from "./locale";

describe("genealogical display", () => {
  it("marks hypotheses independently of names and life status", () => {
    const person = { ...emptyPerson, given_name: "Леся" };
    expect(person.verification_status).toBe("real");
    expect(personLabel(person)).toBe("Леся");
    expect(verificationLabel("real", translation.uk)).toBe("Підтверджено");
    const alleged = { ...person, verification_status: "alleged" } as const;
    expect(personLabel(alleged)).toBe("Леся (Alleged)");
    expect(personLabel(alleged, translation.uk)).toBe("Леся (Припущення)");
    expect(personName(alleged)).toBe("Леся");
    expect(lifeLabel(alleged)).toBe("Dates unknown");
  });

  it("preserves qualifiers and input precision", () => {
    expect(
      formatDate({
        qualifier: "exact",
        start: { year: 1902, month: 1, day: 17 },
      }),
    ).toBe("17.01.1902");
    expect(
      formatDate({ qualifier: "exact", start: { year: 1902, month: 1 } }),
    ).toBe("January 1902");
    expect(formatDate({ qualifier: "exact", start: { year: 1874 } })).toBe(
      "1874",
    );
    expect(formatDate({ qualifier: "circa", start: { year: 1850 } })).toBe(
      "circa 1850",
    );
    expect(formatDate({ qualifier: "before", start: { year: 1917 } })).toBe(
      "before 1917",
    );
    expect(formatDate({ qualifier: "after", start: { year: 1917 } })).toBe(
      "after 1917",
    );
    expect(
      formatDate({
        qualifier: "range",
        start: { year: 1830 },
        end: { year: 1835 },
      }),
    ).toBe("1830–1835");
  });

  it("uses entered name order and does not guess life status", () => {
    expect(
      personName({
        ...emptyPerson,
        given_name: "Олексій",
        patronymic: "Ілліч",
        surname: "Лук’яненко-Пробний",
      }),
    ).toBe("Олексій Ілліч Лук’яненко-Пробний");
    expect(lifeLabel({ ...emptyPerson, life_status: "deceased" })).toBe(
      "Deceased",
    );
    expect(
      lifeLabel({
        ...emptyPerson,
        birth: { qualifier: "exact", start: { year: 1985 } },
      }),
    ).toBe("b. 1985");
  });
});

describe("person age", () => {
  const today = new Date(2026, 5, 14);
  const alive = { ...emptyPerson, life_status: "living" } as const;
  const deceased = { ...emptyPerson, life_status: "deceased" } as const;
  const exact = (year: number, month?: number, day?: number): DateValue => ({
    qualifier: "exact",
    start: { year, month, day },
  });

  it("counts completed birthdays through today or the date of death", () => {
    expect(personAge({ ...alive, birth: exact(2008, 6, 15) }, today)).toEqual({
      years: 17,
      approximate: false,
    });
    expect(
      personAge(
        { ...deceased, birth: exact(1950, 6, 14), death: exact(2010, 6, 14) },
        today,
      ),
    ).toEqual({ years: 60, approximate: false });
    expect(personAge({ ...alive, birth: exact(2026, 6, 14) }, today)).toEqual({
      years: 0,
      approximate: false,
    });
  });

  it("estimates from the known calendar bounds of partial and circa dates", () => {
    expect(personAge({ ...alive, birth: exact(1990, 7) }, today)).toEqual({
      years: 35,
      approximate: true,
    });
    expect(
      personAge(
        {
          ...deceased,
          birth: { qualifier: "circa", start: { year: 1900 } },
          death: exact(1975),
        },
        today,
      ),
    ).toEqual({ years: 75, approximate: true });
    expect(personAge({ ...alive, birth: exact(2026) }, today)).toEqual({
      years: 0,
      approximate: true,
    });
  });

  it("omits ages without two usable dates or an explicit living status", () => {
    const birth = exact(1980, 5, 9);
    const unusableDates: DateValue[] = [
      { qualifier: "unknown" },
      { qualifier: "before", start: { year: 1980 } },
      { qualifier: "after", start: { year: 1980 } },
      { qualifier: "range", start: { year: 1980 }, end: { year: 1982 } },
    ];
    for (const date of unusableDates) {
      expect(personAge({ ...alive, birth: date }, today)).toBeUndefined();
      expect(
        personAge({ ...deceased, birth, death: date }, today),
      ).toBeUndefined();
    }
    expect(personAge({ ...emptyPerson, birth }, today)).toBeUndefined();
    expect(personAge({ ...alive, birth: exact(2027) }, today)).toBeUndefined();
    expect(
      personAge({ ...deceased, birth, death: exact(1979) }, today),
    ).toBeUndefined();
  });
});
