/**
 * The ONE contract between the plain boot scripts (boot/*.js, which cannot import) and the modules.
 * Everything they share lives on `window.__clock`:  { started: boolean, busy: () => boolean }.
 */
const bridge = (window.__clock = window.__clock || {});
/** Called once everything is wired: tells boot/guard.js that the modules did start. */
export const markStarted = () => { bridge.started = true; };
/** Registers "are changes still being sent?" for boot/auto-refresh.js (it waits while this is true). */
export const setBusyProbe = (probe) => { bridge.busy = probe; };
