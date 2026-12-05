import { mkEl } from "../core/utils.js";

/* Priority is two flags, urgent and important, on every event (scheduled or not). These are the four groups they make. */
export const PRI_GROUPS = [
  { key: "ui", title: "Urgent & important", color: "#ff5d5d" },
  { key: "i", title: "Important", color: "#7b9cff" },
  { key: "u", title: "Urgent", color: "#ffa94d" },
  { key: "", title: "No priority", color: "#6b7280" },
];
export const priKey = (x) => (x && x.urg && x.imp ? "ui" : x && x.imp ? "i" : x && x.urg ? "u" : "");
export const priRank = (x) => PRI_GROUPS.findIndex((g) => g.key === priKey(x));
/* small tags for a row or chip: words in a list row, just dots on a floating chip. Returns null when there is no priority. */
export function priTags(x, compact = false) {
  const k = priKey(x); if (!k) return null;
  const box = mkEl("span", "priTags" + (compact ? " compact" : ""));
  if (x.urg) { const t = mkEl("span", "priTag u"); t.textContent = compact ? "" : "Urgent"; t.title = "Urgent"; box.append(t); }
  if (x.imp) { const t = mkEl("span", "priTag i"); t.textContent = compact ? "" : "Important"; t.title = "Important"; box.append(t); }
  return box;
}
