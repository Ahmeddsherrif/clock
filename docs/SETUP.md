# Setup guide

Everything you need to get the clock running on your own Google account, step by step, plus day-to-day use and troubleshooting.
How it works inside is in [ARCHITECTURE.md](ARCHITECTURE.md). Notes on a few page features are in [FEATURES.md](FEATURES.md).

**What you end up with**

| piece | where it lives | who can reach it |
|-------|----------------|------------------|
| the page (`index.html`, `src/`) | GitHub Pages, a public static site, no secrets in it | anyone with the address, but it only shows data after you give it your API line |
| the server (`server/`) | a Google Apps Script web app in **your** Google account | anyone who knows its address **and** your API key |
| your data | JSON files in **your** Google Drive | only you |
| your calendars | **your** Google Calendar | only you |

One deployment is one Google account and one API key. Someone else who wants the clock clones the repository and repeats this guide in their own account. Nothing is shared between deployments.

---

## Before you start

You need:

1. A Google account (the data and calendars will live here).
2. A GitHub account (to host the page for free).
3. [Git](https://git-scm.com) installed.
4. [Node.js](https://nodejs.org) 20 or newer installed. It is used only to run Google's upload tool, `clasp`. Nothing from Node runs in the page or on the server.
5. Windows for the one-click `clock.bat`. On macOS or Linux use the manual commands in *Step 5, other systems*.

Allow about 15 minutes the first time.

---

## Step 1. Get the code into your own GitHub repository

1. On GitHub, create a **new empty repository** (no README, no licence), for example `clock`. Public or private both work; GitHub Pages on a free account needs it public.
2. Put the project files in a folder on your computer, for example `C:\clock`. If you received the project as a zip, unzip it there. The folder must contain `index.html`, `src/`, `server/` and `clock.bat`.
3. Keep that folder; the next steps run inside it.

## Step 2. Turn on the Apps Script API for your account

`clasp` can only create and upload your project if this switch is on.

1. Open <https://script.google.com/home/usersettings>.
2. Switch **Google Apps Script API** to **On**.

(If you skip it, `clock.bat` fails at the "create" step with *User has not enabled the Apps Script API*.)

## Step 3. Set your time zone

Calendar events are written in the server's time zone, so it must be the zone you live in.

1. Open `server/appsscript.json`.
2. Change the line `"timeZone": "Africa/Cairo"` to yours, for example `"Europe/London"` or `"America/New_York"`. The list of valid names is at <https://en.wikipedia.org/wiki/List_of_tz_database_time_zones>.

## Step 4. Check the web app settings (usually nothing to change)

`server/appsscript.json` already contains:

```json
"webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" }
```

- **executeAs USER_DEPLOYING**: the server acts as you, so it can write to your Drive and Calendar.
- **access ANYONE_ANONYMOUS**: the web address works without a Google sign-in, so the page can call it from any browser. This is safe because every call must carry your API key; without it the server answers `Not authorized` and does nothing.

It also lists the Google Calendar service under `dependencies`. That is what lets the server write to Calendar. If you will not use the calendar add-on, see *Removing the calendar add-on* at the end.

## Step 5. First-time setup with `clock.bat` (Windows)

1. Double-click **`clock.bat`**. A menu appears. Press **1** (First-time setup).
2. It asks for your **GitHub repository address**, for example `https://github.com/you/clock.git`. Paste it and press Enter. (It runs `git init` and `git remote add origin` for you.)
3. A browser window opens for **Google sign-in** (`clasp login`). Choose the Google account that should own the data, and allow access.
4. `clasp create` makes a standalone Apps Script project called *Analog Clock* from the `server/` folder and writes its id into `.clasp.json`.
5. `clasp push` uploads the three server files, and `clasp deploy` creates the web-app deployment. The deployment id is remembered in `.deployment`, so later pushes keep **the same address**.
6. The Apps Script editor opens at the end. Continue with step 6.

**Step 5, other systems (manual).** In the project folder:

```
git init -b main
git remote add origin https://github.com/YOU/clock.git
npx @google/clasp@2 login
npx @google/clasp@2 create --type standalone --title "Analog Clock" --rootDir server
npx @google/clasp@2 push -f
npx @google/clasp@2 deploy
npx @google/clasp@2 open
```

## Step 6. Run `setup` once in the Apps Script editor

1. In the editor, choose the function **`setup`** in the toolbar drop-down and press **Run**.
2. Google asks you to **authorise**. The app is yours and unverified, so you will see *Google hasn't verified this app*. Click **Advanced**, then **Go to Analog Clock (unsafe)**, then **Allow**. It asks for:
   - Google Drive: to keep the clock's data files,
   - Google Calendar: for the calendar add-on,
   - "Connect to an external service": to talk to the Calendar API,
   - "Allow this application to run when you are not present": for the 1-minute calendar timer.
3. `setup` then:
   - creates your **API key** (only if none exists; it never changes an existing key),
   - touches Drive so the permission is granted,
   - creates the 1-minute calendar trigger and runs the first calendar sync,
   - prints the **API line**.
4. Open **Execution log** (bottom of the editor). Copy the line that starts with `https://script.google.com/macros/s/` and ends with `?key=` followed by a long code. **That whole line is your API line and your only secret.** Treat it like a password.

If you lose it: run **`apiLine`** in the editor and it prints the same line again.

> The first `setup` run may print `DEPLOY-FIRST/exec?key=...`. That only means the web app was not deployed yet. Run `clock.bat`, choose **2**, then run `apiLine` again.

## Step 7. Confirm the deployment is open to the page

1. In the editor choose **Deploy > Manage deployments**.
2. The active deployment should say **Execute as: Me** and **Who has access: Anyone**. If not, edit it and set those two values, then **Deploy**.

Test it: paste your API line into a browser address bar and add `&path=health` at the end. You should see something like:

```
{"ok":true,"status":200,"data":{"service":"analog-clock","revs":{"config":0,"running":0,"done":0},"time":"..."}}
```

`"ok":false ... "Not authorized"` means the key in the address is wrong. A Google sign-in page means access is not set to Anyone.

## Step 8. Publish the page on GitHub Pages

1. Run **`clock.bat`** and press **2** (Push). Press Enter for the default commit message. This commits everything, pushes to GitHub, and uploads the server if it changed.
2. On GitHub open your repository: **Settings > Pages**. Under **Build and deployment** choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and Save.
3. After about a minute the page is live at `https://YOU.github.io/REPO/`.

## Step 9. Open the clock and connect it

Pick one:

- **Browser, any machine.** Open
  `https://YOU.github.io/REPO/#api=` followed by your API line, all as one address, for example
  `https://you.github.io/clock/#api=https://script.google.com/macros/s/AKfy.../exec?key=abc123...`
  The part after `#` is never sent to any server by the browser. The page reads it, uses it, and does not store the key. **Bookmark this address** on each machine; it is how that machine logs in.
- **Wallpaper programs** (Desk Wallpaper, Lively): set the wallpaper address to `https://YOU.github.io/REPO/` and paste the API line into its **API** field. The program adds the `#api=` part for you.

The sync button in the page turns from "Local mode" to **Live**. Open the same bookmark on a second machine and both show the same clock.

## Step 10. Check the calendar

1. Add an event in the clock with a time a few minutes ahead. Within a few seconds a calendar named **Clock · No category** (or **Clock · your category**) appears in Google Calendar with the event.
2. Open `API-LINE&path=calendar/status` in a browser. It shows when the last sync ran and any error.
3. If the status shows an error mentioning *Calendar API has not been used in project*, the Calendar service is not enabled: confirm `server/appsscript.json` has the `dependencies` block from step 4, run `clock.bat` option **2**, then in the editor choose **Deploy > Manage deployments > Edit > Version: New version > Deploy**.

---

## Using several machines

- Every machine opens the **same bookmark** (same API line). They all share one clock and one set of events.
- A change on one machine appears on the others in about a second or two while those pages are visible. A hidden tab catches up when you show it again.
- If a machine is offline it keeps your edits and sends them when it is back. Edits made on two machines at once are merged item by item, so nothing is lost.
- Different people use different deployments (their own Google account and key). Do not share one API line between people unless you want them to edit the same clock.

## Everyday use

| task | how |
|------|-----|
| change the page | edit `index.html` or `src/`, preview with `clock.bat` option **3** (http://localhost:8000), then option **2** to push. Open pages reload themselves in 1 to 2 minutes (see FEATURES.md) |
| change the server | edit `server/`, then `clock.bat` option **2**. The address stays the same |
| see the API line again | run `apiLine` in the Apps Script editor |
| run the calendar sync now | open `API-LINE&path=calendar/sync` (bookmark it). Add `&full=1` to also repair hand edits in the calendar |
| stop the calendar sync | run `calendarStop` in the editor (calendars and events stay) |
| start it again | run `calendarSetup` in the editor |
| back up your data | Settings > Sync & device in the page (snapshots and export), or download the three `AnalogClock-sync-*.json` files from your Drive |

## Changing the API key

Use this if the line leaked or you want to log every machine out.

1. In the editor open **Project Settings > Script Properties**.
2. Delete the property **`ACCESS_KEY`**.
3. Run `setup` again. It prints a new API line.
4. Update the bookmark or the API field on each machine. Machines with the old key show *Not authorized* and stop syncing, but keep their local data.

Your data and calendars are not affected.

## Removing the calendar add-on

The calendar is optional and separate from the clock. To remove it completely:

1. Delete `server/Calendar.gs`.
2. Delete `src/js/addons/calendar-kick.js` and the `<script ... calendar-kick.js>` line in `index.html`.
3. Delete the `"dependencies"` block from `server/appsscript.json`.
4. In the editor, run `calendarStop` first if the trigger exists (or delete the trigger in the **Triggers** panel).
5. `clock.bat` option **2**.

The clock and its sync work exactly the same. Calendars already created stay in Google Calendar until you delete them there.

## Limits to know about

- **Concurrent requests.** Each visible machine keeps one request open (the instant-sync "watch"). Google allows about 30 at once per script, so a handful of machines is fine, dozens are not.
- **Server runtime.** Held-open requests count as running time. Hidden tabs do not hold one. If you ever see quota errors after weeks of many machines open, lower `WATCH_MS` in `server/Store.gs` or set the poll interval higher in `src/js/sync/sync.js`.
- **Calendar creation.** Google limits how fast calendars can be created. The server creates them one at a time. A new account with many categories may take a few ticks to finish.
- **Script properties** hold the small bookkeeping for the calendar add-on. Google caps them at about 500 KB; the add-on keeps only the last few days.
- **Data size.** Each kind is one JSON document, limited to 8 MB. Typical use is far below 1 MB.

## Troubleshooting

| what you see | cause and fix |
|--------------|---------------|
| `clock.bat` stops at create: *User has not enabled the Apps Script API* | do step 2 |
| `clasp login` page says the app is blocked | sign in with a personal Google account, or ask your Workspace admin to allow Apps Script |
| Web address asks you to sign in to Google | step 7: set **Who has access** to **Anyone** |
| `Not authorized` | the key in your address is wrong or was changed. Run `apiLine` and use the new line |
| Sync button says *Local mode* | the page was opened without `#api=...`. Use your bookmark (step 9) |
| *Offline. Retrying...* | open Settings > Sync & device and read the text in brackets. *The web app did not answer with data* means a wrong address or an undeployed server: run `clock.bat` option **2** |
| *The web app took too long to answer* | Google is slow right now; it retries by itself. Your edits are kept |
| *Busy, retry shortly* | two saves collided on the server lock; the page retries |
| No calendar appears | run `calendarSetup` once in the editor; check `API-LINE&path=calendar/status` for an error |
| Calendar error *has not been used in project* | step 10, point 3 |
| Events appear an hour or more off in Calendar | the time zone in `server/appsscript.json` is not yours (step 3). Fix it, push, then open `...&path=calendar/sync&full=1` |
| An event I deleted in Calendar came back | by design: the calendar is a one-way copy of the clock. Delete it in the clock |
| An event I edited in Calendar was reset | same reason; change it in the clock |
| *The clock cannot run from a file* | open the web address, or use `clock.bat` option **3** for a local preview |
| *The clock could not start* | a file did not load; reload. If it stays, check the browser console and your last change |
| 404 on github.io | Pages is not enabled yet, or the file is not named `index.html` in the repository root |
| New version not showing on a machine | wait 1 to 6 minutes (GitHub Pages cache). Details in FEATURES.md |
