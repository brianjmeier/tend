import { expect, test } from "bun:test"
import { lstat, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadStationSources } from "./load"

test("the loader collects canonical station sources, directory links and TS libs, excluding tests and node_modules", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-rules-"))
  try {
    const station = "examples/stations/owner/stations/fixture"
    const lib = "examples/stations/owner/lib"
    await mkdir(join(root, station, "node_modules"), { recursive: true })
    await mkdir(join(root, lib), { recursive: true })
    await writeFile(join(root, station, "rules.ts"), "export const rule = 1")
    await writeFile(join(root, station, "view.tsx"), "export const view = <div />")
    await writeFile(join(root, station, "facts.ts"), "export const FACTS = {} as const")
    await writeFile(join(root, station, "rules.test.ts"), "throw new Error()")
    await writeFile(join(root, station, "node_modules", "ignored.ts"), "throw new Error()")
    await writeFile(join(root, lib, "shared.ts"), "export const shared = 1")
    await symlink("../../lib", join(root, station, "lib"))
    const loaded = await loadStationSources(root, station)
    expect(loaded.sources.map(({ path }) => path)).toEqual([`${lib}/shared.ts`, `${station}/facts.ts`, `${station}/rules.ts`, `${station}/view.tsx`])
    expect(loaded.entries).toEqual([`${station}/facts.ts`, `${station}/rules.ts`, `${station}/view.tsx`])
    expect(loaded.links).toEqual([{ from: `${station}/lib`, to: lib }])
    expect(loaded.libs.some(({ path }) => path.endsWith("/lib.es2022.d.ts"))).toBe(true)
    expect((await lstat(join(root, station, "lib"))).isSymbolicLink()).toBe(true)
    await expect(loadStationSources(root, "examples/stations/missing")).rejects.toThrow("No station sources")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
