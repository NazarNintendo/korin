import type { Person } from "./domain";

type Name = Pick<Person, "id" | "surname">;
export type SurnameGroup = {
  key: string;
  name: string;
  color: string;
  people: string[];
};

const alphabet = new Intl.Collator("uk");

function normalized(name: string) {
  return name
    .normalize("NFKC")
    .toLocaleLowerCase("uk")
    .replace(/[’ʼ‘]/g, "'")
    .replace(/[‐‑–]/g, "-")
    .replace(/\s+/g, " ");
}

function masculineForms(part: string) {
  const forms = [part];
  if (!/^[а-яґєії][а-яґєії']*$/u.test(part)) return forms;
  if (part.endsWith("а")) forms.push(`${part.slice(0, -1)}ий`);
  if (part.endsWith("я")) forms.push(`${part.slice(0, -1)}ій`);
  if (/(?:[оеєії]в|[иії]н)а$/.test(part)) forms.push(part.slice(0, -1));
  // Some possessive surnames alternate the vowel, as in Ковалева / Ковалів.
  if (/[ое]ва$/.test(part)) forms.push(`${part.slice(0, -3)}ів`);
  if (part.endsWith("єва")) forms.push(`${part.slice(0, -3)}їв`);
  return forms;
}

export function surnameDistance(left: string, right: string): number {
  const a = Array.from(normalized(left));
  const b = Array.from(normalized(right));
  const length = Math.max(a.length, b.length);
  if (!length) return 0;

  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  a.forEach((letter, index) => {
    const next = [index + 1];
    b.forEach((other, column) => {
      next.push(
        Math.min(
          next[column] + 1,
          row[column + 1] + 1,
          row[column] + Number(letter !== other),
        ),
      );
    });
    row = next;
  });
  let suffix = 0;
  while (
    suffix < Math.min(a.length, b.length) &&
    a.at(-1 - suffix) === b.at(-1 - suffix)
  )
    suffix++;
  return 0.8 * (row[b.length] / length) + 0.2 * (1 - suffix / length);
}

function hash(value: string, seed: number) {
  let result = (2166136261 ^ seed) >>> 0;
  for (const letter of value)
    result = Math.imul(result ^ letter.codePointAt(0)!, 16777619);
  result = Math.imul(result ^ (result >>> 16), 0x85ebca6b);
  return (result ^ (result >>> 13)) >>> 0;
}

export function surnameGroups(
  people: Name[],
  focus: string,
  seed: number,
): SurnameGroup[] {
  const names = new Map<string, Omit<SurnameGroup, "color">>();
  let focusedName: string | undefined;
  for (const person of people) {
    const name = person.surname?.trim();
    if (!name) continue;
    const key = normalized(name);
    if (person.id === focus) focusedName = key;
    const group = names.get(key) ?? { key, name, people: [] };
    group.people.push(person.id);
    names.set(key, group);
  }

  const spellings = [...names.keys()].map((key) => ({
    key,
    parts: key.split(/([- ])/u),
  }));
  let anchor = focusedName;
  const groups = new Map<string, Omit<SurnameGroup, "color">>();
  for (const { key, parts } of spellings) {
    const forms = parts.map(masculineForms);
    // Resolve only recorded, unambiguous pairs. An ending alone can be a different surname.
    const matches = spellings.filter(
      (entry) =>
        entry.key !== key &&
        entry.parts.length === forms.length &&
        entry.parts.every((part, index) => forms[index].includes(part)),
    );
    const surname = matches.length === 1 ? matches[0].key : key;
    if (key === focusedName) anchor = surname;
    const group = groups.get(surname) ?? { ...names.get(surname)!, people: [] };
    group.people.push(...names.get(key)!.people);
    groups.set(surname, group);
  }
  const used = new Set<number>();
  const assigned: Array<{ key: string; slot: number }> = [];
  // Keep the focused surname's amber hue reserved while assigning its neighbors.
  if (anchor) used.add(5800);
  return [...groups.values()]
    .map((group) => ({
      group,
      distance: anchor ? surnameDistance(anchor, group.key) : 0,
    }))
    .sort(
      (a, b) =>
        a.distance - b.distance || alphabet.compare(a.group.name, b.group.name),
    )
    .map(({ group, distance }) => {
      const spread = hash(group.key, anchor ? 0 : seed) / 2 ** 32;
      const hue = anchor
        ? 58 - 228 * distance ** 1.45 + (spread - 0.5) * 65 * distance ** 2
        : spread * 360;
      let slot = (Math.round(hue * 100) + 36000) % 36000;
      if (distance > 0.62) {
        // Keep unrelated names visually distinct inside the cool end of the scale.
        const nearbyNames = new Map<string, boolean>();
        const candidate = [0, -23, 23, -46, 46, -69, 69]
          .map((offset) => (slot + offset * 100 + 36000) % 36000)
          .find(
            (value) =>
              value >= 11500 &&
              value <= 34200 &&
              assigned.every((entry) => {
                const gap = Math.abs(value - entry.slot);
                if (Math.min(gap, 36000 - gap) >= 2050) return true;
                const similar =
                  nearbyNames.get(entry.key) ??
                  surnameDistance(group.key, entry.key) <= 0.6;
                nearbyNames.set(entry.key, similar);
                return similar;
              }),
          );
        slot = candidate ?? slot;
      }
      if (group.key !== anchor) {
        while (used.has(slot)) slot = (slot + 23) % 36000;
        used.add(slot);
      }
      assigned.push({ key: group.key, slot });
      return { ...group, color: `oklch(73% 0.13 ${slot / 100})` };
    });
}
