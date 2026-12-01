/** The 3-way merge decides what survives when two devices edit at once. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { merge3 as merge } from "../../src/js/domain/merge.js";

const ev = (id, name) => ({ id, name });

test("edits to different events are both kept", () => {
  const base = [ev("a", "A"), ev("b", "B")];
  assert.deepEqual(merge(base, [ev("a", "A2"), ev("b", "B")], [ev("a", "A"), ev("b", "B2")]),
    [ev("a", "A2"), ev("b", "B2")]);
});

test("additions on both sides are both kept", () => {
  const ids = merge([], [ev("a", "A")], [ev("b", "B")]).map((e) => e.id).sort();
  assert.deepEqual(ids, ["a", "b"]);
});

test("a delete wins over an untouched copy", () => {
  const base = [ev("a", "A"), ev("b", "B")];
  assert.deepEqual(merge(base, [ev("a", "A")], base), [ev("a", "A")]);
});

test("an edit wins over a delete", () => {
  assert.deepEqual(merge([ev("a", "A")], [ev("a", "A2")], []), [ev("a", "A2")]);
});

test("a real clash keeps this device's value", () => {
  assert.deepEqual(merge({ v: 1 }, { v: 2 }, { v: 3 }), { v: 2 });
});
