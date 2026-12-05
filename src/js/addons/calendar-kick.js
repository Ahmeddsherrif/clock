/* OPTIONAL add-on, paired with server/Calendar.gs. Delete this file and its <script> line in index.html and the clock is unchanged.
   After the clock has saved a change (the "clock:saved" event of sync.js) and nothing more arrives for 3 s, ask the server to copy
   it to Google Calendar now instead of waiting for its 1-minute timer. It is a separate request AFTER the sync, so syncing is never
   slowed by it. If the server has no calendar add-on (404) this stops asking. */
import { request } from "../sync/sync.js";

let timer = 0, off = false;
addEventListener("clock:saved", (e) => {
  if (off || !(e.detail.kinds || []).includes("config")) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try { await request("POST", "calendar/kick"); }
    catch (err) { if (err && err.status === 404) off = true; }   // no add-on on the server; other errors: the 1-minute timer still covers it
  }, 3000);
});
