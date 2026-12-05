/* "gym 6pm 1h" -> { name: "gym", time: "18:00", duration: 60 }. A time needs am/pm or a colon; no duration means an alarm. */
export function parseQuick(text) {
  let s = ` ${text} `, time = "", duration = 0;
  s = s.replace(/\s(?:for\s+)?(?:(\d+(?:\.\d+)?)\s?(?:hours?|hrs?|h))(?:\s?(\d+)\s?(?:minutes?|mins?|m)?)?(?=\s)/i, (_, h, m) => { duration = Math.round(Number(h) * 60 + Number(m || 0)); return ""; });
  if (!duration) s = s.replace(/\s(?:for\s+)?(\d+)\s?(?:minutes?|mins?|m)(?=\s)/i, (_, m) => { duration = Number(m); return ""; });
  s = s.replace(/\s(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s?(am|pm|a|p)(?=\s)|\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s)/i, (all, h, m, ap, h24, m24) => {
    if (ap && (Number(h) < 1 || Number(h) > 12)) return all;
    const hh = ap ? (Number(h) % 12) + (ap[0].toLowerCase() === "p" ? 12 : 0) : Number(h24);
    time = `${String(hh).padStart(2, "0")}:${ap ? m || "00" : m24}`; return "";
  });
  return { name: s.trim().replace(/\s+/g, " "), time, duration };
}
