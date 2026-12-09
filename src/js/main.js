/**
 * Composition root: starts the application.
 *
 * What starts, and in which order, is declared in app/manifest.js. Importing a module only declares things;
 * starting it (reading storage, wiring events, first drawing) happens here, phase by phase.
 */
import { PHASES } from "./app/manifest.js";
import { markStarted } from "./app/boot-bridge.js";

for (const phase of PHASES) {
  for (const { id, start } of phase.modules) {
    try { start(); } catch (err) { console.error(`start-up failed in "${id}" (phase "${phase.name}")`, err); throw err; }
  }
}

markStarted();   // read by boot/guard.js
