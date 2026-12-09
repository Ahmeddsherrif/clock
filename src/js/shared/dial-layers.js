/* Dial layers: what a kind paints on the clock face besides the shared arcs and pills (places paint their bands, a future kind
   paints its own). The dial, the clock loop, the settings panel and the sync code call THESE functions instead of importing a
   kind's module, so the dial never depends on a kind.
     registerDialLayer(kind, { render(), tick(now), queueGlow?(), busy?() })   called once by the kind's module */
const layers = new Map();
export const registerDialLayer = (kind, api) => { layers.set(kind, api); };
const each = (name, ...a) => { for (const l of layers.values()) if (l[name]) l[name](...a); };
/** redraw every kind's layer (after the arcs / pills were laid out, or a setting changed) */
export const renderDialLayers = () => each("render");
/** move the "past / rest" dim split of every layer up to `now` (called by the clock loop) */
export const tickDialLayers = (now) => each("tick", now);
/** ask every layer for a (batched) glow redraw after the arcs moved */
export const queueDialGlow = () => each("queueGlow");
/** is any layer in the middle of a gesture? (incoming sync waits then) */
export const dialLayersBusy = () => { for (const l of layers.values()) if (l.busy && l.busy()) return true; return false; };
