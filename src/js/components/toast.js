import { hint, tick } from "../scheduler/minute-events.js";

let toastT = 0;
/* A message in the bottom-right corner (where Undo sits): red when something could not be done, plain otherwise.
   toast(msg, "error") says it outright; otherwise the wording decides. */
const FAILED = /\b(max|full|taken|no free|could not|can't|cannot|couldn't|overlap|not added|no room|already there|limit|too many|not enough)\b/i;
const DONE = /\b(added|saved|deleted|removed|moved|copied|reset|cleared|restored|updated|created|applied|imported|exported|done|renamed|merged|duplicated)\b/i;
export function toast(msg, kind) {
  const bad = kind ? kind === "error" : FAILED.test(String(msg));
  const k = bad ? "error" : kind === "success" || kind === "info" ? kind : DONE.test(String(msg)) ? "success" : "info";   // red = could not, green = done, blue = just so you know
  hint.textContent = msg; hint.hidden = false; hint.dataset.toast = "1"; hint.dataset.kind = k;
  clearTimeout(toastT);
  toastT = setTimeout(() => { delete hint.dataset.toast; delete hint.dataset.kind; hint.textContent = ""; tick(); }, bad ? 4000 : 2500);
}
