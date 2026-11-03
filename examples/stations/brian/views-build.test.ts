import { expect, test } from "bun:test"
import { readdirSync, existsSync } from "node:fs"
import { join } from "node:path"
import { buildStationViewModule } from "../../../apps/daemon/src/stations/station-view"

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

const sheetOf = (source: string): string => JSON.parse(/replaceSync\((".*")\)\n/.exec(source)![1]!)
const builtSheet = async (station: string): Promise<string> =>
  sheetOf(await buildStationViewModule(join(import.meta.dir, "stations", station, "tend.view.tsx")))

test("safety's sheet carries none of the PRs engine's container classes", async () => {
  expect(await builtSheet("safety")).not.toMatch(/\/prs\\:/)
}, 60_000)

test("every other station's sheet is free of the PRs station's container classes", async () => {
  for (const station of stations.filter((name) => name !== "fixers" && name !== "reviewers")) expect(await builtSheet(station)).not.toMatch(/\/prs\\:/)
}, 120_000)

test("the PRs sheet holds the classes its view reaches through lib/pr-station", async () => {
  const sheet = await builtSheet("fixers")
  expect(sheet).toContain("\\@container\\/prs")
  expect(sheet).toContain("\\@max-\\[1100px\\]\\/prs\\:hidden")
}, 60_000)
