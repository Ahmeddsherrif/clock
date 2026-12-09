# Architecture

## The parts

```
 browser (any device)                       Firebase Realtime Database
 +------------------------------+           +---------------------------------+
 | index.html                   |  HTTPS    | /clock/<SHA-256 of key>/<kind>  |
 |  boot     auto refresh       |  PUT +    |   { c: writer, j: json, t: ts } |
 |  app      state, dial, sync  |  event    |                                 |
 |  ui       dropdowns, drawers |  stream   |                                 |
 |  localStorage + IndexedDB    |           |                                 |
 +------------------------------+           +---------------------------------+
```

- The page has three `<script>` blocks, each a self-contained scope: `boot`, `app`, `ui`.
- `ui` never touches app state. It enhances the DOM (the real `<select>` stays the source of truth).
- `boot` and `app` talk through one global, `window.__clockBusy()` (are changes still unsent?).

## Data

Four kinds are saved and synced (`notes` is the notebook), each as one JSON document:

| kind      | holds                                                            | variable    |
|-----------|------------------------------------------------------------------|-------------|
| `config`  | events, categories, gauges, timers, templates, plans, settings   | `state`     |
| `running` | running countdown timers                                         | `running`   |
| `done`    | today's checked-off events                                       | `doneState` |

A change flows like this:

```
user action -> mutate state -> save() -> localStorage + IndexedDB copy
                                      -> other tabs (BroadcastChannel / storage event)
                                      -> cloud: PUT to Firebase (src/js/sync/cloud.js)
news from a tab or the cloud -> merge3(base, mine, theirs) -> sanitize() -> refreshUI()
```

`sanitize()` is the single gate for saved data: whatever comes from storage, the cloud or an import goes through it.
`save()` does not redraw. The caller refreshes what it changed (`buildFace()`, `buildAgenda()`, `refreshUI()`, ...).

## Where to change things

Paths are under `src/web/scripts/app/`. The matching styles are in `src/web/styles/`, markup in `src/web/html/`.

| folder       | responsibility                                                        |
|--------------|-----------------------------------------------------------------------|
| `config/`    | web app address and key handling                                      |
| `core/`      | constants, DOM and date helpers                                       |
| `domain/`    | time formatting, dial angles, which events belong to a day            |
| `state/`     | defaults, validation, loading, backups, today's state                 |
| `sync/`      | tabs, cloud, merge, saving, applying incoming changes                 |
| `platform/`  | wallpaper mode                                                        |
| `dial/`      | clock face, arcs, handles, ring lanes, event pills and leader lines   |
| `render/`    | the animation frame: hands and live overlays                          |
| `interactions/` | dragging, resizing, focus, keyboard, adding from the dial          |
| `events/`    | event forms, quick add, settings, menus, live glow                    |
| `sidebar/`   | readout and the day list                                              |
| `windows/`   | the events window                                                     |
| `templates/` | day templates, week plans, time travel while designing                |
| `unscheduled/` | floating cards                                                      |
| `timers/`    | countdown timers and stopwatch                                        |
| `gauges/`    | life gauges                                                           |
| `audio/`, `scheduler/` | chimes, sound file, minute events, background heartbeat      |
| `settings/`  | settings panel behaviour                                              |
| `views/`     | show / hide menus                                                     |
| `components/`| time picker, toast, undo                                              |
| `app/`       | global shortcuts and start-up                                         |

## Deploys and saved data

Pushing new code must never damage the database. Open copies of the page (phones, Lively, old tabs) keep running the old code
until they refresh, and the old and new code write to the same documents. `src/js/sync/cloud.js` protects the data in three ways:

1. **Unknown fields are kept.** `sanitize()` drops fields it does not know, so an older copy would erase what a newer one added the next
   time it saved. Before every `config` send, `graftUnknown()` (cloud-protocol.js) copies those fields over from the database copy.
2. **Version gate.** Every node carries `v` = `SCHEMA_VERSION`. A copy that reads data with a higher `v` stops reading and writing
   (sync shows "paused") until auto refresh gives it the new code. Bump `SCHEMA_VERSION` only when the *meaning* of saved data changes
   (a field renamed, split or re-interpreted); adding a field or setting needs no bump.
3. **Start-up guard.** In the first 90 seconds after the page opens, a send that would drop the item count below 40% of the database copy
   is held back and nothing is written.

## Rules

1. **The `app` files share one scope.** The build joins them into a single function, so a name declared in one file is
   visible in all others, and two files cannot declare the same name. They are not ES modules.
2. **Order matters.** The `@include` order in `index.template.html` is the execution order. Function declarations can be
   called from anywhere; a `const` or `let` cannot be read by code that runs before its file. Add a new file below
   everything it uses while loading.
3. **CSS order matters too.** Later files override earlier ones. `*-polish`, `*-responsive` and `refinements` files
   depend on coming after the rules they adjust.
4. **A file holds whole statements.** The build parses each script file on its own and checks CSS braces.
5. **Every file under `src/web/` must be included**, otherwise the build fails.
6. **Saved data is a contract.** Change a field in `state/schema.js` together with `state/sanitize.js`, keep old saves
   readable. The `localStorage` keys must not change.
7. **Keep the output one file.** Auto refresh compares the inline markup, styles and scripts of the published page.
   Moving code to external files would stop it noticing updates.

## Known debt

This structure makes the code findable; it does not yet make the parts independent. In order of value:

1. **Shared state.** About 490 names are used across files; `state` is read in 56 of the 78 app files. `domain/` and
   `sync/merge.js` are the easiest places to start real modules, because they depend on little else.
2. **Redraw is manual.** Callers must know which `build...` / `render...` functions to call after a change.
   One "state changed" notification would remove that coupling.
3. **Files that still mix jobs.** `sync/cloud.js`, `dial/pill-layout.js`, `state/sanitize.js`,
   `scripts/ui/dropdowns.js` and `timers/timers.js` are the longest.
4. **Layered CSS.** Several files exist only to override earlier ones. Folding them into their feature files needs
   visual checks at phone, tablet and desktop sizes.
5. **Leftover stubs.** `eventDayOffsetText()` always returns `""` and `farAhead()` always returns `false`.
6. **Two escape and click-outside styles.** Each pop-up registers its own document listeners.
7. **Tests** cover the merge, time helpers, calendar rules and the build. The dial, gestures and cloud sync have none.
