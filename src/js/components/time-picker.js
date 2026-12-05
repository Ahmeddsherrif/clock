import { fmtHM, toMin } from "../domain/time.js";
import { $, $$ } from "../core/constants.js";

/* A 12-hour time picker that replaces <input type="time"> (which follows the OS and often shows 24 h).
   It behaves like an input: .value is "HH:MM" and it fires bubbling input/change events. */
export function initT12(host) {
  if (host._t12) return host;
  host._t12 = true;
  host.classList.add("t12");
  host.setAttribute("role", "group");
  host.innerHTML = '<select class="t12h" aria-label="Hour"></select><i>:</i><select class="t12m" aria-label="Minute"></select><select class="t12p" aria-label="AM or PM"><option value="AM">AM</option><option value="PM">PM</option></select>';
  const hs = $(".t12h", host), ms = $(".t12m", host), ps = $(".t12p", host);
  for (let h = 1; h <= 12; h++) hs.add(new Option(String(h), String(h)));
  for (let m = 0; m < 60; m++) ms.add(new Option(String(m).padStart(2, "0"), String(m)));
  Object.defineProperty(host, "value", {
    get() { return fmtHM(((Number(hs.value) % 12) + (ps.value === "PM" ? 12 : 0)) * 60 + Number(ms.value)); },
    set(v) {
      if (typeof v !== "string" || !/^\d{1,2}:\d{2}$/.test(v)) return;
      const m = toMin(v) % 1440, h = Math.floor(m / 60);
      hs.value = String(h % 12 || 12); ms.value = String(m % 60); ps.value = h < 12 ? "AM" : "PM";
    },
  });
  host.value = "12:00";
  const relay = (e) => {
    e.stopPropagation();
    if (e.type !== "change") return;
    host.dispatchEvent(new Event("input", { bubbles: true }));
    host.dispatchEvent(new Event("change", { bubbles: true }));
  };
  [hs, ms, ps].forEach((el) => { el.addEventListener("input", relay); el.addEventListener("change", relay); });
  return host;
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  $$(".t12").forEach(initT12);
}
