import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import type { Graph, Person } from "../src/domain";

const deviceScale = 2;
const exportScale = 4;
test.use({ deviceScaleFactor: deviceScale });

async function exportTree(page: Page) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PNG", exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("korin-tree.png");
  const png = await readFile((await download.path())!);
  expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
  return {
    png,
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    download,
  };
}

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
  const mark = await page.locator(".brand-icon").getAttribute("src");
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", mark!);
  const stats = page.locator(".tree-stats dd");
  const inspectorIdentity = page.locator("#person-inspector .identity");
  await expect(stats).toHaveText(["0 / 0", "0 / 0"]);
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await page.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/empty.png`,
    });
  }
  await page.getByRole("button", { name: "Add yourself" }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  const select = (name: string) =>
    dialog.getByRole("combobox", { name, exact: true });
  const radio = (name: string) =>
    dialog.getByRole("radio", { name, exact: true });
  const parentRole = dialog.getByRole("textbox", {
    name: "Parent role",
    exact: true,
  });
  await dialog.getByLabel("Given name", { exact: true }).fill("Олексій");
  await dialog.getByLabel("Patronymic", { exact: true }).fill("Миколайович");
  await dialog
    .getByLabel("Surname", { exact: true })
    .fill("Навчальний-Лук’яненко");
  await expect(radio("Living")).toBeChecked();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(radio("Male")).toBeFocused();
  await radio("Male").press("Space");
  await expect(select("Birth date")).toHaveValue("exact");
  await expect(select("Birth date precision")).toHaveValue("day");
  const day = dialog.getByLabel("Birth date day", { exact: true });
  const month = dialog.getByLabel("Birth date month", { exact: true });
  const year = dialog.getByLabel("Birth date year", { exact: true });
  await day.pressSequentially("32");
  await expect(day).toBeFocused();
  await day.clear();
  await day.pressSequentially("0");
  await expect(day).toBeFocused();
  await page.keyboard.type("5");
  await expect(month).toBeFocused();
  await page.keyboard.type("041985");
  await expect(day).toHaveValue("05");
  await expect(month).toHaveValue("04");
  await expect(year).toBeFocused();
  await expect(year).toHaveValue("1985");
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await dialog.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/add-person-desktop.png`,
    });
  }
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".person-card")).toHaveCount(1);
  await expect(page.locator(".person-card .card-age")).toHaveText(/^\(\d+\)$/);
  await expect(page.locator(".person-card .card-portrait")).toHaveJSProperty(
    "naturalWidth",
    192,
  );
  await expect(stats).toHaveText(["1 / 1", "1 / 1"]);
  await expect(inspectorIdentity.locator(".card-portrait")).toHaveAttribute(
    "src",
    (await page.locator(".person-card .card-portrait").getAttribute("src"))!,
  );
  await expect(inspectorIdentity.locator(".card-age")).toHaveText(/^\(\d+\)$/);
  await expect(
    inspectorIdentity.getByRole("img", { name: "Male" }),
  ).toBeVisible();
  await expect(
    inspectorIdentity.getByRole("img", { name: "Living" }),
  ).toBeVisible();
  const home = await (await request.get("/api/home")).json();
  const homePerson: Person = await (
    await request.get(`/api/people/${home.id}`)
  ).json();
  expect(homePerson.sex).toBe("male");
  expect(homePerson.birth.start).toEqual({ year: 1985, month: 4, day: 5 });

  await page.getByRole("button", { name: "Add partner", exact: true }).click();
  await dialog.getByLabel("Given name", { exact: true }).fill("Соломія");
  await dialog.getByLabel("Surname", { exact: true }).fill("Умовна");
  await radio("Female").press("Space");
  await dialog
    .getByRole("combobox", { name: "Union kind" })
    .selectOption("marriage");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Олексій/ })).toBeVisible();
  const partnerCard = page
    .locator(".person-card")
    .filter({ hasText: "Соломія Умовна" });
  await expect(partnerCard.locator(".card-portrait")).toHaveAttribute(
    "src",
    /middle-aged-female[-.]/,
  );
  await expect(partnerCard.locator(".card-age")).toHaveCount(0);
  const unrelatedMan = await request.post("/api/people", {
    data: { given_name: "Семен", surname: "Умовна", sex: "male" },
  });
  expect(unrelatedMan.status()).toBe(201);
  await page.getByRole("button", { name: "Add mother", exact: true }).click();
  await expect(radio("Female")).toBeChecked();
  await expect(radio("Male")).toBeDisabled();
  await expect(parentRole).toHaveValue("mother");
  await expect(parentRole).not.toBeEditable();
  await dialog.getByLabel("Surname", { exact: true }).fill("Умовна");
  await expect(
    dialog.getByRole("button", { name: /Соломія Умовна/ }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: /Семен Умовна/ }),
  ).toBeHidden();
  await dialog
    .getByRole("button", { name: "Link existing", exact: true })
    .click();
  await dialog.getByLabel("Person to link", { exact: true }).fill("Умовна");
  await expect(
    dialog.getByRole("button", { name: /Соломія Умовна/ }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: /Семен Умовна/ }),
  ).toBeHidden();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Add parent", exact: true }).click();
  await radio("Female").press("Space");
  await expect(parentRole).toHaveValue("mother");
  await radio("Male").press("Space");
  await expect(parentRole).toHaveValue("father");
  await expect(parentRole).not.toBeEditable();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.getByRole("button", { name: "Add child", exact: true }).click();
  await dialog.getByLabel("Given name", { exact: true }).fill("Леся");
  await dialog.getByLabel("Surname", { exact: true }).fill("Синтетична");
  await radio("Female").press("Space");
  await expect(parentRole).toHaveValue("father");
  await dialog.getByLabel("Add a second parent").check();
  await dialog.getByLabel("Second parent", { exact: true }).fill("Соломія");
  await dialog.getByRole("button", { name: /Соломія Умовна/ }).click();
  await expect(parentRole.last()).toHaveValue("mother");
  await expect(parentRole.last()).not.toBeEditable();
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
  expect(partner.birth.qualifier).toBe("unknown");
  const parents: Graph = await (
    await request.get(`/api/people/${child.id}/relationships`)
  ).json();
  expect(new Set(parents.relationships.map((edge) => edge.source))).toEqual(
    new Set([home.id, partner.id]),
  );

  const namesake = await request.post("/api/people", {
    data: {
      given_name: "Данило",
      patronymic: "Данилович",
      surname: "Пракорінь",
      sex: "male",
    },
  });
  expect(namesake.status()).toBe(201);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Add father", exact: true }).click();
  await expect(radio("Male")).toBeChecked();
  await expect(radio("Female")).toBeDisabled();
  await dialog.getByLabel("Surname", { exact: true }).fill("Пракорінь");
  await expect(
    dialog.getByRole("button", { name: /Данило Данилович Пракорінь/ }),
  ).toBeVisible();
  await dialog.getByLabel("Given name", { exact: true }).fill("Петро");
  await dialog.getByLabel("Patronymic", { exact: true }).fill("Іванович");
  await dialog
    .getByRole("combobox", { name: "Birth date", exact: true })
    .selectOption("circa");
  await select("Birth date precision").selectOption("year");
  await dialog.getByLabel("Birth date year", { exact: true }).fill("1850");
  await radio("Deceased").press("Space");
  await expect(select("Death date")).toHaveValue("exact");
  await expect(select("Death date precision")).toHaveValue("day");
  await expect(
    dialog.getByText("Possible matches.", { exact: false }),
  ).toBeHidden();
  await page.setViewportSize({ width: 375, height: 620 });
  await parentRole.scrollIntoViewIfNeeded();
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeInViewport({ ratio: 1 });
  const form = dialog.locator("form");
  expect(await form.evaluate((element) => element.scrollTop)).toBeGreaterThan(
    0,
  );
  const formBounds = (await form.boundingBox())!;
  const footerBounds = (await dialog.locator("footer").boundingBox())!;
  expect(formBounds.y + formBounds.height).toBeLessThanOrEqual(footerBounds.y);
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await dialog.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/add-person-short.png`,
    });
  }
  await save.click();
  await expect(dialog).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 960 });
  await expect(
    page.getByRole("heading", { name: "Петро Іванович Пракорінь" }),
  ).toBeVisible();
  const ancestors: Graph = await (
    await request.get(`/api/graph/${home.id}?view=ancestors`)
  ).json();
  const ancestor = ancestors.people.find(
    (person) => person.surname === "Пракорінь",
  )!;
  expect(ancestor.death.qualifier).toBe("unknown");
  const ancestorCard = page
    .locator(".person-card")
    .filter({ hasText: "Петро Іванович" });
  await expect(
    ancestorCard.getByRole("img", { name: "Male", exact: true }),
  ).toBeVisible();
  await expect(
    ancestorCard.getByRole("img", { name: "Deceased", exact: true }),
  ).toBeVisible();
  await expect(ancestorCard.locator(".lucide-skull")).toHaveCount(1);
  await expect(ancestorCard.locator(".initials")).toBeVisible();
  await expect(ancestorCard.locator(".card-age")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit person", exact: true }).click();
  await expect(radio("Deceased")).toBeChecked();
  await page.setViewportSize({ width: 375, height: 640 });
  const togglePositions = await dialog
    .locator(".person-toggle")
    .evaluateAll((groups) =>
      groups.map((group) => group.getBoundingClientRect().top),
    );
  expect(togglePositions).toHaveLength(2);
  expect(togglePositions[0]).toBe(togglePositions[1]);
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await dialog.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/edit-person-toggles.png`,
    });
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await radio("Female").press("Space");
  await dialog.getByLabel("Surname", { exact: true }).fill("Корольова");
  await dialog
    .getByLabel("Birth surname", { exact: true })
    .fill("Навчальний-Лук’яненко");
  await select("Death date").selectOption("exact");
  await select("Death date precision").selectOption("year");
  await dialog.getByLabel("Death date year", { exact: true }).fill("1920");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    ancestorCard.getByRole("img", { name: "Female", exact: true }),
  ).toBeVisible();
  await expect(ancestorCard.locator(".card-age")).toHaveText("(≈70)");
  await expect(inspectorIdentity.locator(".card-age")).toHaveText("(≈70)");
  await expect(ancestorCard.locator(".initials")).toBeVisible();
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
      sex: "female",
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
      person: {
        given_name: "Іриней",
        surname: "Корольов",
        birth_surname: "Навчальний-Лук’яненко",
        sex: "male",
      },
      details: { type: "parent", kind: "adoptive" },
      second_parent: { id: third.id },
    },
  });
  expect(adopted.status()).toBe(201);

  await page.reload();
  await expect(page.locator(".person-card")).toHaveCount(6);
  await expect(page.locator(".junction")).toHaveCount(2);
  await expect(page.getByRole("heading", { name: /Олексій/ })).toBeVisible();
  const map = page.getByRole("button", { name: "Surname map", exact: true });
  await expect(map).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".surname-legend")).toHaveCount(0);
  await map.click();
  await expect(map).toHaveAttribute("aria-pressed", "true");
  const legend = page.locator(".surname-legend li");
  await expect(legend).toHaveCount(5);
  await expect(legend.first()).toHaveText("Навчальний-Лук’яненко");
  await expect(legend.filter({ hasText: /^Корольов$/ })).toHaveCount(1);
  await expect(legend.filter({ hasText: "Корольова" })).toHaveCount(0);
  const focusCard = page.locator('.person-card[data-focus="true"]');
  const surnameCard = page
    .locator(".person-card")
    .filter({ hasText: "Іриней Корольов" });
  await expect(surnameCard).toHaveAttribute("data-surname", "корольов");
  await expect(ancestorCard).toHaveAttribute("data-surname", "корольов");
  await expect(surnameCard).not.toHaveAttribute(
    "data-surname",
    (await focusCard.getAttribute("data-surname"))!,
  );
  await expect(page.locator(".surname-regions g[data-surname]")).toHaveCount(5);

  const cardPositions = () =>
    page
      .locator(".react-flow__node-person")
      .evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLElement).style.transform),
      );
  const positionsBefore = await cardPositions();
  const legendGroup = page.getByRole("button", {
    name: "Корольов",
    exact: true,
  });
  const singleSurname = page.getByRole("button", {
    name: "Синтетична",
    exact: true,
  });
  await legendGroup.click();
  await expect(legendGroup).toHaveAttribute("aria-pressed", "true");
  await expect(surnameCard).toHaveAttribute(
    "data-surname-emphasis",
    "highlighted",
  );
  await expect(ancestorCard).toHaveAttribute(
    "data-surname-emphasis",
    "highlighted",
  );
  await expect(focusCard).toHaveCSS("opacity", "0.38");
  await expect(
    page.locator('.surname-region-world > [data-surname="корольов"]'),
  ).toHaveAttribute("data-surname-emphasis", "highlighted");
  await expect(
    page.locator('.surname-region-world > [data-surname-emphasis="dimmed"]'),
  ).toHaveCount(4);

  await singleSurname.press("Enter");
  await expect(legendGroup).toHaveAttribute("aria-pressed", "false");
  await expect(singleSurname).toHaveAttribute("aria-pressed", "true");
  const highlightedCard = page.locator(
    '.person-card[data-surname-emphasis="highlighted"]',
  );
  await expect(highlightedCard).toContainText("Синтетична");
  await expect
    .poll(() =>
      highlightedCard.evaluate((card) => {
        const viewport = card.closest(".react-flow")!.getBoundingClientRect();
        const bounds = card.getBoundingClientRect();
        return Math.hypot(
          bounds.x + bounds.width / 2 - viewport.x - viewport.width / 2,
          bounds.y + bounds.height / 2 - viewport.y - viewport.height / 2,
        );
      }),
    )
    .toBeLessThan(35);
  expect(await cardPositions()).toEqual(positionsBefore);
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await page.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/surname-highlight.png`,
    });
  }
  await singleSurname.click();
  await expect(singleSurname).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("[data-surname-emphasis]")).toHaveCount(0);
  await expect(focusCard).toHaveCSS("opacity", "1");
  expect(await cardPositions()).toEqual(positionsBefore);

  const withMap = await exportTree(page);
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await page.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/surname-map.png`,
    });
  }
  await map.click();
  await expect(page.locator(".surname-legend, .surname-regions")).toHaveCount(
    0,
  );
  await expect(stats).toHaveText(["6 / 8", "3 / 3"]);
  await expect(page.locator(".generation-index li")).toHaveText([
    "-1",
    "0",
    "+1",
  ]);
  const highlight = page.locator("path.edge-highlight").first();
  await expect(highlight).not.toHaveCSS("display", "none");
  const sweep = page.locator(".edge-highlight linearGradient");
  await expect
    .poll(() =>
      sweep.evaluate((element) => {
        const { animVal } = (element as SVGLinearGradientElement)
          .gradientTransform;
        return animVal.numberOfItems ? animVal.getItem(0).matrix.f : 0;
      }),
    )
    .toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(highlight).toHaveCSS("display", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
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
  const viewport = page.locator(".react-flow__viewport");
  const graphZoom = () =>
    viewport.evaluate(
      (element) => new DOMMatrix(getComputedStyle(element).transform).a,
    );
  for (let index = 0; index < 3; index++) {
    const previous = await graphZoom();
    await page.getByRole("button", { name: "Zoom In", exact: true }).click();
    await expect.poll(graphZoom).toBeGreaterThan(previous);
  }
  const rendered = await page.evaluate(() => {
    const canvas = document.querySelector(".canvas")!.getBoundingClientRect();
    const cards = [
      ...document.querySelectorAll<HTMLElement>(".react-flow__node-person"),
    ].map((node) => {
      const { e: x, f: y } = new DOMMatrix(getComputedStyle(node).transform);
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node.querySelector(".person-card")!);
      return {
        x,
        y,
        width: node.offsetWidth,
        height: node.offsetHeight,
        offscreen:
          rect.right > canvas.right ||
          rect.left < canvas.left ||
          rect.top < canvas.top ||
          rect.bottom > canvas.bottom,
        rgb: style.backgroundColor.match(/\d+/g)!.map(Number),
      };
    });
    const edges = [
      ...document.querySelectorAll<SVGPathElement>(".react-flow__edge-path"),
    ].map((edge) => edge.getBBox());
    const bounds = [...cards, ...edges];
    const left = Math.floor(Math.min(...bounds.map((point) => point.x)));
    const top = Math.floor(Math.min(...bounds.map((point) => point.y)));
    return {
      left,
      top,
      cards,
      width:
        Math.ceil(Math.max(...bounds.map(({ x, width }) => x + width))) - left,
      height:
        Math.ceil(Math.max(...bounds.map(({ y, height }) => y + height))) - top,
      legendHeight:
        document.querySelector<HTMLElement>(".canvas-legend")?.offsetHeight ??
        0,
    };
  });
  expect(rendered.cards.some((card) => card.offscreen)).toBe(true);
  const zoomed = await graphZoom();
  const full = await exportTree(page);
  expect(withMap.height).toBeGreaterThan(full.height);
  expect(await graphZoom()).toBeGreaterThanOrEqual(zoomed);
  expect(full.width).toBe(exportScale * (rendered.width + 64));
  expect(full.height).toBe(
    exportScale * (rendered.height + 64 + rendered.legendHeight),
  );
  const colors = await page.evaluate(
    async ({ data, samples }) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0);
      return samples.map(({ x, y }) => [
        ...context.getImageData(x, y, 1, 1).data,
      ]);
    },
    {
      data: full.png.toString("base64"),
      samples: rendered.cards.map(({ x, y, width, height }) => ({
        x: Math.round(exportScale * (x - rendered.left + width - 8 + 32)),
        y: Math.round(exportScale * (y - rendered.top + height / 2 + 32)),
      })),
    },
  );
  expect(colors).toEqual(rendered.cards.map(({ rgb }) => [...rgb, 255]));
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await full.download.saveAs(
      `${process.env.KORIN_E2E_SCREENSHOTS}/korin-tree.png`,
    );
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
  await expect(stats).toHaveText(["1 / 8", "1 / 3"]);
  await expect(
    page.getByRole("button", { name: "Download PNG", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Fit view", exact: true }).click();
  await expect.poll(graphZoom).toBe(1);
  const name = page.locator(".person-card .card-copy strong");
  const offset = await name.evaluate((element, scale) => {
    const nameRect = element.getBoundingClientRect();
    const card = element.closest(".person-card")!;
    const cardRect = card.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      x: Math.round(scale * (32 + nameRect.left - cardRect.left)),
      y: Math.round(scale * (32 + nameRect.top - cardRect.top)),
      family: style.fontFamily,
      weight: style.fontWeight,
      inkRed: Number(style.color.match(/\d+/)![0]),
      backgroundRed: Number(
        getComputedStyle(card).backgroundColor.match(/\d+/)![0],
      ),
    };
  }, deviceScale);
  expect(offset.family).toContain("Lora");
  expect(offset.weight).toBe("600");
  const liveName = await name.screenshot();
  const collapsed = await exportTree(page);
  expect(collapsed.width).toBeLessThan(full.width);
  expect(collapsed.height).toBeLessThan(full.height);
  const lettering = await page.evaluate(
    async ({
      live,
      exported,
      x,
      y,
      comparisonScale,
      inkRed,
      backgroundRed,
    }) => {
      async function pixels(data: string, scale = 1) {
        const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
        const bitmap = await createImageBitmap(
          new Blob([bytes], { type: "image/png" }),
        );
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width * scale;
        canvas.height = bitmap.height * scale;
        const context = canvas.getContext("2d")!;
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return {
          width: canvas.width,
          height: canvas.height,
          rgba: context.getImageData(0, 0, canvas.width, canvas.height).data,
        };
      }
      const actual = await pixels(live);
      const captured = await pixels(exported, comparisonScale);
      // Keep partial glyph coverage when comparing antialiased pixels.
      const ink = (red: number) =>
        Math.max(
          0,
          Math.min(1, (red - backgroundRed) / (inkRed - backgroundRed)),
        );
      // Compare local ink coverage so downsampling at a glyph edge counts in both renders.
      function localInk(image: typeof actual, col: number, row: number) {
        const read = (column: number, line: number) =>
          column >= 0 &&
          column < image.width &&
          line >= 0 &&
          line < image.height
            ? ink(image.rgba[4 * (line * image.width + column)])
            : 0;
        return (
          (4 * read(col, row) +
            read(col - 1, row) +
            read(col + 1, row) +
            read(col, row - 1) +
            read(col, row + 1)) /
          8
        );
      }
      let best = { similarity: 0, coverage: 0 };
      // The live card can sit on a fractional pixel after fitting the canvas.
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          let liveInk = 0;
          let exportInk = 0;
          let commonInk = 0;
          for (let row = 0; row < actual.height; row++) {
            for (let col = 0; col < actual.width; col++) {
              const livePixel = localInk(actual, col, row);
              const exportPixel = localInk(
                captured,
                x + dx + col,
                y + dy + row,
              );
              liveInk += livePixel;
              exportInk += exportPixel;
              commonInk += Math.min(livePixel, exportPixel);
            }
          }
          const similarity = (2 * commonInk) / (liveInk + exportInk);
          if (similarity > best.similarity)
            best = { similarity, coverage: exportInk / liveInk };
        }
      }
      return best;
    },
    {
      live: liveName.toString("base64"),
      exported: collapsed.png.toString("base64"),
      x: offset.x,
      y: offset.y,
      comparisonScale: deviceScale / exportScale,
      inkRed: offset.inkRed,
      backgroundRed: offset.backgroundRed,
    },
  );
  expect(lettering.similarity).toBeGreaterThan(0.84);
  expect(Math.abs(lettering.coverage - 1)).toBeLessThan(0.1);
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
  await page
    .getByRole("combobox", { name: "Language", exact: true })
    .selectOption("uk");
  await expect(
    page.getByRole("heading", { name: "Родинне дерево" }),
  ).toBeVisible();
  await expect(
    page.getByRole("searchbox", { name: "Пошук людей" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Завантажити PNG" }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByRole("button", { name: "Додати матір", exact: true }).click();
  await expect(dialog.getByRole("radio", { name: "Жіноча" })).toBeChecked();
  await expect(
    dialog.getByRole("combobox", { name: "Дата народження", exact: true }),
  ).toHaveValue("exact");
  await expect(dialog.locator(".point-fields label > span")).toHaveText([
    "Точність",
    "День",
    "Місяць",
    "Рік",
  ]);
  await expect(
    dialog.getByRole("spinbutton", { name: "Дата народження · місяць" }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("textbox", { name: "Роль у родині" }),
  ).toHaveValue("Мати");
  if (process.env.KORIN_E2E_SCREENSHOTS) {
    await dialog.screenshot({
      path: `${process.env.KORIN_E2E_SCREENSHOTS}/ukrainian-form.png`,
    });
  }
  await dialog.getByRole("button", { name: "Скасувати", exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "uk");
  await expect(
    page.getByRole("heading", { name: "Родинне дерево" }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Мова", exact: true })
    .selectOption("en");
  await expect(
    page.getByRole("heading", { name: "Family tree" }),
  ).toBeVisible();
  const guest = await request.post(`/api/people/${home.id}/relatives`, {
    data: {
      action: "child",
      person: { given_name: "Гість", birth_surname: "Корольов", sex: "male" },
    },
  });
  expect(guest.status()).toBe(201);
  await page.getByRole("searchbox", { name: "Search people" }).fill("Гість");
  await page
    .locator(".archive-results")
    .getByRole("button", { name: /Гість/ })
    .click();
  await expect(focusCard).toContainText("Гість");
  await map.click();
  await expect(page.locator(".surname-legend ul")).toHaveCSS(
    "flex-direction",
    "column",
  );
  await expect(legend).toHaveText([
    "Корольов",
    "Навчальний-Лук’яненко",
    "Синтетична",
    "Умовна",
  ]);
  await expect(focusCard).not.toHaveAttribute("data-surname", /.+/);
  expect(crashes).toEqual([]);
});
