import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildStationViewModule } from "../../apps/daemon/src/stations/station-view"
import { buildFixtureViews, fixtureViewFileOps, type FixtureViewPorts, type FixtureViewRoots } from "./fixture-views"

const fixture = () => {
  const roots: FixtureViewRoots = { stations: "/source/stations", examples: "/source/examples", output: "/artifacts" }
  const directories = new Map<string, readonly string[]>([[roots.stations, []]])
  const files = new Map<string, string>()
  const output: string[] = []
  const errors: string[] = []
  const ports: FixtureViewPorts = {
    fs: {
      directories: async (path) => {
        const children = directories.get(path)
        if (children === undefined) throw new Error(`ENOENT: ${path}`)
        return children
      },
      fileExists: async (path) => files.has(path),
      mkdir: async (path) => { directories.set(path, []) },
      write: async (path, source) => { files.set(path, source) },
    },
    compile: async (path) => {
      const source = files.get(path)
      if (source === undefined) throw new Error(`No view source at ${path}`)
      return `compiled:${source}`
    },
    output: (message) => { output.push(message) },
    error: (message) => { errors.push(message) },
  }
  return { roots, directories, files, ports, output, errors }
}

test("builds the authored child views present in the supplied root, not a fixed station inventory", async () => {
  const { roots, directories, files, ports } = fixture()
  directories.set(roots.stations, ["zebra", "controller-only", "custom"])
  files.set(join(roots.stations, "zebra", "tend.view.tsx"), "zebra view")
  files.set(join(roots.stations, "custom", "tend.view.tsx"), "custom view")
  files.set(join(roots.stations, "controller-only", "tend.station.ts"), "throw new Error('never evaluate controllers')")
  const result = await buildFixtureViews(roots, ports)
  expect(result.built).toEqual(["custom", "zebra"])
  expect(result.failed).toEqual([])
  expect(files.get(join(roots.output, "custom.js"))).toBe("compiled:custom view")
  expect(files.get(join(roots.output, "zebra.js"))).toBe("compiled:zebra view")
  expect(files.has(join(roots.output, "controller-only.js"))).toBe(false)
})

test("retains Brian's authored harness aliases beside the discovered setup views", async () => {
  const { roots, directories, files, ports } = fixture()
  directories.set(roots.stations, ["planner"])
  files.set(join(roots.stations, "planner", "tend.view.tsx"), "setup planner")
  for (const id of ["workers", "backlog", "retrospective", "pantry", "upkeep"]) {
    files.set(join(roots.examples, "brian", "stations", id, "tend.view.tsx"), `${id} example`)
  }
  const result = await buildFixtureViews(roots, ports)
  expect(result).toEqual({ built: ["planner", "brian-workers", "brian-backlog", "brian-retrospective", "brian-pantry", "brian-upkeep"], skipped: [], failed: [] })
  expect(files.get(join(roots.output, "planner.js"))).toBe("compiled:setup planner")
  expect(files.get(join(roots.output, "brian-backlog.js"))).toBe("compiled:backlog example")
})

test("reports absent example aliases as skipped without failing valid primary views", async () => {
  const { roots, directories, files, ports, output } = fixture()
  directories.set(roots.stations, ["one"])
  files.set(join(roots.stations, "one", "tend.view.tsx"), "one view")
  const result = await buildFixtureViews(roots, ports)
  expect(result.built).toEqual(["one"])
  expect(result.failed).toEqual([])
  expect(result.skipped).toEqual(["brian-workers", "brian-backlog", "brian-retrospective", "brian-pantry", "brian-upkeep"])
  expect(output.join("\n")).toContain("brian-backlog: no example")
  expect(output.join("\n")).toContain("skipped")
})

test("refuses an explicit missing stations root instead of falling back to examples", async () => {
  const { roots, ports } = fixture()
  await expect(buildFixtureViews({ ...roots, stations: "/missing/stations" }, ports)).rejects.toThrow("Cannot read stations directory /missing/stations")
})

test("refuses an empty stations argument", async () => {
  const { roots, ports } = fixture()
  await expect(buildFixtureViews({ ...roots, stations: "" }, ports)).rejects.toThrow("Supply a nonempty stations directory")
})

test("refuses a root with no authored views even when Brian's aliases are available", async () => {
  const { roots, files, ports } = fixture()
  files.set(join(roots.examples, "brian", "stations", "workers", "tend.view.tsx"), "example workers")
  await expect(buildFixtureViews(roots, ports)).rejects.toThrow(`No authored station views found in ${roots.stations}`)
})

test("a present compiler failure is failed, never skipped, while other views still build", async () => {
  const { roots, directories, files, ports, errors } = fixture()
  directories.set(roots.stations, ["broken", "healthy"])
  files.set(join(roots.stations, "broken", "tend.view.tsx"), "invalid view")
  files.set(join(roots.stations, "healthy", "tend.view.tsx"), "healthy view")
  const compiler = ports.compile
  const result = await buildFixtureViews(roots, { ...ports, compile: async (path) => {
    if (path === join(roots.stations, "broken", "tend.view.tsx")) throw new Error("Compiler refused the view")
    return compiler(path)
  } })
  expect(result.failed).toEqual(["broken"])
  expect(result.skipped).not.toContain("broken")
  expect(result.built).toEqual(["healthy"])
  expect(files.has(join(roots.output, "broken.js"))).toBe(false)
  expect(files.get(join(roots.output, "healthy.js"))).toBe("compiled:healthy view")
  expect(errors).toEqual(["broken: Compiler refused the view"])
})

test("the real adapters include linked view directories, never evaluate controllers and refuse a broken alias", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-fixture-views-"))
  try {
    const { ports, errors } = fixture()
    const roots: FixtureViewRoots = { stations: join(directory, "stations"), examples: join(directory, "examples"), output: join(directory, "output") }
    const primary = join(roots.stations, "custom", "tend.view.tsx")
    const alias = join(roots.examples, "brian", "stations", "backlog", "tend.view.tsx")
    await mkdir(join(roots.stations, "custom"), { recursive: true })
    await mkdir(join(roots.examples, "brian", "stations", "backlog"), { recursive: true })
    await writeFile(primary, 'export default function View() { return <div>isolated authored view</div> }')
    await writeFile(join(roots.stations, "custom", "tend.station.ts"), 'throw new Error("The controller must not be evaluated")')
    await writeFile(alias, 'export default function Broken( {')
    await writeFile(join(roots.stations, "README.md"), "not a station directory")
    await symlink("custom", join(roots.stations, "linked"), "dir")
    const result = await buildFixtureViews(roots, { ...ports, fs: fixtureViewFileOps, compile: buildStationViewModule })
    expect(result.built).toEqual(["custom", "linked"])
    expect(await readFile(join(roots.output, "custom.js"), "utf8")).toContain("isolated authored view")
    expect(await readFile(join(roots.output, "linked.js"), "utf8")).toContain("isolated authored view")
    expect(result.failed).toEqual(["brian-backlog"])
    expect(result.skipped).not.toContain("brian-backlog")
    expect(await fixtureViewFileOps.fileExists(join(roots.output, "brian-backlog.js"))).toBe(false)
    expect(errors.join("\n")).toContain("brian-backlog: station view build failed")
  } finally { await rm(directory, { recursive: true, force: true }) }
})
