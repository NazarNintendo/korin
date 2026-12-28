import { expect, it } from "vitest";
import { localDate, validSourceLink } from "./research-notes";

it("keeps the local research day on both sides of midnight", () => {
  expect(localDate(new Date(2024, 1, 29, 0, 1))).toBe("2024-02-29");
  expect(localDate(new Date(2024, 1, 29, 23, 59))).toBe("2024-02-29");
});

it.each([
  "http://example.test/catalogue",
  "https://архів.укр/метрики?аркуш=1",
  "https://example.test/collection@archive",
])("accepts an archive link %s", (value) => {
  expect(validSourceLink(value)).toBe(true);
});

it.each([
  "file:///private",
  "javascript:alert(1)",
  "https:archive.test",
  "https://archive.test:bad",
  "https://@archive.test",
  "https://user:secret@archive.test",
  "https://:secret@archive.test",
])("rejects unsafe or invalid sources %s", (value) => {
  expect(validSourceLink(value)).toBe(false);
});
