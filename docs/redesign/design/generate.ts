/** Generate both design canvases and all artboards; optional --out isolates the output. */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
const { values } = parseArgs({ args: Bun.argv.slice(2), options: { out: { type: "string" } } });
const directory = values.out ? resolve(values.out) : import.meta.dir;
mkdirSync(directory, { recursive: true });
process.chdir(directory);
for (const name of ["gen_s1", "gen_s2", "gen_inbox", "gen_board", "gen_explore", "gen_mobile", "gen_links", "gen_s2kit", "gen_options", "gen_brass", "gen_gaps", "gen_plan", "gen"]) {
    const { generate } = await import(`./${name}.ts`);
    generate();
}
