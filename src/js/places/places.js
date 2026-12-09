/* Barrel: the place feature is three modules, this file keeps the old import path working.
     place-dial.js    the arcs on the rim, dimming, glow, the "You are here" chip (what a place looks like on the clock)
     place-data.js    place names / colours and making a place for an event (no UI)
     place-window.js  the places list, row, settings form, add pop-up and start-up (what a place looks like in the lists) */
export * from "./place-dial.js";
export * from "./place-data.js";
export { init, placeApi, addPlaceAt, closePlacesWin } from "./place-window.js";
