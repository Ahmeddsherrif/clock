/* Showing a prefixed name: the prefix as a tag in the category colour (the --c of the nearest event element), then the rest. */
import { splitPrefix } from "./format.js";

/** puts the name into el. The tag is a <b> and tag + rest sit in ONE <bdi> wrapper: the pills style every nested span, and their line-clamp
    (display: -webkit-box) turns each child into its own block, which put the prefix on a line of its own and cut the name off. */
export function paintName(el, name) {
  el.textContent = "";
  const { pre, rest, tag } = splitPrefix(name);
  if (!pre) { el.textContent = name; return; }
  const t = document.createElement("b"); t.className = "evPrefix"; t.textContent = tag; t.title = tag;
  const all = document.createElement("bdi");
  all.append(t, document.createTextNode(rest ? " " + rest : ""));
  el.append(all);
}

/* ---- the same prefixed name for SVG labels (place pills on the dial) ----
   One description of the name, "runs", feeds both the measuring and the painting, so any kind that draws its label in SVG
   gets the event look (bold tag in the item colour, then the name) without its own copy of the rules. */

/** [{ text, prefix? }]: the prefix tag whole, then the rest. Only the rest is shortened ("…"), so the tag is never cut or split. */
export function nameRuns(name, maxChars = Infinity) {
  const { pre, rest, tag } = splitPrefix(name);
  const cut = (t, n) => (t.length > n ? t.slice(0, Math.max(1, n - 1)) + "…" : t);
  if (!pre) return [{ text: cut(String(name || ""), maxChars) }];
  return rest ? [{ text: tag, prefix: true }, { text: " " + cut(rest, Math.max(8, maxChars - tag.length)) }] : [{ text: tag, prefix: true }];
}

let measureCtx;
/** width of the runs in the label's own units: measured at 10x, as the dial's labels are, prefix in its bold weight */
export function measureRuns(runs, size, family, weight = 600) {
  const c = measureCtx || (measureCtx = document.createElement("canvas").getContext("2d"));
  return runs.reduce((w, r) => { c.font = `${r.prefix ? 800 : weight} ${size * 10}px ${family}`; return w + c.measureText(r.text).width / 10; }, 0);
}

/** fills an SVG <text> with the runs: the tag is a tspan with the event prefix look in `color` */
export function paintRuns(textEl, runs, color) {
  textEl.textContent = ""; textEl.style.whiteSpace = "pre";
  runs.forEach((r) => {
    const t = document.createElementNS("http://www.w3.org/2000/svg", "tspan"); t.textContent = r.text;
    if (r.prefix) { t.setAttribute("class", "evPrefix"); t.style.fill = color; }
    textEl.append(t);
  });
}
