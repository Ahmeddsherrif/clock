/* Start-up modules of every kind beyond the built-in event feature. A new kind adds ONE entry here
   (its module + its sidebar); the manifest, the toolbar switch, the dial layer and the saved state pick it up from KINDS. */
import { init as initPlaces } from "../places/places.js";
import { init as initPlacesSidebar } from "../places/places-sidebar.js";

export const KIND_MODULES = {
  place: [
    { id: "places/places", start: initPlaces },
    { id: "places/places-sidebar", start: initPlacesSidebar },
  ],
  // thing: [ { id: "things/things", start: initThings }, { id: "things/things-sidebar", start: initThingsSidebar } ],
};
export const kindModules = () => Object.values(KIND_MODULES).flat();
