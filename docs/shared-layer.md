# Shared layer (events and places)

Events and places are two kinds of the same thing: an item on the dial that can float on the screen with no time.
Everything they have in common lives in `src/js/shared/`; each kind only supplies what is different.

| Module | What it owns |
|---|---|
| `kinds.js` | which kind is active (Event | Place); the floating containers of the other kind are made `inert` (visible, not usable) |
| `floating.js` | the floating card and drag ghost (one icon language: ball / alarm / pin + repeat icon for routines), card position, palette |
| `dial-drop.js` | where the dial is, which tick a point is on, the wire and tip |
| `card-drag.js` | one drag controller (lift, wire to the dial, dock, float, Esc, touch); kinds pass hooks |
| `list-groups.js` | priority filter and category / priority grouping of the Unscheduled lists |

Adding a third kind = a container registered with `registerFloaters`, a hooks object for `startCardPress`, and a model.
A session of a weekly pool that is unscheduled floats in place and remembers its pool (`qFrom` on event cards, `poolFrom` on place cards).
