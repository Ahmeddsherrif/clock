import { $, $$ } from "../ui/setup.js";
import { setP } from "../core/utils.js";
import { sanitize } from "../state/sanitize.js";
import { readSnaps, takeSnapshot } from "../state/load-and-backups.js";
import { post } from "../sync/tab-channel.js";
import { commitConfig, save } from "../sync/persistence.js";
import { clockNow } from "../schedule/day-view.js";
import { applyLiveFx, updatePastEventDim } from "../events/live-status.js";
import { buildFace } from "../dial/build-face.js";
import { chipHide } from "../interactions/add-from-dial.js";
import { testBtn, current, stopChime, playChime, setFileBuffer } from "../audio/chime-player.js";
import { decode, idbOp } from "../audio/sound-file-store.js";
import { panel } from "./panel-elements.js";
import { refreshUI, syncPicks } from "./refresh-ui.js";
import { toast } from "../components/toast.js";
import { state, setState } from "../store/data.js";
import { settingsChanged } from "../store/settings.js";

let snapList;
export function renderSnaps() {
  if (!snapList) return;
  const snaps = readSnaps().reverse();
  snapList.innerHTML = "";
  if (!snaps.length) { const p = document.createElement("p"); p.className = "note"; p.textContent = "No copies yet. One is made once you have events."; snapList.append(p); return; }
  snaps.forEach((sn) => {
    const row = document.createElement("div"); row.className = "row snapRow";
    const d = new Date(sn.t), when = d.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit", day: "numeric", month: "short" });
    const label = document.createElement("span"); label.innerHTML = "<b></b><small></small>";
    label.firstChild.textContent = when; label.lastChild.textContent = `${sn.n || 0} event${sn.n === 1 ? "" : "s"}`;
    const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = "Restore";
    b.addEventListener("click", () => {
      if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to restore"; setTimeout(() => { b.dataset.sure = ""; b.textContent = "Restore"; }, 4000); return; }
      takeSnapshot(JSON.stringify(state), true);   // the current state is kept too, so a restore can be undone
      try { setState(sanitize(JSON.parse(sn.json))); } catch { toast("That copy could not be read"); return; }
      refreshUI(); commitConfig(); renderSnaps(); toast("Restored");
    });
    row.append(label, b); snapList.append(row);
  });
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  // Restore: pick one of the automatic copies
  snapList = $("#snapList");
  renderSnaps();

  // happening-now glow: segmented switches and chips (saved and synced like every other display setting)
  const PRESETS = {
    minimal: { showPlaces: false, placeChip: false, placeNames: false, placeGlow: false, livePillars: false, liveArc: false, liveList: false, pillsOnHover: true },
    standard: { showPlaces: true, placeChip: true, placeNames: true, placeGlow: true, livePillars: true, liveArc: true, liveList: true, pillsOnHover: false, hidePast: false },
    detailed: { showPlaces: true, placeChip: true, placeNames: true, placeGlow: true, placeHatch: true, placeStrength: "vivid", livePillars: true, liveArc: true, liveList: true, pillsOnHover: false, showPast: true },
    focus: { hidePast: true, showPlaces: false, placeChip: false, placeGlow: false, pillsOnHover: true },
  };
  panel.addEventListener("click", (e) => {
    const pre = e.target.closest("[data-preset]");
    if (pre && PRESETS[pre.dataset.preset]) { Object.assign(state.display, PRESETS[pre.dataset.preset]); buildFace(); settingsChanged(); toast(`${pre.textContent} preset applied`); return; }
    const more = e.target.closest("#liveMoreBtn");
    if (more) { const open = more.getAttribute("aria-expanded") !== "true"; more.setAttribute("aria-expanded", String(open)); $("#liveMoreBody").hidden = !open; return; }
    const pick = e.target.closest("[data-pick] button");
    if (pick) { setP(state, pick.parentElement.dataset.pick, pick.dataset.v); syncPicks(); chipHide(); buildFace(); save(); return; }
    const seg = e.target.closest("[data-live] button"), chip = e.target.closest("[data-live-toggle]");
    if (!seg && !chip) return;
    if (seg) { const key = seg.parentElement.dataset.live, raw = seg.dataset.v; state.display[key] = key === "liveSpeed" ? Number(raw) : raw; }
    else { const key = chip.dataset.liveToggle; state.display[key] = !state.display[key]; }
    applyLiveFx(); updatePastEventDim(clockNow()); save();
  });

  $("#intervalSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    state.chime.interval = +b.dataset.interval;
    $$("#intervalSeg button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    save();
  });

  testBtn.addEventListener("click", () => (current ? stopChime() : playChime()));

  // sound file
  $("#browseBtn").addEventListener("click", () => $("#soundFile").click());
  $("#soundFile").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) return toast("File too large (max 10 MB)");
    try {
      const buf = await decode(f);
      setFileBuffer(buf);
      await idbOp("readwrite", (s) => s.put(f, "chime"));
      post({ k: "sound" });
      state.chime.fileName = f.name.slice(0, 120);
      state.chime.sound = "file";
      if (buf.duration < state.chime.durationSec) toast(`Clip is ${buf.duration.toFixed(1)} s, it plays once`);
      settingsChanged();
      playChime({ silentFlash: true });
    } catch {
      toast("Couldn't read that audio file");
    }
  });
}
