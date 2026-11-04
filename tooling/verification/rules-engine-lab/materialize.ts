import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { basename, join, resolve, sep } from "node:path"
import { collectStationTransferSnapshotInProcess } from "../../../apps/daemon/src/stations/station-discovery"

export const repo = resolve(import.meta.dir, "../../..")
export const stations = ["fixers", "backlog", "workers", "pantry", "retrospective"] as const
const source = join(repo, "examples/stations/brian")
const HERE = import.meta.dir
const included = (path: string): boolean => {
  const parts = path.split(sep)
  const name = basename(path)
  return !parts.some((part) => ["node_modules", ".git", ".cache"].includes(part)) &&
    !name.endsWith(".test.ts") && !name.endsWith(".test.tsx") && name !== "test-dom.ts" && name !== ".DS_Store"
}
const entry = (station: typeof stations[number]): string => {
  const prelude = `import { labProfile, labIo, labEnvironment, labNewId } from "./station-ports"\nimport values from "tend/settings"\nconst profile = labProfile()\n`
  switch (station) {
    case "fixers": return `${prelude}import { createPrsStation } from "./lib/pr-station/station"\nimport { FIXERS } from "./lib/pr-station/side"\nimport { settingsOf } from "./lib/prs-settings"\nexport default createPrsStation(FIXERS, profile, { ...settingsOf("fixers", labEnvironment, profile.identity.login, profile.repositories.catalog, profile.models.guided, null), leadLadder: "workers", firstLine: null }, { now: labIo.clock.now, environment: labEnvironment, sleep: labIo.wait, random: Math.random, newId: labNewId })\n`
    case "backlog": return `${prelude}import { createBacklogStation } from "./station"\nimport { settingsOf } from "./settings"\nexport default createBacklogStation(profile, settingsOf(labEnvironment, profile.repositories.catalog), { now: labIo.clock.now, environment: labEnvironment })\n`
    case "workers": return `${prelude}import { createWorkersStation } from "./station"\nexport default createWorkersStation(profile, { clock: labIo.clock, wait: labIo.wait, processes: labIo.processes, newId: labNewId, fetch: labIo.fetch, environment: labEnvironment })\n`
    case "pantry": return `${prelude}import { defineStation } from "tend"\nimport { createPantryStation } from "./station"\nimport { pantrySettingsOf } from "./settings"\nconst pantry = createPantryStation(pantrySettingsOf(values), { now: labIo.clock.now, newId: labNewId, environment: labEnvironment, commands: profile.execution.commands })\nexport default defineStation({ ...pantry, carries: [], machine: profile.execution.machine(false) })\n`
    case "retrospective": return `${prelude}import { createRetrospectiveStation } from "./station"\nimport { settingsOf } from "./settings"\nexport default createRetrospectiveStation(profile, settingsOf(labEnvironment, profile.repositories.catalog), { now: labIo.clock.now, environment: labEnvironment })\n`
  }
}
export const verifyStationTransfers = async (root: string): Promise<readonly { station: string; files: number; fingerprint: string }[]> => {
  const checked = []
  for (const station of stations) {
    const source = await collectStationTransferSnapshotInProcess(join(root, "stations", station))
    checked.push({ station, files: source.files.length, fingerprint: source.fingerprint.whole })
  }
  return checked
}
export const verifyStationFactories = async (root: string, environment: Record<string, string>, bun: string): Promise<{ expectedTerminal: string; stations: { station: string; terminal: string; agent: string | null }[]; node: { station: string; terminal: string; fingerprint: string; files: string[] } }> => {
  const child = Bun.spawn([bun, "run", join(HERE, "factory-preflight.ts"), root], { cwd: repo, env: environment, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (code !== 0) throw new Error(`Private station factory preflight refused: ${error}`)
  return JSON.parse(output.trim())
}
export const materializeStations = async (root: string): Promise<void> => {
  const target = join(root, "stations")
  await mkdir(target, { recursive: true })
  const ports = await readFile(join(HERE, "station-ports.ts"), "utf8")
  const rewritten = ports.replaceAll('"../../../examples/stations/brian/lib/', '"./lib/')
    .replace('"../../../tests/acceptance/terminal"', '"./terminal"')
  for (const station of stations) {
    const directory = join(target, station)
    await cp(join(source, "stations", station), directory, { recursive: true, dereference: true, filter: included })
    await writeFile(join(directory, "station-ports.ts"), rewritten)
    await cp(join(HERE, "owned-git.ts"), join(directory, "owned-git.ts"))
    await cp(join(HERE, "private-renderer-fetch.ts"), join(directory, "private-renderer-fetch.ts"))
    await cp(join(repo, "tests/acceptance/terminal.ts"), join(directory, "terminal.ts"))
    await cp(join(repo, "tests/acceptance/private-process.ts"), join(directory, "private-process.ts"))
    for (const dependency of ["private-fixture-admission.ts", "private-fixture-lease.ts", "private-fixture-lease-owner.ts", "private-fixture-preload.ts"]) await cp(join(repo, "tests/acceptance", dependency), join(directory, dependency))
    await mkdir(join(directory, "fixtures"), { recursive: true })
    await cp(join(repo, "tests/acceptance/fixtures/events.ts"), join(directory, "fixtures/events.ts"))
    await writeFile(join(directory, "tend.station.ts"), entry(station))
    if (station === "workers") await writeFile(join(directory, "settings.json"), JSON.stringify({ machine: "local", repositories: ["fixture-org/fixture-repo"], login: "fixture-dev", gcloudAuth: false, tunnels: false, pantry: false }))
    if (station === "pantry") await writeFile(join(directory, "settings.json"), JSON.stringify({ machine: "fixture-devbox", setupRoot: "fixture-setup", carryRequestsTo: "workers" }))
  }
  await mkdir(join(root, "program"), { recursive: true })
  await cp(join(repo, "tests/acceptance/agents/fake-pi"), join(root, "program/fake-pi"))
  await cp(join(repo, "tests/acceptance/agents/fake-pi.ts"), join(root, "program/fake-pi.ts"))
  for (const dependency of ["private-fixture-lease.ts", "private-fixture-lease-owner.ts"]) await cp(join(repo, "tests/acceptance", dependency), join(root, "program", dependency))
  await cp(join(repo, "tests/acceptance/private-fixture-preload.ts"), join(root, "program/lease.ts"))
  for (const file of ["lease-heartbeat.ts", "lease-grandchild.ts"]) await cp(join(HERE, file), join(root, "program", file))
  await writeFile(join(root, "program/lease-runtime"), '#!/bin/sh\nexec "$TEND_FIXTURE_BUN" --preload="$(dirname "$0")/lease.ts" "$@"\n', { mode: 0o700 })
  const response = join(root, "program/scripted-pi-response.json")
  if (await Bun.file(response).exists()) {
    await cp(join(HERE, "scripted-pi.ts"), join(root, "program/scripted-pi.ts"))
    await writeFile(join(root, "program/scripted-pi"), '#!/bin/sh\nexec "${TEND_FAKE_PI_RUNTIME:-bun}" "$(dirname "$0")/scripted-pi.ts" "$@"\n', { mode: 0o700 })
  }
}
