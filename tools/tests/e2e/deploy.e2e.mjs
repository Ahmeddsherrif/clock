/** What happens when a new version is published while copies of the page are open. */
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { REPO_ROOT, startHarness, until } from "./harness.mjs";

let h, site;
before(async () => {
  site = mkdtempSync(join(tmpdir(), "clock-site-"));
  cpSync(join(REPO_ROOT(), "index.html"), join(site, "index.html"));
  cpSync(join(REPO_ROOT(), "src"), join(site, "src"), { recursive: true });
  h = await startHarness({ root: site, pagesLike: true });
});
after(async () => { await h.close(); rmSync(site, { recursive: true, force: true }); });

const edit = (path, change) => {
  const file = join(site, path);
  writeFileSync(file, change(readFileSync(file, "utf8")));
};

for (const [what, path, change, seen] of [
  ["a script module", "src/js/components/toast.js", (s) => `${s}\nwindow.__newScript = 1;\n`, () => window.__newScript === 1],
  ["a stylesheet", "src/styles/base/theme.css", (s) => `${s}\nbody { --new-sheet: 1; }\n`, () => getComputedStyle(document.body).getPropertyValue("--new-sheet").trim() === "1"],
]) {
  test(`an open page reloads, with the new file, after ${what} changes`, async () => {
    const { page, errors } = await h.device({ intercept: false, clock: false, query: "autorefresh=1" });
    const state = () => page.evaluate(() => window.__clockUpdateState?.());
    await until(state, (s) => s?.live);
    assert.ok((await state()).files > 50, "all modules and stylesheets are watched");
    await page.waitForTimeout(21000);            // past the first check, and 20 s without input
    assert.equal((await state()).pending, null, "nothing new yet");
    edit(path, change);
    await page.evaluate(async () => { for (let i = 0; i < 6; i++) await window.__clockUpdateCheck(); });
    await until(async () => {
      return page.evaluate(seen).catch(() => false);   // the page may be mid-reload
    }, Boolean, 20000);
    assert.deepEqual(errors, []);
  });
}

test("old and new files mixed in the cache: the page repairs itself", async () => {
  const d = await h.device({ intercept: false, clock: false });
  // a new version where an old, still cached, module lacks a name that a new one imports
  edit("src/js/domain/time.js", (s) => `${s}\nexport const addedLater = 1;\n`);
  edit("src/js/main.js", (s) => `import { addedLater } from "./domain/time.js";\nwindow.__addedLater = addedLater;\n${s}`);
  const page = await d.context.newPage();
  await page.goto(`${h.base}src/js/main.js`);
  await page.evaluate(() => fetch(location.href, { cache: "reload" }));   // main.js is new in the cache, time.js is not
  await page.goto(`${h.base}?autorefresh=0`);
  await until(() => page.evaluate(() => window.__addedLater === 1 && window.__clockStarted).catch(() => false), Boolean, 20000);
});
