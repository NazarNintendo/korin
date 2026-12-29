import { test, expect } from "@playwright/test";
import { emptyPerson, type Person } from "../src/domain";
import { calendarEntry, type Series, type Link } from "../src/calendar";

test("review a series, warn about edits and keep death independent", async ({
  page,
}) => {
  test.skip(!process.env.KORIN_E2E_URL, "Use a disposable project.");
  const person: Person = {
    ...emptyPerson,
    id: "fixture",
    sex: "female",
    given_name: "Ada",
    surname: "Sample",
    birth_surname: "Early",
    life_status: "deceased",
    birth: { qualifier: "exact", start: { year: 1945, month: 5, day: 6 } },
    death: { qualifier: "exact", start: { year: 2020, month: 8, day: 9 } },
  };
  const otherPerson: Person = {
    ...emptyPerson,
    id: "other-fixture",
    given_name: "Grace",
    surname: "Sample",
    birth: person.birth,
  };
  const birth = calendarEntry(person, "birth")!;
  const death = calendarEntry(person, "death")!;
  const series: Series = {
    event_id: "parent",
    title: "Ada Sample (Early)",
    day: birth.day,
    start: "2026-05-06",
    url: "https://calendar.google.com/calendar/event?eid=sample",
    etag: "first",
    editable: true,
  };
  const links: Link[] = [];
  const writes: string[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.slice(4);
    const send = (json: unknown) => route.fulfill({ json });
    if (req.method() !== "GET") {
      writes.push(path);
      if (path === "/calendar/link/birth") {
        expect(req.postDataJSON()).toEqual([
          { entry: birth, event_id: "parent", etag: "first" },
        ]);
        links.push({ entry: birth, series });
      } else if (path === "/calendar/create") {
        expect(req.headers()["creation-id"]).toBeTruthy();
        expect(req.postDataJSON()).toEqual(death);
        links.push({
          entry: death,
          series: {
            ...series,
            event_id: "death",
            title: death.name,
            day: death.day,
            start: "2026-08-09",
          },
        });
      } else if (path === "/calendar/people/fixture/death/death") {
        expect(req.method()).toBe("DELETE");
        expect(req.headers()["if-match"]).toBe("second");
        links.splice(
          links.findIndex(({ entry }) => entry.kind === "death"),
          1,
        );
      } else throw new Error("Unexpected mutation");
      return route.fulfill({ status: 204 });
    }
    if (path === "/home") return send({ id: person.id });
    if (path === "/stats")
      return send({ people: 2, generations: 1, surnames: { Sample: 2 } });
    if (path === "/graph/fixture" || path.endsWith("/relationships"))
      return send({
        people: [person, otherPerson],
        relationships: [],
        generations: 1,
        more: [],
        limited: false,
        collapsible: [],
      });
    if (path.endsWith("/photo")) return route.fulfill({ status: 204 });
    if (path.endsWith("/research-notes")) return send([]);
    if (path === "/calendar/people/fixture")
      return send({ connected: true, links });
    if (path === `/calendar/people/${otherPerson.id}`)
      return send({ connected: true, links: [] });
    if (path === "/calendar/people/fixture/birth") return send(series);
    if (path === "/calendar/people/fixture/death")
      return send({
        ...links.find(({ entry }) => entry.kind === "death")?.series,
        etag: "second",
      });
    if (path === "/calendar/review/birth")
      return send({
        people: [{ entry: birth, aliases: [] }],
        choices: [
          { series, matches: [{ person_id: person.id, reason: "strong" }] },
          ...Array.from({ length: 5 }, (_, i) => ({
            series: { ...series, event_id: "other" + i, title: "Other " + i },
            matches: [],
          })),
        ],
      });
    if (path === "/calendar/review/death")
      return send({ people: [{ entry: death, aliases: [] }], choices: [] });
    throw new Error("Unexpected route " + path);
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 390, height: 710 });
  const deathDate = person.death;
  person.death = emptyPerson.death;
  await page.goto("/");
  const addDeath = button("Add death anniversary to Google Calendar");
  const deathTooltipTrigger = page
    .locator(".calendar-add")
    .filter({ has: addDeath });
  await expect(addDeath).toBeDisabled();
  await expect(deathTooltipTrigger).toHaveCSS("cursor", "not-allowed");
  await expect(addDeath.locator("svg.lucide-link-2-off")).toBeVisible();
  await deathTooltipTrigger.focus();
  await expect(page.getByRole("tooltip")).toHaveText(
    "Enter an exact death date with day, month and year.",
  );
  person.death = deathDate;
  await page.reload();
  await expect(addDeath.locator("svg.lucide-link-2")).toBeVisible();
  await button("Google Calendar settings").click();
  await button("Review birthdays").click();
  await expect(button("Link selected (0)")).toBeDisabled();
  await expect(page.getByText("Other 0")).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Show all" }).check();
  await expect(page.getByText("Other 0")).toBeVisible();
  await page
    .getByRole("combobox", { name: "Link Ada Sample (Early) to" })
    .selectOption(person.id);
  await expect(button("Link selected (1)")).toBeInViewport();
  expect(writes).toEqual([]);
  await button("Link selected (1)").click();
  const event = page.getByRole("link", {
    name: "View birthday in Google Calendar",
  });
  await expect(event).toHaveAttribute("href", series.url);
  await expect(page.getByText("Review differences")).toHaveCount(1);
  await addDeath.click();
  await button("New series…").click();
  const notes = page.locator(".calendar-notes");
  await expect(notes).toContainText("Date of death: 09.08.2020");
  await expect(notes).toContainText("Origin: korin");
  await button("Create series").click();
  await expect(
    page.getByRole("link", {
      name: "View death anniversary in Google Calendar",
    }),
  ).toBeVisible();
  person.surname = "Changed";
  person.birth = {
    qualifier: "exact",
    start: { year: 1946, month: 6, day: 7 },
  };
  await page.reload();
  await expect(page.getByText("Review differences")).toHaveCount(2);
  await expect(page.getByText(/Korin · Ada Changed.*07.06.1946/)).toBeVisible();
  await expect(
    page.getByText(/Google .*Ada Sample \(Early\).*06.05.1945/),
  ).toBeVisible();
  await page
    .getByRole("status")
    .filter({ hasText: "07.06.1946" })
    .getByRole("button", { name: "Review" })
    .click();
  const cards = page.locator(".calendar-record");
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("Ada Changed");
  await expect(cards.last()).toContainText("Ada Sample (Early)");
  await expect(page.locator(".calendar-direction")).toBeVisible();
  expect((await cards.last().boundingBox())!.y).toBeGreaterThan(
    (await cards.first().boundingBox())!.y,
  );
  await button("Update series…").click();
  await expect(button("Update entire series")).toBeVisible();
  await expect(notes).toContainText("Date of birth: 07.06.1946");
  await expect(notes.locator("strong")).toHaveText([
    "Date of birth:",
    "Origin:",
  ]);
  await expect(page.getByText(/Other notes and reminders/)).toBeVisible();
  await button("Cancel").click();
  await button("Close dialog").click();
  await page.setViewportSize({ width: 1100, height: 780 });
  await button("Edit death anniversary series").click();
  await expect(cards.last()).toContainText("Death Anniversaries");
  expect((await cards.last().boundingBox())!.x).toBeGreaterThan(
    (await cards.first().boundingBox())!.x,
  );
  await button("Update series…").click();
  await expect(notes).toContainText("Date of death: 09.08.2020");
  await button("Cancel").click();
  await button("Delete series…").click();
  await expect(page.getByText(/all past and future occurrences/)).toBeVisible();
  await button("Cancel").click();
  expect(writes).toEqual(["/calendar/link/birth", "/calendar/create"]);
  await button("Delete series…").click();
  await button("Delete entire series").click();
  await expect(addDeath).toBeEnabled();
  await expect(event).toBeVisible();
  expect(writes.at(-1)).toBe("/calendar/people/fixture/death/death");

  const calendar = page.getByRole("region", { name: "Google Calendar" });
  await page.getByRole("button", { name: /Grace Sample/ }).click();
  await expect(
    page.getByRole("heading", { name: "Grace Sample" }),
  ).toBeVisible();
  await expect(calendar).toHaveCount(1);
  await expect(event).toHaveCount(0);
  await expect(button("Add birthday to Google Calendar")).toBeEnabled();
  await page.getByRole("button", { name: /Ada Changed/ }).click();
  await expect(event).toBeVisible();
  await expect(calendar).toHaveCount(1);
});
