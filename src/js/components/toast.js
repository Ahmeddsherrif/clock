import { hint, tick } from "../scheduler/minute-events.js";

let toastT = 0;
export function toast(msg) {
  hint.textContent = msg; hint.hidden = false; hint.dataset.toast = "1";
  clearTimeout(toastT);
  toastT = setTimeout(() => { delete hint.dataset.toast; hint.textContent = ""; tick(); }, 2500);
}
