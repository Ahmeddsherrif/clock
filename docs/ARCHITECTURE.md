# Architecture

## The parts

```
 browser (any device)                       Google
 +------------------------------+           +---------------------------------+
 | index.html                   |  HTTPS    | Code.gs      doPost / exchange  |
 |  boot     auto refresh       | <-------> |   revisions in Script Properties|
 |  app      state, dial, sync  |           |   JSON files in Drive           |
 |  ui       dropdowns, drawers |           |              | read only        |
 |  localStorage + IndexedDB    |           | Calendar.gs  v  -> Calendar API |
 +------------------------------+           +---------------------------------+
```

- The page has three `<script>` blocks, each a self-contained scope: `boot`, `app`, `ui`.
- `ui` never touches app state. It enhances the DOM (the real `<select>` stays the source of truth).
- `boot` and `app` talk through one global, `window.__clockBusy()` (are changes still unsent?).
- `Calendar.gs` only reads what `Code.gs` stored. It never runs inside a page request.

## Data

Three kinds are saved and synced, each as one JSON document:

| kind      | holds                                                            | variable    |
|-----------|------------------------------------------------------------------|-------------|
| `config`  | events, categories, gauges, timers, templates, plans, settings   | `state`     |
| `running` | running countdown timers                                         | `running`   |
| `done`    | today's checked-off events                                       | `doneState` |

A change flows like this:

```
user action -> mutate state -> save() -> localStorage + IndexedDB copy
                                      -> other tabs (BroadcastChannel / storage event)
                                      -> cloud: exchange(pushes, knownRevisions)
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
   readable, and check whether `src/server/Calendar.gs` reads it. The `localStorage` keys must not change.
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
