/** Build authored child views and Brian's harness aliases, never station controllers.
 *  bun run tooling/visual/fixture-views.ts [stationsDirectory]
 *  Output under packages/renderer/public/fixture-views is disposable.
 */
import { mkdir, readdir, stat, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { buildStationViewModule } from "../../apps/daemon/src/stations/station-view"

export type FixtureViewRoots = {
  stations: string
  examples: string
  output: string
}
export type FixtureViewPorts = {
  fs: {
    directories(path: string): Promise<readonly string[]>
    fileExists(path: string): Promise<boolean>
    mkdir(path: string): Promise<void>
    write(path: string, source: string): Promise<void>
  }
  compile(viewPath: string): Promise<string>
  output(message: string): void
  error(message: string): void
}
export type FixtureViewResult = {
  built: string[]
  skipped: string[]
  failed: string[]
}
const BRIAN_ALIASES = ["workers", "backlog", "day", "retrospective"] as const

export async function buildFixtureViews(roots: FixtureViewRoots, ports: FixtureViewPorts): Promise<FixtureViewResult> {
  if (roots.stations.length === 0) throw new Error("Supply a nonempty stations directory.")
  let directories: readonly string[]
  try { directories = await ports.fs.directories(roots.stations) }
  catch (error) { throw new Error(`Cannot read stations directory ${roots.stations}: ${error instanceof Error ? error.message : String(error)}`) }
  const builds: { id: string; viewPath: string }[] = []
  for (const id of [...directories].sort()) {
    const viewPath = join(roots.stations, id, "tend.view.tsx")
    if (await ports.fs.fileExists(viewPath)) builds.push({ id, viewPath })
  }
  if (builds.length === 0) throw new Error(`No authored station views found in ${roots.stations}.`)
  const result: FixtureViewResult = { built: [], skipped: [], failed: [] }
  for (const id of BRIAN_ALIASES) {
    const viewPath = join(roots.examples, "brian", "stations", id, "tend.view.tsx")
    if (await ports.fs.fileExists(viewPath)) {
      builds.push({ id: `brian-${id}`, viewPath })
    } else {
      result.skipped.push(`brian-${id}`)
      ports.output(`brian-${id}: no example at ${viewPath}, skipped`)
    }
  }
  await ports.fs.mkdir(roots.output)
  for (const { id, viewPath } of builds) {
    try {
      const source = await ports.compile(viewPath)
      await ports.fs.write(join(roots.output, `${id}.js`), source)
      result.built.push(id)
      ports.output(`${id}: ${source.length} bytes`)
    } catch (error) {
      result.failed.push(id)
      ports.error(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return result
}

export const fixtureViewFileOps: FixtureViewPorts["fs"] = {
  directories: async (path) => {
    const names: string[] = []
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (entry.isDirectory()) names.push(entry.name)
      else if (entry.isSymbolicLink()) {
        try { if ((await stat(join(path, entry.name))).isDirectory()) names.push(entry.name) }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
        }
      }
    }
    return names
  },
  fileExists: async (path) => {
    try { return (await stat(path)).isFile() }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
      throw error
    }
  },
  mkdir: async (path) => { await mkdir(path, { recursive: true }) },
  write: writeFile,
}

if (import.meta.main) {
  const roots: FixtureViewRoots = {
    stations: process.argv[2] ?? join(homedir(), "dev", "ai-sharing", "brian-setup", "tend", "stations"),
    examples: join(import.meta.dir, "../../examples/stations"),
    output: join(import.meta.dir, "../../packages/renderer/public/fixture-views"),
  }
  const ports: FixtureViewPorts = {
    fs: fixtureViewFileOps,
    compile: buildStationViewModule,
    output: console.log,
    error: console.error,
  }
  try {
    const result = await buildFixtureViews(roots, ports)
    if (result.failed.length > 0) process.exitCode = 1
  } catch (error) {
    ports.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
