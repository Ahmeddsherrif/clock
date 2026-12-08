import { uid } from "../core/constants.js";
import { cloudSend } from "./cloud.js";

export let live;
export const post = (msg) => {
  const m = Object.assign({ from: live.id }, msg);
  try { if (live.bc) live.bc.postMessage(m); } catch {}
  cloudSend(m);  // the other devices, through Firebase (cloud.js)
};

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  saving, and live sync between the tabs / windows of this browser
   *
   *  Every change is written at once (localStorage) and announced to the other tabs (BroadcastChannel;
   *  the `storage` event is the fallback). A tab that receives news does a 3-way merge against the last copy
   *  everyone agreed on, so two tabs edited at the same moment both keep their edits, and it waits while
   *  you are mid-gesture (dragging, typing, holding a slider) instead of pulling the rug out from under you.
   * ------------------------------------------------------------------ */
  live = { id: uid() + uid(), bc: null };
  try { live.bc = new BroadcastChannel("analogClock.live.v1"); } catch {}
}
