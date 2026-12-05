/** Guards the architecture: imports resolve, layers point the right way, and the page references real files. */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const JS = join(ROOT, "src/js");
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const modules = walk(JS).filter((f) => f.endsWith(".js") && !relative(JS, f).startsWith("boot"));
const read = (f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const importsOf = (f) => [...read(f).matchAll(/^import\s*\{([^}]*)\}\s*from\s*"([^"]+)";/gm)].map((m) => ({
  names: m[1].split(",").map((n) => n.trim().split(/\s+as\s+/)[0]).filter(Boolean),
  target: resolve(dirname(f), m[2]),
}));
/** Names a module exports: functions, and every declarator of `export const a = 1, b = 2;` or `export let a, b;`. */
function exportsOf(file) {
  const names = new Set();
  for (const [, kind, rest] of read(file).matchAll(/^export (function|async function|const|let|var) (.*)$/gm)) {
    if (kind.endsWith("function")) { names.add(rest.match(/^[\w$]+/)[0]); continue; }
    // drop strings, comments and anything in brackets, so only top-level commas are left
    let bare = rest.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, "0").replace(/\/\/.*$/, "");
    for (let before = ""; before !== bare;) { before = bare; bare = bare.replace(/\([^()]*\)|\[[^\[\]]*\]|\{[^{}]*\}/g, "0"); }
    bare = bare.replace(/[([{].*$/, "");
    for (const part of bare.split(",")) { const m = part.trim().match(/^[A-Za-z_$][\w$]*(?=\s*(=|;|$))/); if (m) names.add(m[0]); }
  }
  return names;
}
const name = (f) => relative(JS, f).replaceAll("\\", "/");

test("every import names something its target exports", () => {
  const broken = [];
  for (const file of modules) for (const { names, target } of importsOf(file)) {
    if (!existsSync(target)) { broken.push(`${name(file)}: missing ${name(target)}`); continue; }
    const available = exportsOf(target);
    for (const n of names) if (!available.has(n)) broken.push(`${name(file)}: ${name(target)} does not export ${n}`);
  }
  assert.deepEqual(broken, []);
});

test("every module is reachable from main.js", () => {
  const seen = new Set(), queue = [join(JS, "main.js")];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    queue.push(...importsOf(file).map((i) => i.target));
  }
  assert.deepEqual(modules.filter((f) => !seen.has(f)).map(name), []);
});

test("domain/ depends on nothing but domain/ and never touches the page", () => {
  for (const file of modules.filter((f) => name(f).startsWith("domain/"))) {
    for (const { target } of importsOf(file)) assert.match(name(target), /^domain\//, name(file));
    assert.doesNotMatch(read(file), /\b(document|window|localStorage)\b/, name(file));
  }
});

test("store/ depends only on store/ and domain/ and never touches the page", () => {
  for (const file of modules.filter((f) => name(f).startsWith("store/"))) {
    for (const { target } of importsOf(file)) assert.match(name(target), /^(store|domain)\//, name(file));
    assert.doesNotMatch(read(file), /\b(document|window|localStorage)\b/, name(file));
  }
});

test("ui/ stays independent of the application", () => {
  for (const file of modules.filter((f) => name(f).startsWith("ui/"))) {
    for (const { target } of importsOf(file)) assert.match(name(target), /^ui\//, name(file));
  }
});

test("running countdowns and check marks are only changed by the store", () => {
  const writes = /delete (running\[|doneState\.)|(running|doneState\.ids)\[[^\]]+\]\s*=(?!=)/;
  assert.deepEqual(modules.filter((f) => !name(f).startsWith("store/") && writes.test(read(f))).map(name), []);
});

test("the page only references files that exist, and loads every stylesheet", () => {
  const html = read(join(ROOT, "index.html"));
  const refs = [...html.matchAll(/(?:src|href)="(src\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 3);
  for (const ref of refs) assert.ok(existsSync(join(ROOT, ref)), ref);
  const sheets = walk(join(ROOT, "src/styles")).map((f) => relative(ROOT, f).replaceAll("\\", "/"));
  assert.deepEqual(sheets.filter((s) => !refs.includes(s)), []);
});

test("no address or key is stored in the code", () => {
  const env = read(join(JS, "config/environment.js"));
  assert.doesNotMatch(env, /script\.google\.com\/macros/);
  assert.doesNotMatch(env, /localStorage/);
});
