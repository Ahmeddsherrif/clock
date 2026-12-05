# Analog Clock: setup details

Start with the [README](../README.md). The only secret is the access key in the **API line**; the page and this repository hold none.

## API key and API

One deployment = one Google account = one unique API key (`ACCESS_KEY`, made by `setup`). The key is the whole login. Anybody else clones the repository and runs it in their own Google account with their own key.
Every browser on any machine that uses the same API line shares the same clock, synced about once a second.

Routes (`server/Code.gs`): `health`, `sync`, `calendar/status`, `calendar/sync`. Every call is `WEB_APP_URL?path=<route>` with the key in the JSON body; answers are `{ok, status, data}`.
Check: `WEB_APP_URL?key=YOUR_ACCESS_KEY&path=health` answers `"ok":true`.

## Google Calendar (one way: app -> calendar)

This is a separate add-on: `server/Calendar.gs` only reads what the clock saved and writes to Google Calendar. Delete that one file (and push) and the clock, its sync and the page work exactly the same; only the `calendar/*` routes disappear.

Everything you do in the app is copied to Google Calendar. Nothing is ever read back from the calendar, and `index.html` is not involved at all.

1. Nothing to add: `Calendar.gs` is already part of the pushed project (`setup` also creates the trigger).
2. In the Apps Script Project Settings, check **Time zone** is the one your devices use (events are written in it).
3. Select `calendarSetup` and **Run**, accept the Calendar permission. It creates the 1-minute trigger and does the first sync.
4. Nothing else: `clock.bat` (Push) uploads the server and keeps the same address.

Creating an event is creating its calendar entry: the add pop-up and the event settings share one form, whose **More options > Google Calendar** part takes a location, notes, guests (added without an e-mail) and a Google colour. Calendar.gs copies them within a couple of seconds.

What you get: one calendar per category ("Clock · Work", coloured like the category; events without one go to "Clock · No category"). An alarm is a 5 minute entry. The notification (countdown arc) is the calendar's pop-up reminder, as many minutes before the start as the arc is long; alarms and events with the chime on also get a pop-up at the start. An event past midnight becomes two entries on the same day, as on the dial. Past days are never deleted from the calendar.

The two syncs are independent:
- **App sync** (the button in the page): unchanged.
- **Calendar sync**: automatic (about a minute after a change, then within a couple of seconds while you keep editing), or press it yourself by opening `WEB_APP_URL?key=YOUR_ACCESS_KEY&path=calendar/sync` (bookmark it). Add `&full=1` to also repair anything changed by hand in the calendar. `&path=calendar/status` shows the last sync and any error.

Not synced: timers, stopwatch, gauges, the "show on the clock" checkboxes. Stop the automatic sync with `calendarStop`.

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

- **Page changes:** edit `index.html` or the files in `src/`, check them with `clock.bat` (Preview), commit and push. Pages updates in about a minute.
- **Server changes:** `clock.bat` > Push. The address stays the same.

## Troubleshooting

- **Sync button says "Offline. Retrying…"**: open Settings > Save & restore and read the text in brackets. If it says `The web app did not answer with data`, the address is wrong or the server was not deployed (`clock.bat` (Push)).
- **"Not authorized"**: the API line in Desk Wallpaper is not the current one. Run `apiLine` in the Apps Script editor and paste it again.
- **Google sign-in page**: set **Who has access** to Anyone.
- **"Local mode"**: the page was opened without `#api=...`. Open it from Desk Wallpaper with the API field filled in.
- **"The web app did not answer with data"**: wrong address, or the deployment is not set to Anyone.
- **"The clock cannot run from a file"**: open the web address, or use `clock.bat` (Preview) for a local preview.
- **"The clock could not start"**: a file did not load. Reload; if it stays, check the browser console and your last change.
- **404 on github.io**: Pages is not enabled yet, or the file is not named `index.html` in the repository root.
- **Key leaked**: delete `ACCESS_KEY` in Script Properties, run `setup`, and paste the new API line into Desk Wallpaper. Nothing else to change.

## Unscheduled events (floating cards)

For things that need a time later. They are part of the synced settings, so they follow you to every device. They are not copied to Google Calendar until they have a time.

- **Add:** tap empty space anywhere outside the clock (nothing is created until you type a name and press Enter), press **N**, or use the **+** under *Unscheduled* in the sidebar. Pick a category if you like.
- **Move:** drag a floating card anywhere outside the clock. Drag it onto the sidebar list to park it there, and drag a row out of the list to float it.
- **Wire it to the clock:** drag a card (or a list row) onto the dial. A wire follows it to the tick it will land on and the time is shown. Inside the ring is one half of the day, outside the ring the other (the same rule as the arcs, see *Events on the dial > Placement*); the 24-hour dial has one. Release and it becomes an alarm for today (or a 30 minute event, your choice in settings). After that it is an ordinary event: drag its handles to give it a length. **Esc** cancels a drag, **Undo** takes the event back to a card.
- **Precise time, keyboard or touch:** the clock button on a card or row opens a small time picker with quick "in 30 min" chips. Floating cards also take Enter (pick a time), arrow keys (move), F2 (rename) and Delete.
- **Detach:** right-click an event on the clock (hold it on a touch screen), or open its settings, and choose **Detach**. It peels off the dial as a floating card and remembers its length, notification and sound, so wiring it back restores it.
- **Settings:** *Settings > Unscheduled > Floating events* (tap to add, where new ones start, what a wired event becomes, move all to the list, delete all) and the eye menu's *Floating events* switch. Simple view and clock-only view hide the cards.

Nothing changes on the server.
