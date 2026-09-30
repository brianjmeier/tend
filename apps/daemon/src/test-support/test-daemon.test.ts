/**
 * The discovery seam's one entry for tests. Every owner that runs discovery
 * spawns a Bun child per job unless it is handed a worker; a test that
 * imports such an owner straight from its module (and forgets the worker)
 * silently pays that child on every call. So a test reaches those owners
 * only through `test-daemon.ts`, which hands in the in-process worker —
 * except the files named below, which prove the real child on purpose.
 */
import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join, resolve } from "node:path"

const repository = resolve(import.meta.dir, "../../../..")

/** The files that run discovery through the real child, and why. */
const REAL_CHILD: Readonly<Record<string, string>> = {
  "apps/daemon/src/stations/station-discovery-worker.test.ts": "the worker boundary itself: deadline, kill, memory release",
  "apps/daemon/src/stations/station-source-build.test.ts": "the captured build through the real child",
  "apps/daemon/src/test-support/human-request-daemon.ts": "a real daemon process for the restart proof",
  "apps/daemon/src/test-support/credential-redaction-daemon.ts": "a real daemon process whose own state and logs prove credential redaction",
  "apps/daemon/src/test-support/station-discovery-memory-harness.ts": "the real child's memory, measured",
  "apps/daemon/src/test-support/test-daemon.ts": "the factory itself",
  "apps/daemon/src/test-support/test-daemon.test.ts": "this guard, whose reader fixtures name the entries",
}

/** The owners (and their entries) that take a discovery worker. */
const SEAM_MODULE = /(?:^|\/)station-(?:discovery|hosting|load|source-build|source-journal)(?:\.ts)?$/
const SEAM_ENTRIES = new Set([
  "startStationHosting",
  "createStationLoadService",
  "openStationSourceJournal",
  "makeDirectoryFingerprinter",
  "fingerprintStationDirectories",
  "inspectStationDirectories",
  "collectStationTransferSnapshot",
  "collectStationTransferFiles",
  "prepareCapturedStationSource",
  "buildCapturedStationSource",
])

const isTestSource = (path: string) =>
  !path.endsWith(".gate.ts") &&
  (/(?:[._](?:test|spec))\.[cm]?[jt]sx?$/.test(path) || /(?:^|\/)test-support\/[^/]+\.tsx?$/.test(path) || /^tests\/.+\.tsx?$/.test(path))

/** The seam entries `source` imports as values, as `name from module`. */
export const seamImports = (source: string): string[] => {
  const found: string[] = []
  /* `import { a, type B } from "m"` and `const { a } = await import("m")`. */
  const statements = /^import\s+(type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']|\{([^}]*)\}\s*=\s*await\s+import\(\s*["']([^"']+)["']\s*\)/gm
  for (const match of source.matchAll(statements)) {
    const typeOnly = match[1], names = match[2] ?? match[4], module = match[3] ?? match[5]
    if (typeOnly !== undefined || !SEAM_MODULE.test(module!)) continue
    for (const raw of names!.split(",")) {
      const name = raw.trim()
      if (name === "" || name.startsWith("type ")) continue
      const imported = name.split(/\s+as\s+/)[0]!
      if (SEAM_ENTRIES.has(imported)) found.push(`${imported} from ${module}`)
    }
  }
  return found
}

test("the seam reader sees value imports of the entries and nothing else", () => {
  expect(seamImports([
    `import { startStationHosting, type StationHost } from "../stations/station-hosting"`,
    `import type { DiscoveryJobOptions } from "./station-discovery"`,
    `import {\n  collectStationTransferSnapshot as snapshot,\n  discoverStationDirectoriesIn,\n} from "./station-discovery"`,
    `import { prepareCapturedStationSource } from "../../apps/daemon/src/stations/station-source-build"`,
    `import { startStationHosting } from "./somewhere-else"`,
    `  const { fingerprintStationDirectories } = await import("../stations/station-discovery")`,
  ].join("\n"))).toEqual([
    "startStationHosting from ../stations/station-hosting",
    "collectStationTransferSnapshot from ./station-discovery",
    "prepareCapturedStationSource from ../../apps/daemon/src/stations/station-source-build",
    "fingerprintStationDirectories from ../stations/station-discovery",
  ])
})

test("a test reaches the discovery owners only through test-daemon.ts, unless it proves the real child", async () => {
  const offenders: string[] = []
  const glob = new Bun.Glob("{apps,packages,tests,tooling,examples}/**/*.{ts,tsx}")
  for await (const path of glob.scan({ cwd: repository, onlyFiles: true })) {
    if (path.includes("node_modules/") || !isTestSource(path) || REAL_CHILD[path] !== undefined) continue
    for (const entry of seamImports(await readFile(join(repository, path), "utf8"))) offenders.push(`${path}: ${entry}`)
  }
  expect(offenders).toEqual([])
  for (const path of Object.keys(REAL_CHILD)) {
    expect(await Bun.file(join(repository, path)).exists()).toBe(true)
  }
})
