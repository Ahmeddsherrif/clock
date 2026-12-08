import { $, DKEY } from "../core/constants.js";
import { cloud, cloudCycle } from "./cloud.js";
import { publish } from "./persistence.js";
import { toast } from "../components/toast.js";
import { doneState } from "../store/data.js";

let syncStatusEl;
export let syncNowBtn;
export let syncLastTimeEl;
export function setSyncStatus(message) { if (syncStatusEl) syncStatusEl.textContent = message; }

/* "Sign in with Google": Google refuses sign-in inside embedded browsers such as Lively's, so this opens the Apps Script
   web app in the system's default browser instead. (A link with target="_blank" is what Lively hands to the default browser.)
   Paste the web app address (Deploy > Manage deployments > Web app URL) into the box once, or put it in WEB_APP_URL. */
const WEB_APP_URL = "";
const WEB_APP_URL_KEY = "analogClock.webAppUrl";
let signInBox, signInBtn, webAppUrlEl;
const storedWebAppUrl = () => { try { return localStorage.getItem(WEB_APP_URL_KEY) || ""; } catch { return ""; } };
const webAppUrl = () => (WEB_APP_URL || (webAppUrlEl && webAppUrlEl.value) || storedWebAppUrl()).trim();
function openInDefaultBrowser(url) {
  const a = document.createElement("a");
  a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
  a.style.display = "none";
  document.body.appendChild(a); a.click(); a.remove();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  syncStatusEl = $("#syncStatus");
  syncNowBtn = $("#syncNowBtn");
  syncLastTimeEl = $("#syncLastTime");
  signInBox = $("#signInBox");
  signInBtn = $("#signInBtn");
  webAppUrlEl = $("#webAppUrl");
  if (signInBox) {
    signInBox.hidden = cloud.on;   // already inside the signed-in Apps Script page: nothing to sign in to
    if (webAppUrlEl) {
      webAppUrlEl.value = storedWebAppUrl();
      webAppUrlEl.hidden = !!WEB_APP_URL;
      webAppUrlEl.addEventListener("change", () => { try { localStorage.setItem(WEB_APP_URL_KEY, webAppUrlEl.value.trim()); } catch {} });
    }
    signInBtn.addEventListener("click", () => {
      const raw = webAppUrl();
      let u = null;
      try { u = new URL(raw); } catch {}
      if (!u || u.protocol !== "https:") {
        if (webAppUrlEl && !webAppUrlEl.hidden) webAppUrlEl.focus();
        return toast("Paste your Apps Script web app address (https://script.google.com/…/exec) first");
      }
      try { localStorage.setItem(WEB_APP_URL_KEY, u.href); } catch {}
      openInDefaultBrowser(u.href);
    });
  }
  syncNowBtn.classList.toggle("off", !cloud.on);
  syncNowBtn.title = cloud.on ? "Sync now" : "Sync works in the Apps Script version";

  // the round-arrows button: pull everything from the cloud, merge, and send whatever the cloud lacks
  syncNowBtn.addEventListener("click", async () => {
    if (!cloud.on) { if (signInBtn) signInBtn.click(); else toast("Sync works in the Apps Script version"); return; }
    if (!cloud.ready) return toast("Still connecting…");
    cloud.manual = true;
    syncNowBtn.classList.add("busy");
    while (cloud.busy) await new Promise((r) => setTimeout(r, 120));
    cloud.revs = { config: 0, running: 0, done: 0, notes: 0 };   // ask for everything, whatever the revisions say
    cloud.manual = true;
    await cloudCycle();
    toast(cloud.fails ? "Sync failed: " + syncStatusEl.textContent : "Synced " + new Date().toLocaleTimeString());
  });
}
