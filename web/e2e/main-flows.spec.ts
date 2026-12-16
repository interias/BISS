import { expect, test } from "@playwright/test";
import { countTaps, Entries, entryIdFrom, findFood, totalKcal } from "./helpers";

// Core flows of SPEC 8 against the compose stack: the web app proxies /api/v1 to the api.

let entries: Entries;
let bananaId: number;

test.beforeEach(async ({ request }) => {
  entries = new Entries(request);
  bananaId = await findFood(request, "banane", "Banane roh");
});

test.afterEach(async () => {
  await entries.cleanup();
});

test("a recent chip logs the amount last logged, Rückgängig removes it", async ({ page }) => {
  await entries.create(bananaId, 240, "snack"); // makes the banana a recent food
  await page.goto("/");
  const diary = page.getByRole("region", { name: "Tagebuch" });
  const bananas = diary.getByRole("button", { name: /Banane roh/ });
  await expect(bananas.first()).toBeVisible();
  const count = await bananas.count();
  const before = await totalKcal(page);

  const chip = page
    .getByRole("group", { name: "Zuletzt gegessen" })
    .getByRole("button", { name: /^Banane roh\s*240 g$/ });
  const created = await entryIdFrom(page, "POST", /^\/api\/v1\/entries$/, () => chip.click());
  entries.track(created.id);
  expect(created.grams).toBe(240); // the amount last logged, not the standard serving of 120 g

  await expect(page.getByRole("status")).toContainText(/Banane roh eingetragen · \d+ kcal/);
  await expect(diary.locator(`[data-entry-id="${created.id}"]`)).toBeVisible();
  await expect(bananas).toHaveCount(count + 1);
  await expect.poll(() => totalKcal(page)).toBeGreaterThan(before);

  await page.getByRole("button", { name: "Rückgängig" }).click();
  await expect(diary.locator(`[data-entry-id="${created.id}"]`)).toHaveCount(0);
  await expect(bananas).toHaveCount(count);
  await expect.poll(() => totalKcal(page)).toBe(before);
});

test("searching banane and logging 120 g shows the entry on top of the diary", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Lebensmittel suchen" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("textbox", { name: "Suchen" }).fill("banane");
  await sheet.getByRole("button", { name: /^Banane roh/ }).first().click();

  await expect(sheet.getByRole("heading", { name: "Banane roh" })).toBeVisible();
  await expect(sheet.getByRole("spinbutton", { name: "Menge" })).toHaveValue("120");
  await expect(sheet.getByRole("button", { name: /^Mahlzeit/ })).toHaveCount(0);

  const created = await entryIdFrom(page, "POST", /^\/api\/v1\/entries$/, () =>
    sheet.getByRole("button", { name: /^Eintragen · \d+ kcal$/ }).click(),
  );
  entries.track(created.id);

  await expect(sheet).toHaveCount(0);
  const diary = page.getByRole("region", { name: "Tagebuch" });
  const entry = diary.locator(`[data-entry-id="${created.id}"]`);
  await expect(entry).toBeVisible();
  // Newest first, without meal sections.
  await expect(diary.locator("[data-entry-id], [data-group-id]").first()).toHaveAttribute("data-entry-id", String(created.id));
  await expect(diary.getByText("Frühstück")).toHaveCount(0);
  await expect(entry).toContainText("Banane roh");
  await expect(entry).toContainText("120 g");
});

test("a serving chip stays under the finger while each tap adds one more", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Lebensmittel suchen" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("textbox", { name: "Suchen" }).fill("banane");
  await sheet.getByRole("button", { name: /^Banane roh/ }).first().click();
  const chip = sheet.getByTestId("serving-chips").getByRole("button").first();
  const spot = (await chip.boundingBox())!;
  const amount = sheet.getByRole("spinbutton", { name: "Menge" });

  let before = await amount.inputValue();
  for (let tap = 0; tap < 4; tap++) {
    // Always the same spot on the screen, as a quick thumb taps.
    await page.mouse.click(spot.x + 12, spot.y + spot.height / 2);
    await expect(amount).not.toHaveValue(before);
    before = await amount.inputValue();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    // Neither a wrap nor the "−" moves the chip: the next tap hits it again.
    const now = (await chip.boundingBox())!;
    expect([now.x, now.y]).toEqual([spot.x, spot.y]);
  }
  await expect(chip).toContainText(/\d+ × /);
});

test("the empty search lists the foods last used; one of them is logged within the budget", async ({ page }) => {
  await entries.create(bananaId, 120, "snack");
  const taps = await countTaps(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Lebensmittel suchen" }).click();
  const sheet = page.getByRole("dialog");
  // The banana was logged just now: it stands first among the foods last used.
  await sheet.getByRole("group", { name: "Zuletzt" }).getByRole("button").first().click();
  await expect(sheet.getByRole("heading", { name: "Banane roh" })).toBeVisible();

  const created = await entryIdFrom(page, "POST", /^\/api\/v1\/entries$/, () =>
    sheet.getByRole("button", { name: /^Eintragen · \d+ kcal$/ }).click(),
  );
  entries.track(created.id);
  expect(await taps(), "Suche + 2").toBe(3);
});

test("the back button closes the search and the app stays", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Lebensmittel suchen" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("textbox", { name: "Suchen" })).toBeVisible();

  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "BISS" })).toBeVisible();
  // The sheet opens again and closes by back again.
  await page.getByRole("button", { name: "Lebensmittel suchen" }).click();
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Tagebuch" })).toBeVisible();
});

test("an unknown product comes from Open Food Facts, opens the amount sheet and is logged", async ({ page, request }) => {
  // The stub's invented product (web/e2e/off-stub); after a first run it is a food already.
  const local = await (await request.get(`/api/v1/foods/search?q=${encodeURIComponent("Zippelmo")}`)).json();
  const known = local.hits.some((hit: { name: string }) => hit.name === "Zippelmo Beerenmüsli");
  await page.goto("/");
  await page.getByRole("button", { name: "Lebensmittel suchen" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("textbox", { name: "Suchen" }).fill("Zippelmo");
  const scope = known ? sheet : sheet.getByRole("group", { name: "Open Food Facts" });
  if (!known) await expect(scope.getByText("Daten von Open Food Facts (ODbL)")).toBeVisible();
  await scope.getByRole("button", { name: /^Zippelmo Beerenmüsli/ }).click();

  await expect(sheet.getByRole("heading", { name: "Zippelmo Beerenmüsli" })).toBeVisible();
  await expect(sheet.getByRole("spinbutton", { name: "Menge" })).toHaveValue("50");
  const created = await entryIdFrom(page, "POST", /^\/api\/v1\/entries$/, () =>
    sheet.getByRole("button", { name: /^Eintragen · \d+ kcal$/ }).click(),
  );
  entries.track(created.id);
  expect(created.grams).toBe(50);
  await expect(page.locator(`[data-entry-id="${created.id}"]`)).toContainText("Zippelmo Beerenmüsli");
});

test("opening an entry and saving 90 g updates its values", async ({ page }) => {
  const seeded = await entries.create(bananaId, 120, "snack");
  await page.goto("/");
  const entry = page.locator(`[data-entry-id="${seeded.id}"]`);
  await expect(entry).toContainText("120 g");
  await entry.click();

  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: "Entfernen" })).toBeVisible();
  const minus = sheet.getByRole("button", { name: "weniger" });
  for (let i = 0; i < 4; i++) await minus.click(); // 110, 100, 95, 90
  await expect(sheet.getByRole("spinbutton", { name: "Menge" })).toHaveValue("90");

  const saved = await entryIdFrom(page, "PATCH", new RegExp(`^/api/v1/entries/${seeded.id}$`), () =>
    sheet.getByRole("button", { name: /^Speichern · \d+ kcal$/ }).click(),
  );
  expect(saved.grams).toBe(90);
  expect(saved.macros.kcal).toBeLessThan(seeded.macros.kcal);

  await expect(entry).toContainText("90 g");
  await expect(entry).toContainText(String(Math.round(saved.macros.kcal)));
  await expect(page.getByRole("status")).toContainText("Gespeichert");
});

test("a failed save is said above the open sheet; Nochmal saves and the sheet stays until then", async ({ page }) => {
  const seeded = await entries.create(bananaId, 120, "snack");
  await page.goto("/");
  const entry = page.locator(`[data-entry-id="${seeded.id}"]`);
  await entry.click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "weniger" }).click(); // 110
  const path = new RegExp(`/api/v1/entries/${seeded.id}$`);
  await page.route(path, (route) => route.abort());
  await sheet.getByRole("button", { name: /^Speichern · \d+ kcal$/ }).click();

  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Das hat nicht geklappt.");
  // Seen, not hidden under the sheet: the toast is what lies at its middle.
  const box = (await alert.boundingBox())!;
  const onTop = await page.evaluate(
    ([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-toast]"),
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(onTop).toBe(true);
  await expect(sheet).toBeVisible();

  await page.unroute(path);
  const saved = await entryIdFrom(page, "PATCH", new RegExp(`^/api/v1/entries/${seeded.id}$`), () =>
    alert.getByRole("button", { name: "Nochmal" }).click(),
  );
  expect(saved.grams).toBe(110);
  await expect(sheet).toHaveCount(0);
  await expect(entry).toContainText("110 g");
});

test("with a keyboard the first Tab leads straight to the search", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Lebensmittel suchen" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Direkt zur Suche" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Suchen" })).toBeVisible();
});

test("on a narrow screen (zoom) names, bars, the date and the tabs keep their room", async ({ page }) => {
  const seeded = await entries.create(bananaId, 120, "snack");
  await page.setViewportSize({ width: 260, height: 700 });
  await page.goto("/");
  const name = page.locator(`[data-entry-id="${seeded.id}"]`).getByText("Banane roh");
  await expect(name).toBeVisible();
  // Not cut: the whole name fits its box.
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  const width = page.viewportSize()!.width;
  for (const key of ["protein", "carbs", "fat"]) {
    const box = (await page.getByTestId(`macro-${key}`).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  const title = (await page.getByRole("heading", { name: "BISS" }).boundingBox())!;
  const date = (await page.getByRole("button", { name: /, Tag wählen$/ }).boundingBox())!;
  expect(date.x + date.width).toBeLessThanOrEqual(width);
  // Beside the title or under it, never on it.
  expect(date.x >= title.x + title.width || date.y >= title.y + title.height).toBe(true);
  for (const label of ["Heute", "Rezepte", "Statistik"]) {
    const text = page.getByRole("navigation").getByText(label, { exact: true });
    expect(await text.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

test("removing an entry takes it out of the diary; Rückgängig brings it back", async ({ page }) => {
  const seeded = await entries.create(bananaId, 120, "snack");
  await page.goto("/");
  const entry = page.locator(`[data-entry-id="${seeded.id}"]`);
  await entry.click();
  await page.getByRole("dialog").getByRole("button", { name: "Entfernen" }).click();
  await expect(entry).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("entfernt");
  expect((await page.request.delete(`/api/v1/entries/${seeded.id}`)).status()).toBe(404);

  // The same food, grams and meal as a new entry.
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/v1/entries"),
    page.getByRole("button", { name: "Rückgängig" }).click(),
  ]);
  const restored: { id: number; grams: number; meal: string } = await response.json();
  entries.track(restored.id);
  expect(restored).toMatchObject({ grams: 120, meal: "snack" });
  await expect(page.locator(`[data-entry-id="${restored.id}"]`)).toBeVisible();
});

test("on a phone the page never scrolls and the dock stays at the bottom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  // More entries than fit on the screen: the diary scrolls, the page does not.
  for (let n = 0; n < 12; n++) await entries.create(bananaId, 100 + n, "snack");
  await page.goto("/");
  const search = page.getByRole("button", { name: "Lebensmittel suchen" });
  await expect(search).toBeInViewport({ ratio: 1 });

  const scrolled = await page.evaluate(() => {
    window.scrollTo(0, 400);
    return [window.scrollY, document.documentElement.scrollHeight - window.innerHeight];
  });
  expect(scrolled).toEqual([0, 0]);

  // The diary scrolls inside; the dock does not move.
  const before = await search.boundingBox();
  await page.getByRole("region", { name: "Tagebuch" }).locator("[data-entry-id]").last().scrollIntoViewIfNeeded();
  expect(await search.boundingBox()).toEqual(before);
  await expect(search).toBeInViewport({ ratio: 1 });
});

test("with the keyboard open the search field stays in view while the hits scroll", async ({ page }) => {
  // A phone with the keyboard up: resizes-content leaves about this much page above it.
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto("/");
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /interactive-widget=resizes-content/);
  await page.getByRole("button", { name: "Lebensmittel suchen" }).click();
  const sheet = page.getByRole("dialog");
  const field = sheet.getByRole("textbox", { name: "Suchen" });
  await field.fill("banane");
  await expect(sheet.getByRole("button", { name: /^Banane roh/ }).first()).toBeVisible();
  const box = await sheet.boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(420);
  await sheet.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(field).toBeInViewport();
});
