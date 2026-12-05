/**
 * Browser test harness: a static server for the site, the real server running in memory as the sync server,
 * and helpers to open the clock. Nothing leaves the machine: requests to script.google.com are intercepted.
 *
 * Needs the `playwright` package and Chrome. CHROME_PATH picks a browser, APP_ROOT another copy of the site.
 */
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeServer, KEY as SERVER_KEY } from "../server-fake.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

const REPO = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const SITE = resolve(process.env.APP_ROOT || REPO);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
export const REPO_ROOT = () => REPO;
export const KEY = SERVER_KEY;
export const NOW = "2026-11-30T10:00:00";
export const STORAGE_KEY = "analogClock.config.v1";

/** `pagesLike` answers the way GitHub Pages does: cacheable for 10 minutes, with an ETag. */
function serveSite(SITE, pagesLike) {
  const server = createServer((req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^[/\\]+/, "");
    if (!path || path === ".") path = "index.html";
    const file = join(SITE, path);
    if (!file.startsWith(SITE + sep) || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
    res.setHeader("content-type", `${TYPES[extname(file)] || "application/octet-stream"}; charset=utf-8`);
    if (pagesLike) {
      const { mtimeMs, size } = statSync(file), tag = `"${Math.round(mtimeMs).toString(16)}-${size.toString(16)}"`;
      res.setHeader("cache-control", "max-age=600");
      res.setHeader("etag", tag);
      if (req.headers["if-none-match"] === tag) { res.statusCode = 304; return res.end(); }
    }
    createReadStream(file).pipe(res);
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

/** The sync server from server, running in memory (see ../server-fake.mjs). */
export const fakeCloud = () => fakeServer({ key: KEY });

export const event = (id, name, time, durationMinutes = 60, extra = {}) =>
  ({ id, name, time, date: "2026-11-30", repeat: "daily", durationMinutes, cat: "c-work", reminder: false, windowMin: 60, chime: true, ...extra });

export async function startHarness({ root = SITE, pagesLike = false } = {}) {
  const server = await serveSite(resolve(root), pagesLike);
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
  const contexts = [];
  const base = `http://127.0.0.1:${server.address().port}/`;

  /** A "device": its own storage. Pass `cloud` to connect it to the fake sync server. */
  // `intercept: false` leaves the browser cache on (routing requests turns it off); such a device must not use a key
  async function device({ seed, cloud, viewport = { width: 1440, height: 900 }, touch = false, intercept = true, query, clock = true } = {}) {
    const context = await browser.newContext({ viewport, reducedMotion: "reduce", hasTouch: touch });
    contexts.push(context);
    if (intercept) await context.route(/^https:\/\/script\.google\.com\//, (route) => {
      if (!cloud || cloud.offline) return route.abort();
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: cloud.handle(route.request().postData(), route.request().url()) });
    });
    if (seed) {
      await context.addInitScript(([k, v]) => {
        if (!localStorage.getItem("test.seeded")) { localStorage.setItem(k, v); localStorage.setItem("test.seeded", "1"); }
      }, [STORAGE_KEY, JSON.stringify({ version: 2, ...seed })]);
    }
    const errors = [];
    async function open(query = "autorefresh=0") {
      const page = await context.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => {
        const from = m.location().url;
        if (m.type() === "error" && !from.endsWith("/favicon.ico") && !(cloud?.offline && /Failed to load resource/.test(m.text()))) errors.push(`${m.text()} ${from}`);
      });
      if (clock) await page.clock.install({ time: new Date(NOW) });   // note: it also empties the performance timeline
      await page.goto(`${base}?${query}${cloud ? `#api=${encodeURIComponent(`https://script.google.com/macros/s/test/exec?key=${KEY}`)}` : ""}`);
      await page.waitForFunction(() => document.querySelectorAll("#ticks > *").length > 0 && document.querySelector("#rdTime"));
      await page.waitForTimeout(300);
      return page;
    }
    return { context, errors, open, page: await open(query) };
  }
  const close = async () => { await Promise.all(contexts.map((c) => c.close())); await browser.close(); server.close(); };
  return { device, close, base };
}

export const saved = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), STORAGE_KEY);

/** Polls until `read()` satisfies `ok`, so tests do not depend on fixed delays. */
export async function until(read, ok = Boolean, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (ok(value)) return value;
    if (Date.now() > end) throw new Error(`timed out, last value: ${JSON.stringify(value)}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
