import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { packagedStationTypesDirectory } from "../../apps/daemon/src/stations/install-station-types-plan"
import { writePackagedStationTypes } from "./packaged-station-types"

test("the build packs the served SDK and runtime types, Bun's included, where the daemon reads them, stamped with the build", async () => {
  const stationSources = await mkdtemp(join(tmpdir(), "tend-station-sources-"))
  try {
    await writePackagedStationTypes(stationSources, "0.0.1-alpha.200+0123456789ab")

    const packaged = packagedStationTypesDirectory(join(stationSources, "native"))
    expect(await readFile(join(packaged, "types", ".installed-by"), "utf8")).toBe("0.0.1-alpha.200+0123456789ab")
    expect((await stat(join(packaged, "types", "vendor", "bun", "index.d.ts"))).isFile()).toBe(true)
    expect((await stat(join(packaged, "types", "modules", "packages", "tend", "src", "index.d.ts"))).isFile()).toBe(true)
    expect(JSON.parse(await readFile(join(packaged, "tsconfig.json"), "utf8")).compilerOptions.types).toEqual(["node", "bun"])
  } finally {
    await rm(stationSources, { recursive: true, force: true })
  }
}, 120_000)
