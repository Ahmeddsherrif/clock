import { updateEvent } from "../store/events.js";
import { MAX_NAME, GEAR_ICON, $ } from "../core/constants.js";
import { save } from "../sync/persistence.js";
import { clockEl, labelNodes } from "../dial/face.js";
import { buildFace } from "../dial/build-face.js";
import { pillBounds, setRefitRename, layoutLabels } from "../dial/leader-lines.js";
import { pushUndo } from "../components/undo-bar.js";
import { renderLabelList } from "../windows/events-list.js";
import { openEventSettings } from "./event-settings.js";
import { state } from "../store/data.js";

/* Rename an event name in place; clock pills use a double-click. */
export function inlineRename(host, id) {
  const l0 = state.labels.find((x) => x.id === id);
  if (!l0 || (host.nextElementSibling && host.nextElementSibling.classList.contains("ren"))) return;
  const inp = document.createElement("input");
  inp.type = "text"; inp.className = "ren"; inp.maxLength = MAX_NAME; inp.value = l0.name;
  inp.size = Math.min(30, Math.max(4, l0.name.length));
  inp.setAttribute("aria-label", "Rename event");
  const pill = host.closest(".mark");
  let was = pill && pill.getBoundingClientRect(), settingsBtn = null;
  host.style.display = "none";
  host.after(inp);
  // give a long name room to edit, growing away from the dial and staying on screen
  const fit = () => {
    if (!pill.isConnected) return;
    inp.style.width = `${Math.max(110, Math.min(240, innerWidth - 200))}px`;
    pill.style.maxWidth = "none";
    pill.style.visibility = "";
    const rc = clockEl.getBoundingClientRect(), vb = pillBounds(), w = pill.offsetWidth, h = pill.offsetHeight;
    const wanted = was.left + was.width / 2 < rc.left + rc.width / 2 ? was.right - w : was.left;
    const x = Math.max(8, Math.min(vb.right - w, wanted));
    const y = Math.max(8, Math.min(innerHeight - 8 - h, was.top));
    pill.style.left = `${((x - rc.left) / rc.width) * 100}%`;
    pill.style.top = `${((y - rc.top) / rc.width) * 100}%`;
  };
  if (pill) {
    settingsBtn = document.createElement("button");
    settingsBtn.type = "button"; settingsBtn.className = "renGear"; settingsBtn.innerHTML = GEAR_ICON;
    settingsBtn.title = "Event settings";
    settingsBtn.setAttribute("aria-label", `Edit settings for ${l0.name || "event"}`);
    pill.appendChild(settingsBtn);
    fit();
    // after the screen changes (rotation, on-screen keyboard) start again from the pill's new place
    setRefitRename(() => { was = pill.getBoundingClientRect(); fit(); });
  }
  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    const v = inp.value.trim().slice(0, MAX_NAME);
    if (pill) setRefitRename(null);
    inp.remove(); if (settingsBtn) settingsBtn.remove(); host.style.display = "";
    if (pill) layoutLabels();
    const cur = state.labels.find((x) => x.id === id);
    if (!commit || !cur || !v || v === cur.name) return;
    const old = cur.name;
    updateEvent(id, { name: v });
    pushUndo(`Renamed to ${v}`, () => updateEvent(id, { name: old }));
  };
  inp.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); finish(false); }
  });
  inp.addEventListener("input", () => { inp.size = Math.max(4, inp.value.length); });
  // moving between the name and its gear keeps the editor open; leaving both saves the name
  inp.addEventListener("blur", (e) => { if (!settingsBtn || e.relatedTarget !== settingsBtn) finish(true); });
  if (settingsBtn) {
    const keepFocus = (e) => e.preventDefault();          // pressing the gear must not close the editor first
    settingsBtn.addEventListener("pointerdown", keepFocus);
    settingsBtn.addEventListener("mousedown", keepFocus);
    settingsBtn.addEventListener("blur", (e) => { if (e.relatedTarget !== inp) finish(true); });
    settingsBtn.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); finish(false); }
    });
    settingsBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      finish(true);                                       // keep what was typed
      const node = labelNodes.find((n) => n.l.id === id);
      openEventSettings(id, node && node.pill);
    });
  }
  setTimeout(() => { inp.focus(); inp.select(); }, 0);
}
export function startPillRename(n) { inlineRename($("span", n.pill), n.l.id); }
