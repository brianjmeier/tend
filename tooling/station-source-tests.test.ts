import { existsSync } from "node:fs"
import { join } from "node:path"
import { Glob } from "bun"
import { expect, test } from "bun:test"

import { STATION_SOURCE_TESTS } from "../examples/stations/brian/stations/upkeep/skill"

const REPO = join(import.meta.dir, "..")

test("every station-source test the uplifter skill names exists", () => {
  for (const path of STATION_SOURCE_TESTS) expect(existsSync(join(REPO, path))).toBe(true)
})

test("every test outside examples/ that imports station source is among the uplifter skill's station gates", async () => {
  const importers: string[] = []
  for (const root of ["tooling", "packages"]) {
    for await (const path of new Glob("**/*.test.{ts,tsx}").scan({ cwd: join(REPO, root) })) {
      if (path.includes("node_modules/")) continue
      const text = await Bun.file(join(REPO, root, path)).text()
      if (/from\s+["'][./]*examples\/stations\//.test(text)) importers.push(`${root}/${path}`)
    }
  }
  expect(importers).toContain("tooling/station-source-tests.test.ts")
  expect(importers.filter((path) => !STATION_SOURCE_TESTS.some((gate) => path === gate || path.startsWith(`${gate}/`)))).toEqual([])
})
