# Analog Clock: setup and operation

The page (`index.html`) is hosted on GitHub Pages and works on every device, including Lively. It saves and syncs through a
Google Apps Script web app (data lives in your Google Drive). A secret **access key** is the only thing that unlocks your data.
The key is never stored in the page's code, in GitHub, or in the browser.

Files: `index.html` and `src/js`, `src/styles` (the page), `src/server/Code.gs` (the sync server).
The page needs a web server: it cannot be opened from disk, and it cannot be hosted inside Apps Script.

## 1. Deploy the sync server (Apps Script)

1. Go to <https://script.google.com> and click **New project**.
2. Paste `src/server/Code.gs` over the default file (it must contain the `doPost` function: the sync stops working without it). Do not put your key in the code: open **Project Settings > Script Properties > Add script property**, name it `ACCESS_KEY` and set the value to a long random string (letters and digits only, 16+ characters). Write it down.
3. Select the `authorize` function, click **Run**, and accept the permission prompt.
4. **Deploy > New deployment > Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Click **Deploy** and copy the Web app URL
   (`https://script.google.com/macros/s/XXXX/exec`).

Check: `WEB_APP_URL?key=YOUR_ACCESS_KEY` should say the sync server is running. The clock itself is hosted on GitHub Pages (step 2), so the Apps Script project needs only `Code.gs`.

## 2. Publish on GitHub Pages

1. In `src/js/config/environment.js` set the web app address (it is useless without the key, so it is fine for it to be public):
   ```js
   const REMOTE_URL = "https://script.google.com/macros/s/XXXX/exec";
   ```
   Leave `REMOTE_KEY` empty. Never put your key in this file.
2. On <https://github.com> click **New repository**. Name it (for example `clock`), choose **Public**, and create it.
3. Push the whole project to it (`git push`).
4. Go to **Settings > Pages**. Under **Build and deployment** choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and **Save**.
5. After a minute the page is live at `https://YOUR_USERNAME.github.io/clock/`.

## 3. Open it on each device

The page never saves the key, so the key goes in the address. Bookmark this on each device and open it from the bookmark:

`https://YOUR_USERNAME.github.io/clock/?key=YOUR_ACCESS_KEY`

Settings > Save & restore should say **Live**. The first time on a device it may ask whether to load the cloud data or replace it with
this device's data: choose **OK** to load the cloud copy. (If you would rather have the browser remember the key, set `REMEMBER_KEY` to `true` in `src/js/config/environment.js` and push.)

## Real-time sync (under one second)

Apps Script alone cannot do this: every call to it takes a second or more, so two devices only catch up with each other after a few seconds.
A small free Firebase Realtime Database next to it fixes that. Dragging an event or starting the stopwatch reaches your other devices in about a
second or less. Apps Script stays the saved copy (Drive history, notebook) and is checked every 5 seconds as a safety net. Without this step nothing
changes: the page keeps using Apps Script alone.

1. Open <https://console.firebase.google.com>, **Create a project** (any name; Google Analytics is not needed). No payment method is needed for the free Spark plan.
2. **Build > Realtime Database > Create Database**. Pick the location closest to you (for Egypt: `europe-west1`) and start in **locked mode**.
3. Open the database's **Rules** tab, paste this over everything, and **Publish**:
   ```json
   {
     "rules": {
       ".read": false,
       ".write": false,
       "clock": {
         "$secret": {
           ".read": true,
           ".write": true,
           "$kind": {
             ".validate": "($kind === 'config' || $kind === 'running' || $kind === 'done') && newData.hasChildren(['c', 'j', 't']) && newData.child('j').isString() && newData.child('j').val().length < 3000000"
           }
         }
       }
     }
   }
   ```
   Your data lives under `/clock/<SHA-256 of your access key>`. The rules let a device read and write below that name, but nobody can list the names,
   so without your key the data cannot be found.
4. Copy the database address from the top of the **Data** tab (it looks like `https://NAME-default-rtdb.europe-west1.firebasedatabase.app`) and put it in
   `src/js/config/environment.js`:
   ```js
   const REALTIME_URL = "https://NAME-default-rtdb.europe-west1.firebasedatabase.app";
   ```
   (or open a page once with `&rt=<address>` added to its address). Push, and every device picks it up.
5. Settings > Save & restore should now say **Real-time**.

Limits of the free plan (checked December 2026): 100 devices connected at once, 1 GB stored, about 360 MB downloaded per day. Each change sends the
whole settings document, at most about three times a second while you drag, so a long dragging session on a big setup counts toward that download
quota. Only settings/events/stopwatch, running countdowns and check marks use it; the notebook stays on Apps Script.

## 4. Lively wallpaper

**+ Add wallpaper**, paste the same address (`https://YOUR_USERNAME.github.io/clock/?key=YOUR_ACCESS_KEY`), confirm. Nothing needs to run on your PC.

## Auto refresh after you publish

Every open copy of the page (browsers, phones, the Lively wallpaper) reloads itself shortly after you push a change.
Each copy asks GitHub Pages about once a minute whether `index.html` changed (a tiny "not modified" answer when it did not). When it did,
and also every few minutes in any case, it compares the page, scripts and stylesheets with the ones it is running. Nothing to set up: no version number to bump, no GitHub Action, no change to `Code.gs`.

- Expect about 1 to 2 minutes from your commit when `index.html` changed, and up to about 6 when only files in `src/` did.
  GitHub Pages lets browsers cache files for about 10 minutes; the check asks the server again, so this does not delay it.
- A page opened just after a publish can get a mix of old and new files. It notices that it could not start, fetches every file
  again and reloads, once.
- It waits for a quiet moment: no typing in the last 20 seconds, no event editor or settings panel open, no changes still being sent
  to the cloud. A short "New version found. Refreshing…" note shows just before the reload. Your data is not affected (it is saved and synced).
- It reloads at most once per version, so a page that cannot match never gets stuck in a reload loop.
- It does nothing inside Apps Script, and adding `&autorefresh=0` to the address turns it off for that copy.

## Updating

- **Page changes:** edit `index.html` or the files in `src/`, check them with `serve.bat`, commit and push. Pages updates in about a minute.
- **Code.gs changes:** paste from `src/server/Code.gs` into Apps Script, then **Deploy > Manage deployments > pencil > New version > Deploy**. The address stays the same.

## Troubleshooting

- **Sync button says "Offline. Retrying…"**: open Settings > Save & restore and read the text in brackets. If it says `The web app did not answer with data`, `Code.gs` in Apps Script has no `doPost`, or you did not deploy a **New version** after pasting it.
- **"Not authorized"**: the key differs from `ACCESS_KEY`, or you did not deploy a new version after editing.
- **Google sign-in page**: set **Who has access** to Anyone.
- **"Local mode"**: `REMOTE_URL` is empty or wrong, or the address you opened has no `?key=...` at the end.
- **"The web app did not answer with data"**: wrong address, or the deployment is not set to Anyone.
- **"The clock cannot run from a file"**: open the web address, or use `serve.bat` for a local preview.
- **"The clock could not start"**: a file did not load. Reload; if it stays, check the browser console and your last change.
- **404 on github.io**: Pages is not enabled yet, or the file is not named `index.html` in the repository root.
- **Key leaked**: change `ACCESS_KEY`, deploy a new version, and use the new `?key=NEWKEY` address in your bookmarks and in Lively. Nothing else to clear: no key is stored in any browser.

## Unscheduled events (floating cards)

For things that need a time later. They are part of the synced settings, so they follow you to every device. They are not copied to Google Calendar until they have a time.

- **Add:** tap empty space anywhere outside the clock (nothing is created until you type a name and press Enter), press **N**, or use the **+** under *Unscheduled* in the sidebar. Pick a category if you like.
- **Move:** drag a floating card anywhere outside the clock. Drag it onto the sidebar list to park it there, and drag a row out of the list to float it.
- **Wire it to the clock:** drag a card (or a list row) onto the dial. A wire follows it to the tick it will land on and the time is shown. Inside the ring is one half of the day, outside the ring the other (the same rule as the arcs, see *Events on the dial > Placement*); the 24-hour dial has one. Release and it becomes an alarm for today (or a 30 minute event, your choice in settings). After that it is an ordinary event: drag its handles to give it a length. **Esc** cancels a drag, **Undo** takes the event back to a card.
- **Precise time, keyboard or touch:** the clock button on a card or row opens a small time picker with quick "in 30 min" chips. Floating cards also take Enter (pick a time), arrow keys (move), F2 (rename) and Delete.
- **Detach:** right-click an event on the clock (hold it on a touch screen), or open its settings, and choose **Detach**. It peels off the dial as a floating card and remembers its length, notification and sound, so wiring it back restores it.
- **Settings:** *Settings > Unscheduled > Floating events* (tap to add, where new ones start, what a wired event becomes, move all to the list, delete all) and the eye menu's *Floating events* switch. Simple view and clock-only view hide the cards.

Nothing changes in `Code.gs`.
