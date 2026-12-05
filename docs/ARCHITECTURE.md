# Architecture

How the clock is built, how its parts talk, and why. For installation see [SETUP.md](SETUP.md).

## 1. The big picture

```
 Machine A (browser)        Machine B (browser)        Machine C (wallpaper app)
 +------------------+       +------------------+       +------------------+
 | page: index.html |       | page: index.html |       | page: index.html |
 |  + src/js        |       |  + src/js        |       |  + src/js        |
 | localStorage     |       | localStorage     |       | localStorage     |
 +----+--------+----+       +----+--------+----+       +----+--------+----+
      | sync   | watch           | sync   | watch           | sync   | watch
      | (push, | (held open      |        |                 |        |
      |  pull) |  up to 20 s)    |        |                 |        |
      v        v                 v        v                 v        v
 +--------------------------------------------------------------------------+
 |  Google Apps Script web app  (one per Google account, "server/")         |
 |                                                                          |
 |   Code.gs     login by API key, routes: health | sync | watch | calendar/* |
 |      |                                                                   |
 |   Store.gs    revisions + JSON documents                                 |
 |      |           cache (fast)  <->  Drive files (durable)                |
 |      |                                                                   |
 |   Calendar.gs (optional add-on) reads Store, writes Google Calendar      |
 +----------------------------------+---------------------------------------+
                                    |
                      Google Drive  |  Google Calendar (one calendar per category)
```

Three ideas shape everything:

1. **The page is static and secret-free.** It is hosted on GitHub Pages. It learns the server address and key only from the `#api=` part of the address you open (a fragment is never sent to any server), and it does not store them.
2. **One server per Google account, one API key per server.** The key is the whole login. Sharing the clock between machines means opening the same API line. Sharing the code with another person means they deploy their own copy in their own account.
3. **Calendar is an add-on, not part of the clock.** The clock syncs its own data by itself. The calendar copy only reads what the clock saved and writes one way into Google Calendar. Removing it changes nothing else.

## 2. Repository map

```
index.html            the page: markup and the three script tags (boot, app, add-on)
src/styles/           CSS by area (dial, events, settings, layout, views, ...)
src/js/               the page code, ES modules, no build step (see section 3)
server/
  Code.gs             entry point, API-key login, route table, setup / apiLine
  Store.gs            saved data: revisions, Drive file, cache, sync and watch
  Calendar.gs         optional add-on: one-way copy to Google Calendar
  appsscript.json     manifest: time zone, web app access, Calendar service
clock.bat             Windows helper: first setup, push, local preview
.clasp.json           which Apps Script project clasp uploads to (written by clasp create)
docs/                 SETUP, ARCHITECTURE, FEATURES
```

## 3. The page

The page has no framework and no build. `index.html` loads `src/js/main.js` as a module; `main.js` is the **composition root**: importing a module only declares things, and the ordered list of `init...()` calls in `main.js` does the work. Order matters, because a module may rely on anything initialised above it.

| folder | role |
|--------|------|
| `boot/` | plain scripts that run even if the app fails: start guard, automatic reload when a new version is published |
| `core/`, `config/` | constants and helpers; reading the `#api=` fragment into `remoteCfg` / `isRemote` |
| `state/` | defaults and schema, sanitising loaded data, local backups (snapshots) |
| `store/` | the one owner of the data (`state`, `running`, `doneState`), plus a tiny event bus |
| `domain/` | pure logic: time, events, templates, timers, and the 3-way **merge** |
| `sync/sync.js` | **all syncing** in one module (section 5) |
| `dial/`, `render/` | drawing the face, arcs, handles, labels, pills; the once-a-second render loop |
| `events/`, `interactions/`, `unscheduled/`, `templates/`, `timers/`, `gauges/` | features: creating and editing events, dragging, floating cards, weekly templates, timers, dashboard gauges |
| `settings/`, `sidebar/`, `windows/`, `views/`, `ui/`, `components/` | panels, lists, pop-ups, dropdowns, toasts |
| `audio/`, `scheduler/` | chimes and sound files; the minute scheduler that rings alarms (only one tab rings) |
| `addons/` | optional add-ons that listen to events from the clock (today: `calendar-kick.js`) |

### Data model

Three **kinds** of data are saved and synced. Each is one JSON document.

| kind | holds | in memory | stored locally under |
|------|-------|-----------|----------------------|
| `config` | events (`labels`), categories, gauges, timers list, templates, week plans, settings | `state` | `analogClock.config.v1` (and a copy in IndexedDB) |
| `running` | running countdown timers `{ id: {end, total} }` | `running` | `analogClock.running.v2` |
| `done` | today's per-event checkboxes `{ date, ids }` | `doneState` | `analogClock.done.v2` |

Events carry what both the dial and the calendar need: `id`, `name`, `date`, `time`, `durationMinutes`, `alarm`, `cat`, `reminder`, `windowMin` (the countdown arc length), `chime`, plus optional `location`, `notes`, `guests`, `gcolor`. Templates (`tpl`) are patterns that produce events per day; only real scheduled events go to the calendar.

Every incoming copy passes through `sanitize()`, which clamps and repairs values, so a corrupt copy cannot break the page.

## 4. Local saving and tabs of one browser

Every change goes through `save()` / `saveRunning()` / `saveDone()`, which call `publish(kind)`:

1. write the JSON to localStorage at once (at most about 25 times a second while dragging),
2. post it on a `BroadcastChannel` so other tabs and windows of this browser take it in immediately (the `storage` event is the fallback),
3. hand it to the cloud queue (section 5).

A tab that receives news does a **3-way merge** against the last copy everyone agreed on (`liveBase`). While you are mid-gesture (dragging, typing, holding a slider) incoming changes wait for a calm moment, so nothing moves under your hand. A merged result is shared back at most once per 1.5 s per kind so two tabs that disagree cannot bounce changes forever.

## 5. Syncing between machines

### 5.1 The protocol

The server keeps, per kind, **one JSON document and one revision number** (1, 2, 3, ...).

`sync` request: `{ pushes: [{k, json, base}], known: {config, running, done} }`
- `pushes`: my changes. `base` is the revision my copy was built on.
- `known`: the revisions I already hold.

`sync` answer: `{ revs, data, accepted, conflicts, ts }`
- `accepted`: kinds whose push was saved (revision + 1).
- `conflicts`: kinds refused because someone saved first. Their current copy is in `data`.
- `data`: the JSON of every kind that is newer than `known`.

Rules on the server (`Store.exchange`), under one script lock:

```
for each push:
   base == current revision     -> save it, revision + 1            (accepted)
   json equals the saved copy    -> nothing to do                   (accepted)
   otherwise                     -> refuse                           (conflict)
```

This is **optimistic concurrency**: no machine ever overwrites a copy it has not seen.

### 5.2 Resolving a conflict on the machine

On a refused push or newer news, the page merges and pushes again:

```
merge3(base, mine, theirs)      base = last copy this machine agreed with the server
```

- objects merge key by key;
- lists whose items have an `id` (events, categories, timers, gauges) merge item by item;
- a delete wins unless the other side changed that item;
- a true clash on one value keeps the edit made last on this machine.

So two machines editing at the same moment both keep their edits. The agreed copy is saved in localStorage, so edits made **offline** are merged, not overwritten, when the machine reconnects.

### 5.3 Instant delivery: push and watch

Two independent requests run per visible page:

- **sync** (short): sends my changes about 30 ms after I make them, and fetches news. While anything happened lately the page also polls it every second; an untouched page every 3 s; a hidden page every 20 s. When watch is healthy, the poll is only a 10 s safety net.
- **watch** (long): the server holds the request open up to 20 s, checking the cached revisions every 250 ms, and answers the moment any revision differs from what the page knows. The page then runs a sync at once.

Because watch is a separate request, it never delays my own saves. If the server has no `watch` (404) or it errors, the page backs off and relies on polling, so nothing breaks.

End to end a change reaches another machine in roughly the time of: one sync (save) + up to 250 ms + one sync (fetch).

### 5.4 Server write order (why a failed save cannot lose data)

`Store.write_` is ordered so readers hear about a change fast, and failures undo cleanly:

1. put the new JSON in the cache under its revision key,
2. put the new revision numbers in the cache (this is what wakes watchers),
3. write the Drive file and the revision property,
4. if step 3 throws, roll the cached revisions back and refuse the push; the pushing page keeps its copy and retries.

The cache is only a speed-up: if it is empty, revisions come from Script Properties and data from the Drive file. Cache entries are chunked (about 30 KB each) to fit CacheService limits.

### 5.5 Start-up behaviour

On first connection a page never overwrites the cloud copy. If this machine has no data, the cloud copy replaces it. If it has data and was never linked before, its events, templates and plans are **merged into** the cloud copy (the cloud wins any clash), so nothing is lost either way.

## 6. The server

### 6.1 Entry and login (`Code.gs`)

`doGet` and `doPost` call one handler. It parses the JSON body, compares the key (`?key=` or `body.key`) with `ACCESS_KEY` in Script Properties, then dispatches by the `path` query value. Every answer is JSON, with status inside the body, because Apps Script web apps always answer HTTP 200:

```
{ ok: true,  status: 200, data: ... }
{ ok: false, status: 401, error: "Not authorized", data?: ... }
```

Routes: `health`, `sync`, `watch`, and `calendar/*` only when `Calendar.gs` exists (checked with `typeof calendarRoute`).

The key is long (two UUIDs, 64 hex characters). There is no rate limiting: the protection is the length and secrecy of the key.

### 6.2 Storage (`Store.gs`)

| what | where | why |
|------|-------|-----|
| JSON document per kind | a Drive file `AnalogClock-sync-<kind>.json` (id in Script Properties `file_<kind>`) | durable, Drive keeps version history |
| revision per kind | Script Properties `rev_<kind>` and a cache entry `revs` | tiny, and the cache makes polls cheap |
| recent copies | CacheService, 6 h | reads do not wait for Drive |

Writes take the **script lock** (waits up to 20 s, else answers 503 *Busy*). Reads and `watch` take no lock.

### 6.3 Quotas this design is careful about

- A poll with nothing new is one cache read, with no property scan and no Drive access.
- `watch` uses cache reads only.
- The calendar add-on runs on a separate user lock and a timer, never inside a page request.

## 7. Calendar add-on (`Calendar.gs`, `addons/calendar-kick.js`)

### 7.1 Principle

One-way: **clock to calendar**. Nothing is ever read back from Google Calendar. It reads the saved `config` through `Store.read`, works out what the calendar should hold, and sends only the difference.

### 7.2 What is created

| clock | calendar |
|-------|----------|
| each **category** | its own calendar, **"Clock · <category>"**, coloured like the category. Made for every category, even an empty one |
| events without a category | calendar "Clock · No category" |
| an **event** | an entry from start to end, midnight to midnight; past midnight becomes two entries on the same day, as on the dial |
| an **alarm** (no length) | a **5-minute** entry |
| the **countdown arc** (`reminder`, `windowMin`) | a pop-up reminder `windowMin` minutes before the start, the same rule the dial uses to show the arc |
| alarm, or event with chime on | an extra pop-up at the start |
| location, notes, guests, colour | the matching calendar fields (guests added without e-mail) |
| rename or recolour a category | the calendar is renamed or recoloured |
| **delete a category** | its events move to "No category", then its calendar is deleted |
| delete or move an event | the entry is deleted or moved. Past days are never deleted |

Safety: if the saved config has no categories at all, no calendar is deleted unless a full sync is requested, so a bad read cannot wipe calendars.

### 7.3 How a sync run works (`calSync_`)

1. Read the current `config` revision from the cache. If it equals the last synced one, stop (almost free).
2. Build the **desired** set: for each real event a stable id (hash of event id, date and segment), a body, and a short hash of everything that matters.
3. Make sure a calendar exists for each category (look them up by a marker in the calendar description if the bookkeeping was lost, so nothing is duplicated). Create missing ones one at a time with a short pause (Google rejects bursts).
4. Compare with the **bookkeeping** (what was written before): decide creates, updates, deletes. Unchanged events cost nothing.
5. Send all requests in parallel (`UrlFetchApp.fetchAll`, 20 at a time), retrying rate-limit and server errors with a growing pause. Fix-ups: a 409 on create becomes an update, a 404 on update becomes a create.
6. Delete the calendars of deleted categories.
7. Save the bookkeeping. Only when there was **no error** is the revision marked as synced, so the next run retries; everything is idempotent.

Bookkeeping lives in Script Properties: `cal_st` (revision, calendar ids, last status) and `cal_i_<date>_<n>` (event id, calendar, hash per event, 60 per property).

### 7.4 When it runs

- **Fast path, about 3 seconds:** after the clock has saved a change and nothing more arrives for 3 s, `calendar-kick.js` calls `calendar/kick`. It is a separate request sent after the sync, so syncing is never slowed. It does not wait if a run is already going.
- **Timer, every minute:** `calendarTick` runs the same sync, and while you keep editing it stays alive up to about 50 s and re-syncs within about 1.5 s of each change.
- **By hand:** `calendar/sync` (and `&full=1` to also repair hand edits).

All three use the user lock, not the script lock the device sync uses, so the two systems never wait for each other.

### 7.5 Independence

| the clock needs | the calendar needs |
|-----------------|--------------------|
| nothing from the calendar | `Store.read` and `Store.revisions` (read-only) |

The only places the clock mentions the calendar are the `typeof` checks in `Code.gs` and the `clock:saved` event in `sync.js`. To remove the add-on, follow *Removing the calendar add-on* in SETUP.md.

## 8. Security model

- **Secret:** the API line. It is shown once in the editor log and lives in the browser address you bookmark. The page keeps it in memory only.
- **What the key allows:** read and write the clock data and run the calendar sync of this one account. It does not allow reading other Drive files or other calendars (the server code never does that).
- **Exposure:** the web app address alone is useless without the key. Rotate the key by deleting `ACCESS_KEY` and running `setup`.
- **Page code:** public. It contains no key and no address.
- **Scopes:** Drive, Calendar, external request, triggers. They are granted by you in the editor. Only you can run the server code.
- **Not protected against:** someone who obtains your API line. Treat it like a password.

## 9. Failure behaviour

| situation | what happens |
|-----------|--------------|
| server unreachable | the page keeps working locally, queues the newest copy of each kind, retries with growing pauses (up to 30 s) and sends when back |
| two machines edit at once | one push is refused, that machine merges and pushes again; both edits survive |
| a machine is offline for days | on return, its edits merge into the cloud copy using the saved agreed copy |
| Drive write fails | the push is refused and the cache rolled back; the page retries |
| cache is cleared | the server falls back to Script Properties and the Drive file |
| calendar API error | recorded in `calendar/status`, revision not marked as synced, retried on the next run |
| a calendar entry deleted by hand | recreated on the next sync (full sync repairs everything) |
| corrupt local data | the page loads a backup snapshot or the cloud copy; sanitising drops invalid values |
| new page version published | open pages reload themselves when quiet |

## 10. Design decisions

- **Apps Script instead of a database server.** Free, runs inside the user's own Google account, and the data stays in their Drive. The cost is latency, which the cache and the watch request work around.
- **Whole-document sync, not field-level.** Simple and safe: revision checks plus a client-side 3-way merge give correct results without any merge code on the server. Documents are small; if they ever grow large, sending item-level changes is the next step.
- **Long-poll instead of WebSockets.** Apps Script cannot hold sockets or push to browsers; a held-open request is the closest it allows.
- **One module for sync.** The seven parts used to import each other in a loop; they are one file now, in a stated order, with a single entry per concern.
- **Add-ons by event, not by call.** The clock announces `clock:saved`; add-ons listen. The clock never imports an add-on, so add-ons can be deleted.
- **No tests in this version.** The riskiest piece to change is `domain/merge.js`; add tests there before altering it.
