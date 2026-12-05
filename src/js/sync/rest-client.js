import { remoteCfg } from "../config/environment.js";

/* ------------------------------------------------------------------ *
 *  REST client for the Apps Script web app (server)
 *
 *  An Apps Script web app only has GET and POST, so every call is a POST to <web app URL>?path=<route>:
 *    - the HTTP verb you mean goes in the body as "_method" (GET, PUT, POST, DELETE)
 *    - the access key goes in the body, never in the address
 *    - text/plain keeps it a "simple" request, so the browser sends no preflight
 *    - the answer is always {ok, status, data} or {ok: false, status, error, data?}
 *  Routes are listed in server/api/Routes.gs.
 * ------------------------------------------------------------------ */
const TIMEOUT_MS = 30000;

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

/** One REST call. Resolves with the answer's `data`; rejects with an ApiError (status 0 when there was no answer). */
export async function request(method, path, body = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${remoteCfg.url}?path=${encodeURIComponent(path).replaceAll("%2F", "/")}`, {
      method: "POST", redirect: "follow", signal: ctl.signal,
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...body, key: remoteCfg.key, _method: method }),
    });
    const text = await r.text();
    let out; try { out = JSON.parse(text); } catch { out = null; }
    if (!out || typeof out.ok !== "boolean") throw new ApiError("The web app did not answer with data. Check the address and that access is set to Anyone.", 0);
    if (!out.ok) throw new ApiError(out.error || "Request failed", out.status, out.data);
    return out.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(error && error.name === "AbortError" ? "The web app took too long to answer" : (error && error.message) || String(error), 0);
  } finally { clearTimeout(timer); }
}

export const api = {
  /** POST sync: save `pushes` ([{k, json, base}]) and get everything newer than `known` ({config, running, done} revisions). */
  sync: (pushes, known) => request("POST", "sync", { pushes, known }),
  /** GET documents/:kind -> {kind, rev, json} */
  document: (kind) => request("GET", `documents/${kind}`),
  /** PUT documents/:kind -> {kind, rev}; a refused save rejects with status 409 and the current copy in `data`. */
  saveDocument: (kind, json, base) => request("PUT", `documents/${kind}`, { json, base }),
  /** GET health */
  health: () => request("GET", "health"),
};
