import { afterAll, expect, test } from "bun:test"
import { existsSync, readdirSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createDaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { messageOf } from "../../../packages/protocol/src/errors"
import { buildStationBundle } from "../../../apps/daemon/src/stations/station-build"

/* A controller builds against the `tend/kit` the daemon serves, not the whole kit source a unit test resolves: each station here must build and evaluate through the daemon's own station build, so an import the installed daemon refuses fails here, not at activation. */
const stationsRoot = join(import.meta.dir, "stations")
const stations = readdirSync(stationsRoot).filter((name) => existsSync(join(stationsRoot, name, "tend.station.ts")))

const runtime = createDaemonRuntime()
const stateDirectory = await mkdtemp(join(tmpdir(), "tend-example-controllers-"))
afterAll(async () => {
  await runtime.dispose()
  await rm(stateDirectory, { recursive: true, force: true })
})

const builds = new Map(stations.map((station) => [
  station,
  buildStationBundle({ runtime, entryPath: join(stationsRoot, station, "tend.station.ts"), directoryName: station, stateDirectory }).then(
    (bundle) => ({ station, id: bundle.config.id, refusal: null }),
    (error: unknown) => ({ station, id: null, refusal: messageOf(error) }),
  ),
]))

test("every station here has a controller to build", () => {
  expect(stations.length).toBeGreaterThan(0)
})

for (const station of stations) {
  test(`${station}'s controller builds in the daemon`, async () => {
    expect(await builds.get(station)).toEqual({ station, id: station, refusal: null })
  }, 60_000)
}
