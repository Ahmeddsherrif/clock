/** Loads the two kinds of data that live beside the settings: running timers and today's check marks. */
import { RKEY, DKEY } from "../core/constants.js";
import { todayStr } from "../domain/time.js";
import { setRunning, setDoneState } from "../store/data.js";

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  try { setRunning(JSON.parse(localStorage.getItem(RKEY)) || {}); } catch {}
  setDoneState({ date: todayStr(), ids: {} });
  try { const s = JSON.parse(localStorage.getItem(DKEY)); if (s && s.date === todayStr() && s.ids) setDoneState(s); } catch {}
}
