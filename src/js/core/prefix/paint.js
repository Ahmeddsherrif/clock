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
