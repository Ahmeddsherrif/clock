/* ONE set of operations on a scheduled item, per kind. Today (the dial) and the calendar only decide how to ASK for an operation (a pill's
   buttons, a block's buttons, a menu); what happens is decided here, once, by the kind. A kind registers them in registerKind():

     hooks.ops = {
       open(id, anchor)       open the item's settings
       unschedule(id, opts)   take it off the clock, keep it as a card (opts.toList: park it in the list instead of floating it)
       remove(id)             delete it, with undo
     }
   Items are addressed by id, so both views hold nothing but an id. */
import { KINDS } from "./item-kinds.js";

export const itemOps = (kind) => KINDS[kind].hooks.ops;

/** the handlers for components/item-controls.js: the same buttons in every view, doing the same thing */
export function controlsFor(kind, id, { toList = false, after } = {}) {
  const o = itemOps(kind), done = (r) => { if (after) after(); return r; };
  return {
    settings: (anchor) => o.open(id, anchor),
    unschedule: () => done(o.unschedule(id, { toList })),
    remove: () => done(o.remove(id)),
  };
}
