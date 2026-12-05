/** What a person does with the clock, checked in a real browser against what gets saved and shown. */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { event, fakeCloud, saved, startHarness, until } from "./harness.mjs";

let h;
before(async () => { h = await startHarness(); });
after(async () => { await h.close(); });

const seed = () => ({ labels: [event("e1", "Standup", "11:00", 30), event("e2", "Gym", "18:00", 90)] });
const names = async (page) => (await saved(page)).labels.map((l) => l.name).sort();
const rows = (page) => page.locator("#agList .ag .eventName").allTextContents();
const click = (page, selector) => page.evaluate((s) => document.querySelector(s).click(), selector);
const settle = (page) => page.waitForTimeout(400);

describe("events", () => {
  test("loads with its events on the dial and in the list", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    assert.equal(await page.locator("#marks .mark").count(), 2);
    assert.deepEqual(await rows(page), ["Standup", "Gym"]);
    assert.deepEqual(errors, []);
  });

  test("quick add saves the event and shows it", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await page.click("#agAdd");
    await page.fill("#qForm [data-f=name]", "Dentist");
    await page.click("#qAdd");
    await until(() => names(page), (n) => n.includes("Dentist"));
    assert.ok((await rows(page)).includes("Dentist"));
    assert.equal(await page.locator("#marks .mark").count(), 3);
    assert.ok(await page.locator("#quick").isHidden());
    assert.deepEqual(errors, []);
  });

  test("dragging a pill round the dial moves the event, and Undo brings it back", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await settle(page);
    const pill = await page.locator("#marks .mark", { hasText: "Standup" }).boundingBox();
    const clock = await page.locator("#clock").boundingBox();
    const centre = { x: clock.x + clock.width / 2, y: clock.y + clock.height / 2 };
    const from = { x: pill.x + pill.width / 2, y: pill.y + pill.height / 2 };
    const radius = Math.hypot(from.x - centre.x, from.y - centre.y);
    const start = Math.atan2(from.y - centre.y, from.x - centre.x);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      const a = start + (i / 12) * (Math.PI / 2);
      await page.mouse.move(centre.x + radius * Math.cos(a), centre.y + radius * Math.sin(a));
    }
    await page.mouse.up();
    const time = () => saved(page).then((s) => s.labels.find((l) => l.id === "e1").time);
    const moved = await until(time, (t) => t !== "11:00");
    assert.match(moved, /^\d\d:\d\d$/);
    await page.click("#undoBtn");
    await until(time, (t) => t === "11:00");
    assert.deepEqual(errors, []);
  });

  test("unchecking an event hides it from the dial", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await page.locator('#agList .ag[data-id="e2"] .ck').click();
    await until(() => page.locator("#marks .mark", { hasText: "Gym" }).isHidden());
    await page.reload();
    await until(() => page.locator("#marks .mark", { hasText: "Gym" }).isHidden());
    assert.deepEqual(errors, []);
  });

  test("event settings: rename and delete, with Undo", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await page.locator('#agList .ag[data-id="e2"] .tm').dblclick();
    await page.locator("#eventSettings [data-f=name]").fill("Swim");
    await page.locator("#eventSettings [data-f=name]").press("Tab");
    await until(() => names(page), (n) => n.includes("Swim"));
    await page.click("#eventSettingsDelete");
    await until(() => names(page), (n) => !n.includes("Swim"));
    await page.click("#undoBtn");
    await until(() => names(page), (n) => n.includes("Swim"));
    assert.ok((await rows(page)).includes("Swim"));
    assert.deepEqual(errors, []);
  });
});

describe("templates", () => {
  test("design a template, then use it for today", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await click(page, "#manageTemplates");
    await page.fill("#tplNewName", "Work day");
    await page.click("#tplNew");
    await until(() => page.locator("#tplBar").isVisible());
    assert.deepEqual(await rows(page), [], "a new template starts empty");
    await page.click("#agAdd");
    await page.fill("#qForm [data-f=name]", "Deep work");
    await page.click("#qAdd");
    await until(() => saved(page), (s) => s.labels.some((l) => l.tpl && l.name === "Deep work"));
    await click(page, "#tplApply");
    await until(() => rows(page), (r) => r.includes("Deep work"));
    const state = await saved(page);
    assert.equal(state.templates[0].name, "Work day");
    assert.ok(state.labels.some((l) => !l.tpl && l.name === "Deep work" && l.from === state.templates[0].id), "today has its own copy");
    assert.deepEqual(errors, []);
  });
});

describe("timers and stopwatch", () => {
  const running = (page) => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("analogClock.running.v2") || "{}")).length);

  test("start and stop a timer", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    const button = page.locator("#comps .comp .cbtn").first();
    await button.click();
    await until(() => running(page), (n) => n === 1);
    assert.match(await page.locator("#comps .comp").first().getAttribute("class"), /running/);
    await button.click();
    await until(() => running(page), (n) => n === 0);
    assert.deepEqual(errors, []);
  });

  test("add a timer in settings, remove it, undo", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    const count = () => page.locator("#comps .comp").count();
    const start = await count();
    await page.evaluate(() => { document.querySelector("#customMin").value = "7"; document.querySelector("#customAdd").click(); });
    await until(count, (n) => n === start + 1);
    await page.locator("#comps .comp").last().hover();
    await page.locator("#comps .comp .cx").last().click({ force: true });
    await until(count, (n) => n === start);
    await page.click("#undoBtn");
    await until(count, (n) => n === start + 1);
    assert.ok((await saved(page)).timers.some((t) => t.minutes === 7));
    assert.deepEqual(errors, []);
  });

  test("the stopwatch starts and resets", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await page.click("#stopwatchToggle");
    await until(() => saved(page), (s) => s.stopwatch.startedAt > 0);
    await page.click("#stopwatchToggle");
    await until(() => saved(page), (s) => s.stopwatch.startedAt === 0);
    assert.deepEqual(errors, []);
  });
});

describe("unscheduled cards, gauges, settings", () => {
  test("N adds an unscheduled card", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await page.keyboard.press("n");
    await page.keyboard.type("Call the bank");
    await page.keyboard.press("Enter");
    await until(() => saved(page), (s) => s.cards?.some((c) => c.name === "Call the bank"));
    assert.ok(await page.getByText("Call the bank").first().isVisible());
    assert.deepEqual(errors, []);
  });

  test("arrow keys change a gauge", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await click(page, "#gaugeToggle");   // gauges start folded away
    await page.locator('#gaugeGrid [tabindex="0"], #gaugeGrid button').first().focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await until(() => saved(page), (s) => s?.gauges.some((g) => g.value !== 50));
    assert.deepEqual(errors, []);
  });

  test("24-hour view and a display switch are saved", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await page.click("#dialBtn");
    await until(() => saved(page), (s) => s.display.dial24 === true);
    assert.equal(await page.evaluate(() => document.body.classList.contains("dial24")), true);
    await page.keyboard.press("s");
    await until(() => saved(page), (s) => s.simpleView === true);
    assert.deepEqual(errors, []);
  });

  test("a category can be hidden and shown again", async () => {
    const { page, errors } = await h.device({ seed: seed() });
    await page.click("#catBtn");
    await page.locator('#catPop input[type=checkbox]').nth(1).click();
    await until(() => saved(page), (s) => s.display.hiddenCats.length === 1);
    await page.locator('#catPop input[type=checkbox]').nth(1).click();
    await until(() => saved(page), (s) => s.display.hiddenCats.length === 0);
    assert.deepEqual(errors, []);
  });
});

describe("pop-ups close the way they should", () => {
  const outside = async (page) => page.mouse.click(720, 12);
  const cases = [
    { name: "settings", open: "#gear", box: "#panel", escape: true, away: true },
    { name: "quick add", open: "#agAdd", box: "#quick", escape: true, away: true },
    { name: "show / hide menu", open: "#eye", box: ".visPop", escape: true, away: true },
    { name: "categories menu", open: "#catBtn", box: "#catPop", escape: true, away: true },
    { name: "events window", open: "#manageLabels", box: "#lwin", escape: true, away: false },
    { name: "templates window", open: "#manageTemplates", box: "#twin", escape: true, away: false },
    { name: "week planner", open: "#openWeekPlanner", box: "#wwin", escape: true, away: false },
  ];
  for (const c of cases) {
    test(c.name, async () => {
      const { page, errors } = await h.device({ seed: seed() });
      const box = page.locator(c.box);
      const open = async () => { await click(page, c.open); await until(() => box.isVisible()); };
      if (c.escape) { await open(); await page.keyboard.press("Escape"); await until(() => box.isHidden()); }
      await open();
      await box.click({ position: { x: 6, y: 6 } });
      await settle(page);
      assert.ok(await box.isVisible(), "a click inside keeps it open");
      await outside(page);
      await settle(page);
      assert.equal(await box.isHidden(), c.away, "a click outside");
      assert.deepEqual(errors, []);
    });
  }
});

describe("sync", () => {
  test("two tabs of one browser share changes", async () => {
    const d = await h.device({ seed: seed() });
    const other = await d.open();
    await d.page.click("#agAdd");
    await d.page.fill("#qForm [data-f=name]", "From tab one");
    await d.page.click("#qAdd");
    await until(() => rows(other), (r) => r.includes("From tab one"));
    assert.deepEqual(d.errors, []);
  });

  const add = async (page, name) => {
    await page.click("#agAdd");
    await page.fill("#qForm [data-f=name]", name);
    await page.click("#qAdd");
  };
  const tick = (...pages) => async (read, ok) => until(async () => { for (const p of pages) await p.clock.runFor(1500); return read(); }, ok, 15000);

  test("two devices share events, timers and check marks through the server", async () => {
    const cloud = fakeCloud();
    const a = await h.device({ seed: seed(), cloud });
    await tick(a.page)(() => cloud.stored("config"), (s) => s?.labels.length === 2);
    const b = await h.device({ cloud });
    const wait = tick(a.page, b.page);
    await wait(() => rows(b.page), (r) => r.includes("Standup"));
    await add(a.page, "From device A");
    await wait(() => rows(b.page), (r) => r.includes("From device A"));
    await b.page.locator('#agList .ag[data-id="e2"] .ck').click();
    await wait(() => a.page.locator("#marks .mark", { hasText: "Gym" }).isHidden(), Boolean);
    await a.page.locator("#comps .comp .cbtn").first().click();
    await wait(() => b.page.locator("#comps .comp.running").count(), (n) => n === 1);
    assert.deepEqual([...a.errors, ...b.errors], []);
  });

  test("edits made while offline merge with edits made elsewhere", async () => {
    const cloud = fakeCloud();
    const a = await h.device({ seed: seed(), cloud });
    await tick(a.page)(() => cloud.stored("config"), (s) => s?.labels.length === 2);
    const b = await h.device({ cloud });
    const wait = tick(a.page, b.page);
    await wait(() => rows(b.page), (r) => r.length === 2);
    cloud.offline = true;
    await add(a.page, "Offline A");
    await add(b.page, "Offline B");
    await a.page.clock.runFor(2000);
    cloud.offline = false;
    for (const d of [a, b]) {
      await wait(() => rows(d.page), (r) => r.includes("Offline A") && r.includes("Offline B"));
    }
    await wait(() => cloud.stored("config").labels.length, (n) => n === 4);
  });
});
