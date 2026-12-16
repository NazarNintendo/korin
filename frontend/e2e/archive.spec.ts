import { test, expect } from "@playwright/test";
import type { Graph, Person } from "../src/domain";

test("build and correct a family from the tree", async ({ page, request }) => {
  test.skip(
    !process.env.KORIN_E2E_URL,
    "Point KORIN_E2E_URL at a fresh disposable Compose project.",
  );
  const before = await request.get("/api/home");
  expect(before.ok()).toBeTruthy();
  expect(await before.json(), "Use a fresh disposable archive").toEqual({
    id: null,
  });
  const crashes: string[] = [];
  page.on("pageerror", (error) => crashes.push(error.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Family tree" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Start with yourself" }),
  ).toBeVisible();
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await page.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/empty.png`,
    });
  }
  await page.getByRole("button", { name: "Add yourself" }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Given name", { exact: true }).fill("Олексій");
  await dialog.getByLabel("Patronymic", { exact: true }).fill("Миколайович");
  await dialog
    .getByLabel("Surname", { exact: true })
    .fill("Навчальний-Лук’яненко");
  await dialog
    .getByRole("combobox", { name: "Birth date", exact: true })
    .selectOption("exact");
  await dialog.getByLabel("Birth date year", { exact: true }).fill("1985");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".person-card")).toHaveCount(1);
  const home = await (await request.get("/api/home")).json();

  await page.getByRole("button", { name: "Add partner", exact: true }).click();
  await dialog.getByLabel("Given name", { exact: true }).fill("Соломія");
  await dialog.getByLabel("Surname", { exact: true }).fill("Умовна");
  await dialog
    .getByRole("combobox", { name: "Union kind" })
    .selectOption("marriage");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Олексій/ })).toBeVisible();
  await page.getByRole("button", { name: "Add child", exact: true }).click();
  await dialog.getByLabel("Given name", { exact: true }).fill("Леся");
  await dialog.getByLabel("Surname", { exact: true }).fill("Синтетична");
  await dialog
    .getByRole("combobox", { name: "Life status" })
    .selectOption("living");
  await dialog.getByLabel("Add a second parent").check();
  await dialog.getByLabel("Second parent", { exact: true }).fill("Соломія");
  await dialog.getByRole("button", { name: /Соломія Умовна/ }).click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Леся Синтетична" }),
  ).toBeVisible();

  const relatives: Graph = await (
    await request.get(`/api/people/${home.id}/relationships`)
  ).json();
  const child = relatives.people.find(
    (person) => person.given_name === "Леся",
  )!;
  const partner = relatives.people.find(
    (person) => person.given_name === "Соломія",
  )!;
  const parents: Graph = await (
    await request.get(`/api/people/${child.id}/relationships`)
  ).json();
  expect(new Set(parents.relationships.map((edge) => edge.source))).toEqual(
    new Set([home.id, partner.id]),
  );

  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Add father", exact: true }).click();
  await dialog.getByLabel("Surname", { exact: true }).fill("Пракорінь");
  await dialog
    .getByRole("combobox", { name: "Birth date", exact: true })
    .selectOption("circa");
  await dialog.getByLabel("Birth date year", { exact: true }).fill("1850");
  await dialog
    .getByRole("combobox", { name: "Life status" })
    .selectOption("deceased");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Пракорінь" })).toBeVisible();
  const ancestors: Graph = await (
    await request.get(`/api/graph/${home.id}?view=ancestors`)
  ).json();
  const ancestor = ancestors.people.find(
    (person) => person.surname === "Пракорінь",
  )!;
  const shared = await request.post("/api/relationships", {
    data: {
      source: ancestor.id,
      target: partner.id,
      details: { type: "parent" },
    },
  });
  expect(shared.status()).toBe(201);
  const thirdResponse = await request.post("/api/people", {
    data: {
      given_name: "Автентифікаційна",
      patronymic: "Олександрівна",
      surname: "Вигадана-Довгопрізвищенко",
    },
  });
  expect(thirdResponse.status()).toBe(201);
  const third: Person = await thirdResponse.json();
  const otherUnion = await request.post("/api/relationships", {
    data: {
      source: home.id,
      target: third.id,
      details: { type: "partner", kind: "partnership" },
    },
  });
  expect(otherUnion.status()).toBe(201);
  const adopted = await request.post(`/api/people/${home.id}/relatives`, {
    data: {
      action: "child",
      person: { given_name: "Ірина", surname: "Приклад" },
      details: { type: "parent", kind: "adoptive" },
      second_parent: { id: third.id },
    },
  });
  expect(adopted.status()).toBe(201);

  await page.reload();
  await expect(page.locator(".person-card")).toHaveCount(6);
  await expect(page.locator(".junction")).toHaveCount(2);
  await expect(page.getByRole("heading", { name: /Олексій/ })).toBeVisible();
  await expect
    .poll(() =>
      page.locator(".person-card").evaluateAll((cards) => {
        const canvas = document
          .querySelector(".canvas")
          ?.getBoundingClientRect();
        return Boolean(
          canvas &&
          cards.every((card) => {
            const bounds = card.getBoundingClientRect();
            return (
              bounds.left >= canvas.left &&
              bounds.right <= canvas.right &&
              bounds.top >= canvas.top &&
              bounds.bottom <= canvas.bottom
            );
          }),
        );
      }),
    )
    .toBe(true);
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await page.waitForTimeout(350);
    await page.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/desktop.png`,
    });
  }
  await page.getByRole("button", { name: "Ancestors", exact: true }).click();
  await expect(page.locator(".person-card")).toHaveCount(2);
  await page.getByRole("button", { name: "Descendants", exact: true }).click();
  await expect(page.locator(".person-card")).toHaveCount(3);
  await page
    .getByRole("button", { name: "Extended family", exact: true })
    .click();
  await expect(page.locator(".person-card")).toHaveCount(6);
  await page.getByRole("button", { name: "Add generation" }).click();
  await expect(page.getByText("3 generations")).toBeVisible();
  await page
    .getByRole("button", {
      name: "Collapse branch for Олексій Миколайович Навчальний-Лук’яненко",
    })
    .click();
  await expect(page.locator(".person-card")).toHaveCount(1);
  await page
    .getByRole("button", {
      name: "Expand branch for Олексій Миколайович Навчальний-Лук’яненко",
    })
    .click();
  await expect(page.locator(".person-card")).toHaveCount(6);

  await page
    .getByRole("button", {
      name: "Edit partner link to Автентифікаційна Олександрівна Вигадана-Довгопрізвищенко",
    })
    .click();
  await dialog.getByRole("button", { name: "Unlink", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Unlink relationship", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  await page.getByRole("searchbox", { name: "Search people" }).fill("Вигадана");
  await page
    .locator(".archive-results")
    .getByRole("button", { name: /Автентифікаційна.*Вигадана/ })
    .click();
  await expect(
    page.getByRole("heading", { name: /Автентифікаційна/ }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Олексій/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await page.waitForTimeout(350);
    await page.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/mobile.png`,
      fullPage: true,
    });
  }
  expect(crashes).toEqual([]);
});
