import { $ } from "../core/constants.js";
import { cloud, cloudSyncNow } from "./cloud.js";
import { toast } from "../components/toast.js";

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
  syncNowBtn.title = cloud.on ? "Sync now" : "Sync is off: open the page with ?db=…&key=… in the address";

  // the round-arrows button: pull everything from the cloud, merge, and send whatever the cloud lacks
  syncNowBtn.addEventListener("click", async () => {
    if (!cloud.on) return toast("Sync is off: open the page with ?db=…&key=… in the address");
    if (!cloud.ready) return toast("Still connecting…");
    await cloudSyncNow();
    toast(cloud.fails ? "Sync failed: " + syncStatusEl.textContent : "Synced " + new Date().toLocaleTimeString());
  });
}
