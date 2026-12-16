import { describe, expect, it } from "vitest";
import { formatDate, lifeLabel, personName, emptyPerson } from "./domain";

describe("genealogical display", () => {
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
