/**
 * The one owner of the saved data. Everything else reads these bindings; they change only through the functions
 * here and the actions next to this file.
 */
/** Settings, events, categories, timers, templates, plans ... (saved as "config"). */
export let state;
/** Running countdown timers: { [timerId]: { end, total } } in ms. */
export let running = {};
/** Today's checkboxes: { date, ids: { [eventId]: 1 (unchecked) | 2 (checked) } }. */
export let doneState;
/** Not saved: { [timerId]: ms }, for the "finished" flash. */
export const doneUntil = {};

export function setState(value) { return (state = value); }
export function setRunning(value) { return (running = value); }
export function setDoneState(value) { return (doneState = value); }
