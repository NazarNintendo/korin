import { describe, it, expect } from "vitest";
import {
  calendarEntry,
  calendarName,
  changed,
  seriesDate,
  type Link,
} from "./calendar";
import { emptyPerson, type Person } from "./domain";
import { english } from "./locale";

const person: Person = {
  ...emptyPerson,
  id: "sample",
  given_name: "Ada",
  surname: "Sample",
  birth_surname: "Early",
  birth: { qualifier: "exact", start: { year: 1945, month: 5, day: 6 } },
};
const link: Link = {
  entry: calendarEntry(person, "birth")!,
  series: {
    event_id: "example",
    title: "Ada Sample",
    start: "2026-05-06",
    day: "1945-05-06",
    url: "https://calendar.google.com/",
    etag: "test",
    editable: true,
  },
};

describe("Calendar sidebar", () => {
  it("checks exactness separately for birth and death", () => {
    expect(calendarEntry(person, "birth")).toMatchObject({
      name: "Ada Sample",
      day: "1945-05-06",
    });
    expect(calendarEntry(person, "death")).toBeUndefined();
    for (const qualifier of ["circa", "before", "after", "range"] as const)
      expect(
        calendarEntry(
          { ...person, birth: { ...person.birth, qualifier } },
          "birth",
        ),
      ).toBeUndefined();
    expect(
      calendarEntry(
        {
          ...person,
          birth: { qualifier: "exact", start: { year: 1945, month: 5 } },
        },
        "birth",
      ),
    ).toBeUndefined();
    expect(calendarName({ ...person, patronymic: "Middle" })).toBe(
      "Ada Middle Sample",
    );
    expect(
      calendarEntry(
        { ...person, given_name: null, surname: null, aliases: ["Alias"] },
        "birth",
      ),
    ).toBeUndefined();
  });
  it("checks the actual Google title even when a snapshot includes a birth name", () => {
    const legacy = { ...link.entry, name: "Ada Sample (Early)" };
    expect(changed({ ...link, entry: legacy }, link.entry)).toBe(false);
    for (const title of ["Ada Early", legacy.name, "Ada Sample (details)"]) {
      expect(
        changed({ ...link, series: { ...link.series, title } }, link.entry),
      ).toBe(true);
    }
  });
  it("warns after changes or loss of precision", () => {
    expect(changed(link, link.entry)).toBe(false);
    expect(changed(link, { ...link.entry, name: "Ada Changed" })).toBe(true);
    expect(changed(link, { ...link.entry, day: "1944-05-06" })).toBe(true);
    expect(changed(link, undefined)).toBe(true);
    const moved = { ...link.series, start: "2026-05-07" };
    expect(changed({ ...link, series: moved }, link.entry)).toBe(true);
    expect(seriesDate(moved, english)).toBe("06.05.1945 · repeats 07.05");
  });
});
