import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { loadStationSources } from "./load"
import { lintStationRules } from "./lint"

test("the authoring recipe's PR rules are accepted by the purity lint", async () => {
  const root = resolve(import.meta.dir, "../..")
  const recipe = await readFile(resolve(root, "examples/stations/brian/lib/rules-engine/README.md"), "utf8")
  const example = recipe.match(/```ts\n([\s\S]*?)\n```/)
  if (example === null) throw new Error("The authoring recipe needs a TypeScript example")
  const path = "examples/stations/brian/stations/fixers/recipe.ts"
  const loaded = await loadStationSources(root, "examples/stations/brian/stations/fixers")
  const input = { ...loaded, sources: [...loaded.sources, { path, text: example[1]! }], entries: [path] }
  expect(lintStationRules(input)).toEqual([])
})
