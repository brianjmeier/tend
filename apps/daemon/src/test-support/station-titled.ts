import { lstat, readdir, readlink, stat } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"

import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { StationRecord } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { inspectTestDirectories } from "./test-daemon"

export type TitledWorld = {
  readonly writer: StateWriter
  readonly stationsRoot: string
  readonly runtime: DaemonRuntime
}

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false)

const filesOf = async (directory: string, root: string = directory): Promise<string[]> => {
  const lines: string[] = []
  const entries = (await readdir(directory, { withFileTypes: true })).sort((left, right) => left.name.localeCompare(right.name))
  for (const entry of entries) {
    const path = join(directory, entry.name)
    const name = relative(root, path)
    if (entry.isSymbolicLink()) {
      const target = resolve(dirname(path), await readlink(path))
      lines.push(`${name} -> ${target}${await exists(target) ? "" : " (missing)"}`)
    } else if (entry.isDirectory()) {
      if (entry.name !== "node_modules") lines.push(...await filesOf(path, root))
    } else {
      lines.push(`${name} (${(await lstat(path)).size} bytes)`)
    }
  }
  return lines
}

const sourceOf = async (world: TitledWorld): Promise<string[]> => {
  const directories = (await readdir(world.stationsRoot, { withFileTypes: true }))
    .filter(entry => entry.isDirectory())
    .map(entry => join(world.stationsRoot, entry.name))
    .sort()
  const fingerprints = await inspectTestDirectories(directories, world.runtime).then(
    results => results.map(result => result.ok ? `fingerprint ${result.value.whole}` : `discovery failed: ${result.message}`),
    (error: unknown) => directories.map(() => `fingerprint unavailable: ${String(error)}`),
  )
  const sections: string[] = []
  for (const [index, directory] of directories.entries()) {
    sections.push(`${relative(world.stationsRoot, directory)}/: ${fingerprints[index]}`, ...(await filesOf(directory)).map(line => `  ${line}`))
  }
  return sections
}

const recordOf = (station: StationRecord): string[] => [
  `"${station.id}" is titled "${station.title}"`,
  ...station.conditions.map(condition => `  ${condition.kind}: ${condition.detail}`),
]

export const expectFirstTitled = async (world: TitledWorld, title: string): Promise<void> => {
  const stations = world.writer.current().stations
  const first = stations[0]
  if (first?.title === title) return
  const heading = first === undefined
    ? `No station is published, not one titled "${title}".`
    : `"${first.id}" is titled "${first.title}", not "${title}".`
  throw new Error([
    heading,
    "Stations:",
    ...stations.flatMap(recordOf),
    "Source:",
    ...await sourceOf(world),
  ].join("\n"))
}
