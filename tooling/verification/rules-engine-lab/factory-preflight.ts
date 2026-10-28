import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { buildStationSourceInProcess, loadStationBundle } from "../../../apps/daemon/src/stations/station-build"
import { collectStationTransferSnapshotInProcess } from "../../../apps/daemon/src/stations/station-discovery"
import { testIds } from "../../../apps/daemon/src/test-support/ids"
import { realTimers } from "../../../packages/protocol/src/timers"
import { acceptanceTerminal } from "../../../tests/acceptance/terminal"
import { stations } from "./materialize"

const root = Bun.argv[2]
if (root === undefined) throw new Error("Name the private lab root before checking station factories.")
const expectedTerminal = acceptanceTerminal({ home: join(root, "children") }).id
const expectedProgram = join(root, "program", existsSync(join(root, "program/scripted-pi-response.json")) ? "scripted-pi" : "fake-pi")
const environment = Object.freeze(Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
))
const newId = testIds(0)
const bundles = join(root, "tmp/factory-preflight")
await mkdir(bundles, { recursive: true, mode: 0o700 })
const checked: { station: string; terminal: string; agent: string | null }[] = []
const verify = (station: string, machine: Awaited<ReturnType<typeof loadStationBundle>>["machine"], withAgent: boolean): void => {
  if (machine.transport !== "local" || "host" in machine || machine.terminal.id !== expectedTerminal) throw new Error(`${station} would use a machine outside this lab's exact private terminal namespace.`)
  if (machine.terminal.attach("private-preflight").argv.length !== 0) throw new Error(`${station} would attach outside this lab's private terminal.`)
  if (withAgent) {
    if (machine.agent?.id !== "pi" || machine.agent.command({ stateDir: join(root, "tmp/preflight-agent"), files: Object.fromEntries(Object.keys(machine.agent.files ?? {}).map((name) => [name, join(root, "tmp/preflight-agent", name)])), newId, environment }).executable !== expectedProgram) throw new Error(`${station} would launch a non-fixture agent program.`)
  } else if (machine.agent !== undefined) throw new Error(`${station} would launch an agent in an agent-free node.`)
}
for (const station of stations) {
  const bundle = join(bundles, `${station}.mjs`)
  await writeFile(bundle, await buildStationSourceInProcess(join(root, "stations", station, "tend.station.ts")), { mode: 0o600 })
  const config = await loadStationBundle({ bundlePath: bundle, timers: realTimers })
  if (config.id !== station) throw new Error(`${station} produced a different station identity.`)
  verify(station, config.machine, station !== "pantry")
  checked.push({ station, terminal: config.machine.terminal.id, agent: config.machine.agent?.id ?? null })
}
const { labProfile } = await import(join(root, "stations/workers/station-ports.ts"))
const { writeNodeTree } = await import(join(root, "stations/workers/workflows/workflow-node-tree.ts"))
const nodeDirectory = join(root, "tmp/factory-preflight/node")
writeNodeTree(nodeDirectory, { stationId: "wf-private-preflight", title: "Private preflight", home: "workers" }, labProfile().execution.authoring)
const snapshot = await collectStationTransferSnapshotInProcess(nodeDirectory)
const paths = snapshot.files.map((file) => file.path)
if (JSON.stringify(paths) !== JSON.stringify(["fixtures/events.ts", "private-fixture-admission.ts", "private-fixture-lease-owner.ts", "private-fixture-lease.ts", "private-fixture-preload.ts", "private-process.ts", "tend.station.ts", "terminal.ts"])) throw new Error("Private workflow node source is incomplete or escaped its tree.")
for (const file of ["terminal.ts", "private-process.ts", "private-fixture-admission.ts", "private-fixture-lease.ts", "private-fixture-lease-owner.ts", "private-fixture-preload.ts", "fixtures/events.ts"]) {
  const original = await readFile(join(root, "stations/workers", file))
  const copied = await readFile(join(nodeDirectory, file))
  if (!original.equals(copied)) throw new Error(`Private workflow node did not carry its owner's ${file}.`)
}
const nodeBundle = join(bundles, "node.mjs")
await writeFile(nodeBundle, await buildStationSourceInProcess(join(nodeDirectory, "tend.station.ts")), { mode: 0o600 })
const node = await loadStationBundle({ bundlePath: nodeBundle, timers: realTimers })
verify("generated workflow node", node.machine, false)
console.log(JSON.stringify({ expectedTerminal, stations: checked, node: { station: node.id, terminal: node.machine.terminal.id, fingerprint: snapshot.fingerprint.whole, files: paths } }))
