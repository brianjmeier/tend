import { expect, test } from "bun:test"
import { readdirSync, existsSync } from "node:fs"
import { join } from "node:path"
import { buildStationViewModule } from "../../../apps/daemon/src/stations/station-view"

/* A view renders in the browser: each station's view must build with the daemon's own view compiler, so a node import reaching any view fails here, not in the installed app. */
const stations = readdirSync(join(import.meta.dir, "stations")).filter((name) => existsSync(join(import.meta.dir, "stations", name, "tend.view.tsx")))

test("every station here has a view to build", () => {
  expect(stations.length).toBeGreaterThan(0)
})

for (const station of stations) {
  test(`${station}'s view builds for the browser`, async () => {
    const source = await buildStationViewModule(join(import.meta.dir, "stations", station, "tend.view.tsx"))
    expect(source.length).toBeGreaterThan(0)
  }, 60_000)
}
