# Analog Clock: GitHub Pages setup

The page (`index.html`) is hosted on GitHub Pages and works on every device, including Lively. It saves and syncs through a
Google Apps Script web app (data lives in your Google Drive). A secret **access key** is the only thing that unlocks your data.
The key is never stored in the page's code, in GitHub, or in the browser.

Files: `index.html` (the page), `Code.gs` (the sync server), `SETUP.md` (this file).

## 1. Deploy the sync server (Apps Script)

1. Go to <https://script.google.com> and click **New project**.
2. Paste `Code.gs` over the default file (it must contain the `doPost` function: the sync stops working without it). Change `ACCESS_KEY` to a long random string (letters and digits only, 16+ characters). Write it down.
3. Select the `authorize` function, click **Run**, and accept the permission prompt.
4. **Deploy > New deployment > Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Click **Deploy** and copy the Web app URL
   (`https://script.google.com/macros/s/XXXX/exec`).

Check: `WEB_APP_URL?key=YOUR_ACCESS_KEY` should say the sync server is running. The clock itself is hosted on GitHub Pages (step 2), so the Apps Script project holds only `Code.gs`.

## 2. Publish on GitHub Pages

1. Open `index.html` in a text editor and set the web app address near the top of the script (it is useless without the key, so it is fine for it to be public):
   ```js
   const REMOTE_URL = "https://script.google.com/macros/s/XXXX/exec";
   ```
   Leave `REMOTE_KEY` empty. Never put your key in this file.
2. On <https://github.com> click **New repository**. Name it (for example `clock`), choose **Public**, and create it.
3. Click **uploading an existing file**, drag in `index.html`, and **Commit changes**.
4. Go to **Settings > Pages**. Under **Build and deployment** choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and **Save**.
5. After a minute the page is live at `https://YOUR_USERNAME.github.io/clock/`.

## 3. Open it on each device

The page never saves the key, so the key goes in the address. Bookmark this on each device and open it from the bookmark:

`https://YOUR_USERNAME.github.io/clock/?key=YOUR_ACCESS_KEY`

Settings > Save & restore should say **Live**. The first time on a device it may ask whether to load the cloud data or replace it with
this device's data: choose **OK** to load the cloud copy. (If you would rather have the browser remember the key, set `REMEMBER_KEY` to `true` in `index.html`.)

## 4. Lively wallpaper

**+ Add wallpaper**, paste the same address (`https://YOUR_USERNAME.github.io/clock/?key=YOUR_ACCESS_KEY`), confirm. Nothing needs to run on your PC.

## Google Calendar (one way: app -> calendar)

Everything you do in the app is copied to Google Calendar. Nothing is ever read back from the calendar, and `index.html` is not involved at all.

1. In the same Apps Script project add a second file **Calendar.gs** (paste it) and replace `Code.gs` with the new one (only `doGet` and `authorize` changed; `exchange` is untouched, so device sync behaves exactly as before).
2. Project Settings: check **Time zone** is the one your devices use (events are written in it).
3. Select `calendarSetup` and **Run**, accept the Calendar permission. It creates the 1-minute trigger and does the first sync.
4. **Deploy > Manage deployments > pencil > New version > Deploy** (the address stays the same, no new HTML deployment).

What you get: one calendar per category ("Clock · Work", coloured like the category; events without one go to "Clock · No category"). An alarm is a 5 minute entry. The notification (countdown arc) is the calendar's pop-up reminder, as many minutes before the start as the arc is long; alarms and events with the chime on also get a pop-up at the start. An event past midnight becomes two entries on the same day, as on the dial. Past days are never deleted from the calendar.

The two syncs are independent:
- **App sync** (the button in the page): unchanged.
- **Calendar sync**: automatic (about a minute after a change, then within a couple of seconds while you keep editing), or press it yourself by opening `WEB_APP_URL?key=YOUR_ACCESS_KEY&action=calsync` (bookmark it). Add `&full=1` to also repair anything changed by hand in the calendar. `&action=calstatus` shows the last sync and any error.

Not synced: timers, stopwatch, gauges, the "show on the clock" checkboxes. Stop the automatic sync with `calendarStop`.

## Auto refresh after you publish

Every open copy of the page (browsers, phones, the Lively wallpaper) reloads itself shortly after you commit a new `index.html`.
Each copy asks GitHub Pages about once a minute whether the page changed (a tiny "not modified" answer when it did not) and compares
the published page with the one it is running. Nothing to set up: no version number to bump, no GitHub Action, no change to `Code.gs`.

- Expect about 1 to 2 minutes from your commit: Pages needs about a minute to publish, then each copy notices within a minute.
- It waits for a quiet moment: no typing in the last 20 seconds, no event editor or settings panel open, no changes still being sent
  to the cloud. A short "New version found. Refreshing…" note shows just before the reload. Your data is not affected (it is saved and synced).
- It reloads at most once per version, so a page that cannot match never gets stuck in a reload loop.
- It does nothing inside Apps Script, and adding `&autorefresh=0` to the address turns it off for that copy.

## Updating

- **Page changes:** edit `index.html` on GitHub (pencil icon) or upload the new file, then commit. Pages updates in about a minute.
- **Code.gs changes:** paste into Apps Script, then **Deploy > Manage deployments > pencil > New version > Deploy**. The address stays the same.

## Troubleshooting

- **Sync button says "Offline. Retrying…"**: open Settings > Save & restore and read the text in brackets. If it says `The web app did not answer with data`, `Code.gs` in Apps Script has no `doPost`, or you did not deploy a **New version** after pasting it.
- **"Not authorized"**: the key differs from `ACCESS_KEY`, or you did not deploy a new version after editing.
- **Google sign-in page**: set **Who has access** to Anyone.
- **"Local mode"**: `REMOTE_URL` is empty or wrong, or the address you opened has no `?key=...` at the end.
- **"The web app did not answer with data"**: wrong address, or the deployment is not set to Anyone.
- **404 on github.io**: Pages is not enabled yet, or the file is not named `index.html` in the repository root.
- **Key leaked**: change `ACCESS_KEY`, deploy a new version, and use the new `?key=NEWKEY` address in your bookmarks and in Lively. Nothing else to clear: no key is stored in any browser.
