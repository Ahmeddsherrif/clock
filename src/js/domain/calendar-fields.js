/* The Google Calendar details of an event (ported from the calendar console's form helpers).
   Pure rules, no page access: the form, sanitize() and tests can all use them. */
export const GOOGLE_COLORS = ["lavender", "sage", "grape", "flamingo", "banana", "tangerine", "peacock", "graphite", "blueberry", "basil", "tomato"];
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/** "a@x.com, b@y.com" -> ["a@x.com", "b@y.com"] (invalid entries and duplicates dropped, at most 20). */
export const parseGuests = (text) => cleanGuests(String(text || "").split(/[,;\s]+/));
export const cleanGuests = (list) => [...new Set((Array.isArray(list) ? list : []).map((s) => String(s).trim().toLowerCase()).filter((s) => EMAIL.test(s)))].slice(0, 20);
export const cleanGoogleColor = (v) => (GOOGLE_COLORS.includes(v) ? v : "");
