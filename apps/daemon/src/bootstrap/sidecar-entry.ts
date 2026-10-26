import {
  STATION_DISCOVERY_WORKER_FLAG,
  SIDECAR_ENTRY_SYMBOL_KEY,
} from "../stations/station-discovery-worker-protocol"
import { CLI_MODE_FLAG } from "../../../cli/src/cli-launch"
import { REMOTE_STATE_MIGRATION_MODE_FLAG } from "../machines/remote-state-migration-mode"
import { ISOLATE_FLAG } from "../isolate/isolate-command"

Reflect.set(globalThis, Symbol.for(SIDECAR_ENTRY_SYMBOL_KEY), true)

const workerFlag = Bun.argv.indexOf(STATION_DISCOVERY_WORKER_FLAG)
const cliFlag = Bun.argv.indexOf(CLI_MODE_FLAG)
const migrationFlag = Bun.argv.indexOf(REMOTE_STATE_MIGRATION_MODE_FLAG)
if (Bun.argv.includes(ISOLATE_FLAG)) {
  const { runIsolateChild } = await import("../isolate/isolate-child")
  await runIsolateChild(Bun.stdin.stream(), (line) => { process.stdout.write(line) })
} else if (migrationFlag >= 0) {
  const { runRemoteStateMigrationV1 } = await import(
    "../machines/remote-state-migration-entry"
  )
  process.exitCode = await runRemoteStateMigrationV1(
    Bun.argv.slice(migrationFlag + 1),
  )
} else if (cliFlag >= 0) {
  const { runTendCliInProcess } = await import("../../../cli/src/cli")
  process.exitCode = await runTendCliInProcess(Bun.argv.slice(cliFlag + 1))
} else if (workerFlag >= 0) {
  const { runStationDiscoveryWorker } = await import(
    "../stations/station-discovery-worker-entry"
  )
  await runStationDiscoveryWorker(
    Bun.argv[workerFlag + 1],
    Bun.argv[workerFlag + 2],
  )
} else {
  await import("./daemon-sidecar")
}
