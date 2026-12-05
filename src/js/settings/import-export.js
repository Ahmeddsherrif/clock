import { $ } from "../core/constants.js";
import { str } from "../state/schema.js";
import { sanitize } from "../state/sanitize.js";
import { post } from "../sync/tab-channel.js";
import { save } from "../sync/persistence.js";
import { todayStr } from "../domain/time.js";
import { doneState, state, setState } from "../store/data.js";
import { clearRunning } from "../store/timers.js";
import { importDone } from "../store/done.js";
import { buildFace } from "../dial/build-face.js";
import { buildAgenda } from "../sidebar/agenda-list.js";
import { fileBuffer, setFileBuffer } from "../audio/chime-player.js";
import { idbOp, decode } from "../audio/sound-file-store.js";
import { sizeInput, setClockSize } from "./clock-size.js";
import { refreshUI } from "./refresh-ui.js";
import { renderLabelList } from "../windows/events-list.js";
import { toast } from "../components/toast.js";

// export / import / reset
/* One JSON file holds everything: all settings, colours, categories, gauges, timers, the stopwatch, every event, day
   template, week plan and planned day (they are all inside the settings object, which sits at the top level so older
   files still import), plus what lives outside it: the clock size, today's checked-off events and your own chime
   sound file (embedded). Only what cannot travel is left out: timers that are running right now. */
const bytesToB64 = (buf) => {
  const a = new Uint8Array(buf); let out = "";
  for (let i = 0; i < a.length; i += 0x8000) out += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
  return btoa(out);
};
const b64ToBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  $("#exportBtn").addEventListener("click", async () => {
    const backup = { app: "Analog Clock", format: 2, exportedAt: new Date().toISOString(), clockSize: Number(sizeInput.value) || 0, done: doneState, soundFile: null };
    try {
      const blob = await idbOp("readonly", (st) => st.get("chime"));
      if (blob) backup.soundFile = { name: state.chime.fileName || "chime", type: blob.type || "audio/mpeg", data: bytesToB64(await blob.arrayBuffer()) };
    } catch {}
    const json = JSON.stringify(Object.assign({}, state, { backup }), null, 2);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = "analog-clock-settings.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#importBtn").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      const next = sanitize(raw), bk = raw && typeof raw.backup === "object" && raw.backup ? raw.backup : null;
      if (bk && bk.soundFile && typeof bk.soundFile.data === "string") {
        try {   // the embedded chime sound comes back too
          const blob = new Blob([b64ToBytes(bk.soundFile.data)], { type: str(bk.soundFile.type, "audio/mpeg", 60) });
          const buf = await decode(blob);
          await idbOp("readwrite", (st) => st.put(blob, "chime"));
          setFileBuffer(buf); post({ k: "sound" });
          next.chime.fileName = str(bk.soundFile.name, "chime", 120);
        } catch {}
      }
      setState(next);
      if (state.chime.sound === "file" && !fileBuffer) { state.chime.sound = "bell"; state.chime.fileName = ""; }
      if (bk && typeof bk.clockSize === "number") setClockSize(bk.clockSize, true);
      if (bk && bk.done && bk.done.date === todayStr() && bk.done.ids && typeof bk.done.ids === "object") {
        importDone({ date: bk.done.date, ids: Object.fromEntries(Object.entries(bk.done.ids).filter(([, v]) => v === 1 || v === 2)) });
      }
      clearRunning();
      save(); refreshUI(); buildFace(); renderLabelList(); buildAgenda();
      toast("Everything imported");
    } catch { toast("That isn't a valid settings file"); }
  });
  $("#resetBtn").addEventListener("click", async () => {
    if (!confirm("Reset all settings, events, timers and the sound file?")) return;
    setState(sanitize(null)); setFileBuffer(null); clearRunning();
    try { await idbOp("readwrite", (s) => s.delete("chime")); } catch {}
    post({ k: "sound" });
    setClockSize(0, true);
    save(); refreshUI();
  });
}
