/** Runs plain script files (Apps Script) in an isolated context and hands back the names a test asks for. */
import { readFileSync } from "node:fs";
import vm from "node:vm";

export function load(files, names, globals = {}) {
  const code = files.map((f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8")).join("\n");
  return vm.runInNewContext(`${code}\n;({ ${names.join(", ")} })`, { ...globals });
}

/** Values made inside the context have their own Array/Object prototypes: copy them before a deep comparison. */
export const plain = (value) => JSON.parse(JSON.stringify(value));
