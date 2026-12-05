# Feature notes

Behaviour of a few page features that are not obvious from the screen. Setup is in [SETUP.md](SETUP.md), design in [ARCHITECTURE.md](ARCHITECTURE.md).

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

## Unscheduled events (floating cards)

For things that need a time later. They are part of the synced settings, so they follow you to every device. They are not copied to Google Calendar until they have a time.

- **Add:** tap empty space anywhere outside the clock (nothing is created until you type a name and press Enter), press **N**, or use the **+** under *Unscheduled* in the sidebar. Pick a category if you like.
- **Move:** drag a floating card anywhere outside the clock. Drag it onto the sidebar list to park it there, and drag a row out of the list to float it.
- **Wire it to the clock:** drag a card (or a list row) onto the dial. A wire follows it to the tick it will land on and the time is shown. Inside the ring is one half of the day, outside the ring the other (the same rule as the arcs, see *Events on the dial > Placement*); the 24-hour dial has one. Release and it becomes an alarm for today (or a 30 minute event, your choice in settings). After that it is an ordinary event: drag its handles to give it a length. **Esc** cancels a drag, **Undo** takes the event back to a card.
- **Precise time, keyboard or touch:** the clock button on a card or row opens a small time picker with quick "in 30 min" chips. Floating cards also take Enter (pick a time), arrow keys (move), F2 (rename) and Delete.
- **Detach:** right-click an event on the clock (hold it on a touch screen), or open its settings, and choose **Detach**. It peels off the dial as a floating card and remembers its length, notification and sound, so wiring it back restores it.
- **Settings:** *Settings > Unscheduled > Floating events* (tap to add, where new ones start, what a wired event becomes, move all to the list, delete all) and the eye menu's *Floating events* switch. Simple view and clock-only view hide the cards.

