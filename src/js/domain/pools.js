/* Weekly pools ("Reading: 3 sessions a week, 1 hour each"), the same rule for events and places.
   A session is an item (event or place) of a template whose `quota` is the pool's id. Sessions are counted once per template,
   however they are split; the minutes of a session can be placed in pieces. */

/** sessions of the pool already claimed: one per template */
export const poolSessions = (items, poolId) => new Set(items.filter((x) => x.tpl && x.quota === poolId).map((x) => x.tpl)).size;
/** minutes of the pool's session still to place in template `tpl` (`minutesOf(item)`: how long a placed piece is); extra minutes are ignored */
export const poolMinutesLeft = (pool, items, tpl, minutesOf) => Math.max(0, pool.minutes - items.filter((x) => x.tpl === tpl && x.quota === pool.id).reduce((sum, x) => sum + minutesOf(x), 0));
/** has this template a session of the pool already */
export const poolHere = (items, poolId, tpl) => items.some((x) => x.tpl === tpl && x.quota === poolId);
