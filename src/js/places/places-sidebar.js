import { state } from "../store/data.js";
import { hiddenIds } from "../shared/item-kinds.js";
import { placeLabelItems } from "../dial/face.js";
import { createKindSidebar } from "../shared/kind-sidebar.js";
import { placeApi as A, renderPlaces } from "./places.js";

/* The Places sidebar is the shared kind sidebar (shared/kind-sidebar.js): this file only tells it what is place-specific. */
const pill = (p) => placeLabelItems.find((x) => x.p === p && x.lbl.isConnected);
const sidebar = createKindSidebar("place", {
  listed: A.listed, editable: A.editable, lenOf: A.lenOf, clash: A.clash, freeSlot: A.freeSlot, ctx: A.ctx, commit: A.commit,
  removeItem: A.removePlace, openSettings: A.openPlaceSettings, addItem: A.addPlace,
  pillEl: (p) => (pill(p) || {}).lbl || null,
  pillRect: (p) => { const it = pill(p), bg = it && it.lbl.querySelector(".plLbBg"); return bg ? bg.getBoundingClientRect() : null; },
  hidden: (p) => hiddenIds(state.display, "place").includes(p.id),   // the sidebar filter
  redrawDial: renderPlaces,
  subscriptions: [["place-mono", () => sidebar.render()]],
});
export const { init, render } = sidebar;
