import { expect, it } from "vitest";
import { surnameDistance, surnameGroups } from "./surname-map";

it("ranks spelling variants and shared endings ahead of unrelated names", () => {
  const root = "Калініченко";
  const variant = surnameDistance(root, "Каленіченко");
  const ending = surnameDistance(root, "Совенко");
  const unrelated = surnameDistance(root, "Бацура");
  expect(variant).toBeLessThan(ending);
  expect(ending).toBeLessThan(unrelated);
});

it("uses current surnames and normalizes punctuation and case", () => {
  const people = [
    { id: "root", surname: "Лук’яненко", birth_surname: "Тест" },
    { id: "relative", surname: " ЛУКʼЯНЕНКО ", birth_surname: null },
    { id: "other", surname: "Тест", birth_surname: "Лук’яненко" },
    { id: "unknown", surname: null, birth_surname: "Лук’яненко" },
  ];
  const groups = surnameGroups(people, "root", 7);
  const root = groups.find((group) => group.people.includes("root"));
  expect(root?.people).toEqual(["root", "relative"]);
  expect(root?.color).toBe("oklch(73% 0.13 58)");
  expect(groups.map((group) => group.people)).toHaveLength(2);
  expect(groups).toEqual(surnameGroups(people, "root", 8));
});

it.each([
  ["Корольова", "Корольов"],
  ["Ковалева", "Ковалів"],
  ["Левицька", "Левицький"],
  ["Крайня", "Крайній"],
  ["Семенова-Левицька", "Семенов-Левицький"],
])("uses one masculine legend entry for %s and %s", (female, male) => {
  const people = [
    { id: "female", surname: female },
    { id: "male", surname: male },
  ];
  const [group, ...rest] = surnameGroups(people, "female", 7);
  expect(rest).toEqual([]);
  expect(group.name).toBe(male);
  expect(group.people).toEqual(["female", "male"]);
  expect(group.color).toBe("oklch(73% 0.13 58)");
});

it("preserves standalone and ambiguous spellings", () => {
  const people = [
    "Ковалева",
    "Ковалев",
    "Ковалів",
    "Левицька",
    "Мороза",
    "Мороз",
  ].map((surname, index) => ({ surname, id: String(index) }));
  expect(surnameGroups(people, "0", 7)).toHaveLength(people.length);
});

it("counts hidden variants in the archive without highlighting or listing hidden people", () => {
  const people = [
    { id: "root", surname: "Корольова" },
    { id: "other", surname: "Лук’яненко" },
  ];
  const groups = surnameGroups(people, "root", 7, {
    Корольов: 3,
    Корольова: 2,
    "Лук’яненко": 1,
    ЛУКʼЯНЕНКО: 2,
    Гість: 1,
  });
  expect(groups).toMatchObject([
    { name: "Корольов", people: ["root"], total: 5 },
    { name: "Лук’яненко", people: ["other"], total: 3 },
  ]);
});

it("keeps counts separate when a hidden spelling makes a match ambiguous", () => {
  const people = [
    { id: "root", surname: "Ковалева" },
    { id: "other", surname: "Ковалів" },
  ];
  const groups = surnameGroups(people, "root", 7, {
    Ковалева: 2,
    Ковалів: 1,
    Ковалев: 1,
  });
  expect(groups).toMatchObject([
    { name: "Ковалева", total: 2 },
    { name: "Ковалів", total: 1 },
  ]);
});

it("lists the focus first, then names in increasing distance from it", () => {
  const surnames = ["Бацура", "Совенко", "Каленіченко", "Калініченко"];
  const people = surnames.map((surname, index) => ({
    surname,
    id: String(index),
  }));
  expect(surnameGroups(people, "3", 7).map(({ name }) => name)).toEqual(
    [...surnames].reverse(),
  );
});

it("draws distinct, stable colors for the current session when the focus has no surname", () => {
  const people = [
    { id: "root", surname: null, birth_surname: "Зразок" },
    ...Array.from({ length: 179 }, (_, id) => ({
      id: String(id),
      surname: `Умовний ${id}`,
    })),
  ];
  const groups = surnameGroups(people, "root", 20);
  expect(groups).toHaveLength(179);
  expect(new Set(groups.map(({ color }) => color)).size).toBe(groups.length);
  expect(surnameGroups(people, "root", 20)).toEqual(groups);
  expect(surnameGroups(people, "root", 21)).not.toEqual(groups);
});

it("sorts randomly colored entries alphabetically", () => {
  const names = ["Ярема", "Коваль", "Бацура"];
  const people = names.map((surname, index) => ({
    surname,
    id: String(index),
  }));
  expect(surnameGroups(people, "missing", 20).map(({ name }) => name)).toEqual(
    [...names].reverse(),
  );
});
