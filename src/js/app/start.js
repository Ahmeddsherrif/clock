import { $$, KEY } from "../core/constants.js";
import { soundOpts } from "../state/schema.js";
import { sanitize } from "../state/sanitize.js";
import { loadProblem } from "../state/load-and-backups.js";
import { cloud, cloudStart } from "../sync/cloud.js";
import { liveBase, liveSeen } from "../sync/agreed-copies.js";
import { commitConfig } from "../sync/persistence.js";
import { doneState, state, setState } from "../store/data.js";
import { pruneRunning } from "../store/timers.js";
import { setSyncStatus } from "../sync/sync-controls.js";
import { frame } from "../render/clock-loop.js";
import { idbOp, loadStoredFile } from "../audio/sound-file-store.js";
import { refreshUI } from "../settings/refresh-ui.js";

// if localStorage was cleared, restore settings from the IndexedDB copy
let hasLS = false;

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  start
   * ------------------------------------------------------------------ */
  $$(".sndsel").forEach((x) => { x.innerHTML = soundOpts(false); });
  try { hasLS = localStorage.getItem(KEY) !== null; } catch {}
  const localRestore = !hasLS
    ? idbOp("readonly", (st) => st.get("config")).then((j) => {
      if (j) { setState(sanitize(JSON.parse(j))); refreshUI(); commitConfig(); return true; }
      return false;
    }).catch(() => false)
    : Promise.resolve(true);
  liveBase.config = liveSeen.config = JSON.stringify(state);
  liveBase.done = liveSeen.done = JSON.stringify(doneState);
  pruneRunning();   // drop countdowns that finished while the page was closed, or whose timer is gone
  refreshUI();
  loadStoredFile().then(refreshUI);
  localRestore.then((restored) => {
    if (!cloud.on) {
      setSyncStatus("Local mode. To sync, fill in REMOTE_URL and REMOTE_KEY near the top of this file's script, or open the page with ?url=…&key=… added to the address.");
      return;
    }
    setSyncStatus("Connecting to the cloud…");
    cloudStart((hasLS && !loadProblem) || restored);
  });
  requestAnimationFrame(frame);
}
