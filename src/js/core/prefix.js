/* Prefix: "[Vodafone] test" - an optional prefix in front of an event name, with its own colour and its own input box.
   One import for the whole app; the parts live in core/prefix/:
     format.js  how a name is split and joined (and the Settings > Prefix style)      paint.js   showing the coloured tag
     fields.js  the prefix + name boxes (forms and in-place rename)                   sticky.js  the prefix that stays for the next event
     grip.js    the drag / fold handle between the two boxes */
import { installPrefixGrip } from "./prefix/grip.js";
export * from "./prefix/format.js";
export * from "./prefix/paint.js";
export * from "./prefix/fields.js";
export * from "./prefix/sticky.js";
if (typeof document !== "undefined") installPrefixGrip();
