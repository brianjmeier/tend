import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

export type DayClockBaseline = { day: unknown; wrapUp: unknown }

export async function prepareDayClockBaseline(directory: string, original: DayClockBaseline) {
  const baselineFile = join(directory, "qa-clock-baseline.json")
  const baseline = { day: original.day, wrapUp: original.wrapUp }
  assert.ok(baseline.day && typeof baseline.day === "object")
  assert.ok(baseline.wrapUp && typeof baseline.wrapUp === "object")
  if (await Bun.file(baselineFile).exists()) {
    assert.deepEqual(JSON.parse(await readFile(baselineFile, "utf8")), baseline, "The immutable Day clock baseline cannot be replaced by a later draw")
  } else {
    await writeFile(baselineFile, JSON.stringify(baseline, null, 2) + "\n")
  }
  const entryFile = join(directory, "tend.station.ts")
  const entry = await readFile(entryFile, "utf8")
  if (entry.includes('import clockBaseline from "./qa-clock-baseline.json";')) return
  assert.ok(entry.includes("const baseline = structuredClone(initial);"), "The owned Day fixture baseline declaration is absent")
  const next = 'import clockBaseline from "./qa-clock-baseline.json";\n' + entry.replace("const baseline = structuredClone(initial);", "const baseline = structuredClone(clockBaseline);")
  new Bun.Transpiler({ loader: "ts" }).transformSync(next)
  await writeFile(entryFile, next)
}
