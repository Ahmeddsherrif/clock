# Shared layer (events and places)

Events and places are two kinds of the same thing: an item on the dial that can float on the screen with no time.
Everything they have in common lives in `src/js/shared/`; each kind only supplies what is different.

| Module | What it owns |
|---|---|
| `kinds.js` | which kind is active (any KINDS id); the floating containers of the other kind are made `inert` (visible, not usable) |
| `floating.js` | the floating card and drag ghost (one icon language: ball / alarm / pin + repeat icon for routines), card position, palette |
| `dial-drop.js` | where the dial is, which tick a point is on, the wire and tip |
| `card-drag.js` | one drag controller (lift, wire to the dial, dock, float, Esc, touch); kinds pass hooks |
| `dial-layers.js` | `registerDialLayer` / `renderDialLayers` / `tickDialLayers`: the dial, clock loop and sync call these instead of a kind's module |
| `item-form-parts.js` | form blocks every kind's form uses: priority buttons, length presets, colour swatches, on/off switch, weekly-pool field and `applyPoolTo(kind, ...)` |
| `item-settings.js` | `openItemSettings(kind, ...)`: the ONE settings window (#eventSettings) for a scheduled item or a floating card of any kind, attached beside it, with the Schedule / Unschedule footer button (`hooks.toggleShown`) and Delete (`hooks.deleteShown`) |
| `group-card.js` | the group card of list windows: `groupShell`, `groupHeadButtons` (fold toggle, count, "+"); events and places both use it |
| `item-popup.js` | `createItemPopup`: the small add pop-up of a kind (Escape / outside closes, placed with `placeBesidePoint`) |
| `list-groups.js` | priority filter and category / priority grouping of the Unscheduled lists |

## Kind-driven modules (new)

| Module | What it owns |
|---|---|
| `shared/kind-sidebar.js` | `createKindSidebar(kind, api)`: the whole sidebar of a timed kind (Scheduled / Unscheduled lists, floating cards, tabs, bulk buttons, drag onto the clock, schedule / unschedule with undo). `places/places-sidebar.js` is now ~20 lines of `api` |
| `shared/kind-forms.js` | `timedItemForm`, `openAddPopup`, `cardForm`: the settings form, the add / edit pop-up and the card settings of any timed kind |
| `shared/kind-list.js` | `createKindList(kind, api)`: the list window (search, group card, rows, rename, gear, delete) |
| `KINDS[kind].schema` | the saved shape (item / pool / card fields + caps); `sanitize.js` builds the kind's stores from it |
| `KINDS[kind].ui / .topics` | `cssPrefix`, `presets`, `defaultNames`, `emptyList`, `orderField`, bus topics |

A timed kind now needs: a `KINDS` entry (with `schema`), a small `api` object (`listed`, `editable`, `clash`, `freeSlot`, `ctx`, `commit`, `pillEl`, ...)
passed to `createKindSidebar` / `createKindList` / the forms, a dial layer, and its window markup in `index.html`.

## Kind helpers added in this pass

- `KINDS[k].display = { show, hidden }`: the state.display keys (saved names unchanged). Read with `kindShown(display, kind)` / `hiddenIds(display, kind)` instead of `showPlaces` / `hiddenPlaces`.
- `kindByOrder(order)`: which kind a list "group by" value stands for (`ui.orderField`), so lists no longer test `=== "place"`.
- `app/kind-modules.js`: the start-up modules of each extra kind; the manifest loops over it.
- `shared/dial-track.js`: `startTrack` / `trackMove`, the one dial-drag tracker (angle, rim radius, AM/PM). Events and places both use it.
- Not done: moving events onto `createKindSidebar` / `createKindList` and giving `KINDS.event` a `schema` (sanitize would rebuild the event stores from it; needs tests first).

## One settings form (`shared/item-form.js`)

`itemForm(kind, model, opts)` builds the settings form of EVERY kind (scheduled item or unscheduled card) in the same sections:
Name, Schedule, Organise, Repeat, Alerts, Display. A section or field exists only if the kind has the feature:
`category`, `priority`, `ownColor`, `pools`, `poolRules`, `alerts`, `alarm`, `showSwitch`, `duplicate`, `cardLength` (all in `KINDS[k].features`).
`eventForm` (events) and `timedItemForm` / `cardForm` (shared/kind-forms.js, places) are thin adapters that pass a model
(places use a Proxy: start / end <-> time / durationMinutes). A new kind gets its form by setting its feature flags.
The add pop-ups (`openAddPopup`, the event quick-add) use the same form too (`isNew`).

## One grouping, one time rule

- `shared/list-groups.js` `groupBy(order, items, {of, mono, linkName})`: THE grouping of every list (event agenda, event list window, unscheduled lists, place sidebar). Orders: category, priority, or a kind's `ui.orderField` ("place"); a kind offers its items with `registerKind(kind, { choices })`.
- `domain/time.js` `rangeSection(start, len, now)`: "now" / "upcoming" / "past" for any stretch (an event part, a place, a later kind).

## Adding a third kind (checklist)

1. `shared/item-kinds.js`: one `KINDS.<id>` entry: `stores`, `limits`, `features` (incl. `unscheduled`, `bands`), `ui`, and `toolbar`
   (`label`, `icon`, `title`, `hotkey`, `accent`, `ink`). The top switch, the calendar "+ Kind" select, the hotkey and the
   switch colours are built from this entry: no HTML or CSS edit.
2. Your kind's module: `registerKind("<id>", { toCard, detach, addAt, addCard, section, deleteShown, calendar: { occupied, dialog } })`
   (only the hooks that differ) and `registerDialLayer("<id>", { render, tick, queueGlow, busy })` (`shared/dial-layers.js`) for what it paints on the dial.
3. A floating container registered with `registerFloaters("<id>", el)` if the kind can float (`features.unscheduled`).
4. Add its modules to `app/kind-modules.js` (and a `display` entry in its KINDS block).
5. Saved state: nothing to edit: `sanitize.js` makes every store named in `KINDS[...].stores`; read them with `getStore(state, kind, "items")`.

Shared code asks `has(kind, feature)` / `KINDS[kind].ui.*`; it never compares a kind id.
A session of a weekly pool that is unscheduled floats in place and remembers its pool (`qFrom` on event cards, `poolFrom` on place cards).

## Also in this layer

| Module | What it owns |
|---|---|
| `store/bus.js` | every message between modules; `TOPICS` lists them all (an unlisted topic warns) |
| `store/cards.js` | `cardsChanged()` / `placesChanged()`: save + tell the views, so models never import a view |
| `ui/mode-state.js` | `kind` (event / place) and `scope` (today / design), written to `<body data-kind data-scope>`; CSS reads the attributes |
| `ui/renderer.js` | `createRenderer(draw, isBusy)`: a redraw that waits while the person is typing or dragging |
| `state/field-schema.js` | `F.text / flag / int / color / pos / check` + `cleanFields`: one declaration per stored field (place cards use it first) |
| `places/places-model.js` | which places apply to a day, free time, pieces: the data side of `places.js` |

| `domain/palette.js` | the one list of starting colours (places, templates, the calendar) |
| `domain/pools.js` | the weekly-pool rule (sessions per template, minutes left), for events and places |
| `domain/time.js` | `wrapDay`, `hhmm`, `fmtShort`, `durText` next to `toMin` / `fmtHM` / `fmt12`: the only minutes-of-day helpers |
| `core/icons.js` | the glyph paths and the 10px chip buttons ("-" unschedule, "x" delete) |
| `core/utils.js` | `mkEl` (HTML) and `mkText` (text only): the only element helpers |
| `components/rename-in-place.js` | the rename box of the floating cards, the place list and the stressor cards (Enter / leave saves, Esc cancels) |
| `ui/pointer-track.js` | follow the pointer until it is let go (window-level move / up / cancel) |
| `ui/popup-position.js` | `clampLeft`, `clampTop`, `placeAt`, `placeBeside`: keep a pop-up inside the window |

CSS is kind-neutral: the sidebar rules are written as `:is(#placeSide, .kindSide)`, `:is(#plSchedCard, .kindSched)` ... (same specificity as before, so Place looks
exactly as it did; a new kind only needs the classes `createKindSidebar` already adds). `body:not([data-kind="event"])` and `--kind-accent` / `--kind-ink` replace the place-only rules.
The sidebar Filter menu builds one section per kind from `KINDS[kind].filter` plus the hooks `filterItems` and `eventRefs` (registered by the kind).

Checked with a throw-away third kind (a `KINDS.focus` entry, a 20-line module calling `createKindSidebar`, one `registerDialLayer`): it got a toolbar button, its own
sidebar (shown only while active), scheduled / unscheduled lists, card settings and a floating container, with no new CSS and no changes to shared code.

Still not done: moving events onto the same sidebar / forms / list (they keep `agenda-list.js`, `event-form.js`), the list window's markup in `index.html`
(a new kind's list window needs its own markup), and the event habit rule "Only in place" (`rulePlace`) and the "by place" ordering, which are fields of an event, not of a kind.
