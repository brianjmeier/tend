import { expect, test } from "bun:test"
import { readdir, readFile } from "node:fs/promises"
import { basename, join } from "node:path"

const STARTS = "Bun.spawn([process.execPath, MAIN"
const CALL_LINES = 6

test("every tracer names the environment of the daemon it starts, so none starts one that would ask the person's login shell", async () => {
  const names = (await readdir(import.meta.dir)).filter((name) => name.endsWith(".ts") && name !== basename(import.meta.path))
  const starts = (await Promise.all(names.map(async (name) => {
    const lines = (await readFile(join(import.meta.dir, name), "utf8")).split("\n")
    return lines.flatMap((line, at) => (line.includes(STARTS) ? [{ name, call: lines.slice(at, at + CALL_LINES).join("\n") }] : []))
  }))).flat()

  expect(starts.length).toBeGreaterThan(20)
  expect(starts.filter(({ call }) => !call.includes("env: ")).map(({ name }) => name)).toEqual([])
})
