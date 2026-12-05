import { $, DKEY } from "../core/constants.js";
import { cloud, cloudCycle } from "./cloud.js";
import { publish } from "./persistence.js";
import { toast } from "../components/toast.js";
import { doneState } from "../store/data.js";

let syncStatusEl;
export let syncNowBtn;
export let syncLastTimeEl;
export function setSyncStatus(message) { if (syncStatusEl) syncStatusEl.textContent = message; }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  syncStatusEl = $("#syncStatus");
  syncNowBtn = $("#syncNowBtn");
  syncLastTimeEl = $("#syncLastTime");
  syncNowBtn.classList.toggle("off", !cloud.on);
  syncNowBtn.title = cloud.on ? "Sync now" : "Sync needs the API line (see README)";

  // the round-arrows button: one REST call (POST sync) that pulls everything from the cloud, merges, and sends whatever the cloud lacks
  syncNowBtn.addEventListener("click", async () => {
    if (!cloud.on) return toast("Sync needs the API line (see README)");
    if (!cloud.ready) return toast("Still connecting…");
    cloud.manual = true;
    syncNowBtn.classList.add("busy");
    while (cloud.busy) await new Promise((r) => setTimeout(r, 120));
    cloud.revs = { config: 0, running: 0, done: 0 };   // ask for everything, whatever the revisions say
    cloud.manual = true;
    await cloudCycle();
    toast(cloud.fails ? "Sync failed: " + syncStatusEl.textContent : "Synced " + new Date().toLocaleTimeString());
  });
}
