import assert from "node:assert/strict";
import { test } from "node:test";
import { F, cleanFields } from "../../src/js/state/field-schema.js";
import { TOPICS } from "../../src/js/store/bus.js";
import { createRenderer } from "../../src/js/ui/renderer.js";

const SPEC = { name: F.text("Place", 60, true), color: F.color("#7b9cff"), cat: F.check((v, ctx) => ctx.cats.has(v)), len: F.int(5, 1440, 120), urg: F.flag(), pos: F.pos(), date: F.check((v, c, raw) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !raw.tpl) };

test("a field that is missing or the wrong type becomes its default", () => {
  assert.deepEqual(cleanFields(SPEC, {}, { cats: new Set() }), { name: "Place", color: "#7b9cff", cat: "", len: 120, urg: false, pos: null, date: "" });
  const bad = cleanFields(SPEC, { name: 5, color: "red", cat: 7, len: "x", urg: "yes", pos: { x: "a" } }, { cats: new Set() });
  assert.equal(bad.name, "Place"); assert.equal(bad.color, "#7b9cff"); assert.equal(bad.len, 120); assert.equal(bad.urg, false); assert.equal(bad.pos, null);
});
test("numbers are clamped, refs must point at something, unknown fields are dropped", () => {
  const ok = cleanFields(SPEC, { name: "Gym", len: 99999, cat: "c1", extra: 1, pos: { x: 2, y: 0.123456 } }, { cats: new Set(["c1"]) });
  assert.equal(ok.len, 1440); assert.equal(ok.cat, "c1"); assert.equal("extra" in ok, false); assert.deepEqual(ok.pos, { x: 1, y: 0.1235 });
  assert.equal(cleanFields(SPEC, { cat: "gone" }, { cats: new Set(["c1"]) }).cat, "");
});
test("a date only counts when the card is not a template's", () => {
  assert.equal(cleanFields(SPEC, { date: "2026-12-09" }, { cats: new Set() }).date, "2026-12-09");
  assert.equal(cleanFields(SPEC, { date: "2026-12-09", tpl: "t" }, { cats: new Set() }).date, "");
});
test("a redraw that is skipped while busy is remembered until the next run", () => {
  let busy = true, drawn = 0;
  const r = createRenderer(() => { drawn++; }, () => busy);
  assert.equal(r.run(), false); assert.equal(r.pending, true); assert.equal(drawn, 0);
  busy = false; assert.equal(r.run(), true); assert.equal(r.pending, false); assert.equal(drawn, 1);
  busy = true; r.run(); r.cancel(); assert.equal(r.pending, false);
});
test("every topic has a description", () => {
  for (const [topic, why] of Object.entries(TOPICS)) assert.ok(why.length > 5, topic);
});

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const JS = new URL("../../src/js/", import.meta.url).pathname;
const src = (p) => readFileSync(join(JS, p), "utf8");
test("a model does not import its view: it announces the change on the bus", () => {
  assert.doesNotMatch(src("unscheduled/cards-model.js"), /from "\.\/cards-view\.js"/);
  assert.doesNotMatch(src("places/places-model.js"), /from "\.\/places(-sidebar)?\.js"/);
});
test("shared/ knows neither events nor places", () => {
  for (const f of readdirSync(join(JS, "shared"))) assert.doesNotMatch(src(`shared/${f}`), /from "\.\.\/(places|unscheduled|events)\//, f);
});
test("only ui/mode-state.js writes the mode attributes of the body", () => {
  for (const dir of ["places", "unscheduled", "shared", "events"]) for (const f of readdirSync(join(JS, dir))) assert.doesNotMatch(src(`${dir}/${f}`), /body\.dataset\.(kind|scope)|"addPlaceMode"/, `${dir}/${f}`);
});

import { poolSessions, poolMinutesLeft, poolHere } from "../../src/js/domain/pools.js";
test("weekly pools: sessions count once per template, minutes are used up piece by piece", () => {
  const items = [{ tpl: "a", quota: "p", m: 30 }, { tpl: "a", quota: "p", m: 20 }, { tpl: "b", quota: "p", m: 60 }, { tpl: "b", quota: "other", m: 5 }, { tpl: "", quota: "p", m: 99 }];
  assert.equal(poolSessions(items, "p"), 2);
  assert.equal(poolMinutesLeft({ id: "p", minutes: 60 }, items, "a", (x) => x.m), 10);
  assert.equal(poolMinutesLeft({ id: "p", minutes: 60 }, items, "b", (x) => x.m), 0);
  assert.equal(poolMinutesLeft({ id: "p", minutes: 60 }, items, "c", (x) => x.m), 60);
  assert.equal(poolHere(items, "p", "a"), true); assert.equal(poolHere(items, "p", "c"), false);
});
import { wrapDay, hhmm, fmtShort, durText } from "../../src/js/domain/time.js";
test("time helpers wrap and format minutes of the day", () => {
  assert.equal(wrapDay(-30), 1410); assert.equal(wrapDay(1500), 60); assert.equal(hhmm(1500), "01:00");
  assert.equal(fmtShort(0), "12:00a"); assert.equal(fmtShort(13 * 60 + 5), "1:05p");
  assert.equal(durText(150), "2h 30m"); assert.equal(durText(45), "45m"); assert.equal(durText(180), "3h");
});

import { trackPointer } from "../../src/js/ui/pointer-track.js";
function fakeTarget() {
  const l = {};
  return { l, addEventListener: (t, f) => { (l[t] = l[t] || []).push(f); }, removeEventListener: (t, f) => { l[t] = (l[t] || []).filter((x) => x !== f); }, fire: (t, e) => (l[t] || []).slice().forEach((f) => f(e)) };
}
test("trackPointer follows moves until the pointer is let go, then stops listening", () => {
  const t = fakeTarget(), log = [];
  trackPointer((e) => log.push(["move", e.x]), (e) => log.push(["end", e.x]), { target: t });
  t.fire("pointermove", { x: 1 }); t.fire("pointermove", { x: 2 }); t.fire("pointerup", { x: 3 });
  t.fire("pointermove", { x: 4 }); t.fire("pointerup", { x: 5 });
  assert.deepEqual(log, [["move", 1], ["move", 2], ["end", 3]]);
  assert.equal(["pointermove", "pointerup", "pointercancel"].every((k) => (t.l[k] || []).length === 0), true);
});
test("trackPointer: a cancel ends it too, another pointer is ignored, stop() ends it silently", () => {
  const t = fakeTarget(), log = [];
  trackPointer((e) => log.push("m" + e.pointerId), () => log.push("end"), { target: t, pointerId: 7 });
  t.fire("pointermove", { pointerId: 8 }); t.fire("pointerup", { pointerId: 8 }); t.fire("pointermove", { pointerId: 7 }); t.fire("pointercancel", { pointerId: 7 });
  assert.deepEqual(log, ["m7", "end"]);
  const t2 = fakeTarget(); let ended = false; const stop = trackPointer(() => {}, () => { ended = true; }, { target: t2 });
  stop(); t2.fire("pointerup", {}); assert.equal(ended, false);
});
import { clampLeft, clampTop } from "../../src/js/ui/popup-position.js";
test("a pop-up is kept 8px inside the window", () => {
  globalThis.innerWidth = 1000; globalThis.innerHeight = 600;
  assert.equal(clampLeft(-50, 200), 8); assert.equal(clampLeft(900, 200), 792); assert.equal(clampLeft(300, 200), 300);
  assert.equal(clampTop(-5, 100), 8); assert.equal(clampTop(590, 100), 492);
});
