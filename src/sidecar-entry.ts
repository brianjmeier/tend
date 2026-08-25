import {
  CONTEXT_DISCOVERY_WORKER_FLAG,
  SIDECAR_ENTRY_SYMBOL_KEY,
} from "./context-discovery-worker-protocol"
import { CLI_MODE_FLAG } from "./cli-launch"

Reflect.set(globalThis, Symbol.for(SIDECAR_ENTRY_SYMBOL_KEY), true)

const workerFlag = Bun.argv.indexOf(CONTEXT_DISCOVERY_WORKER_FLAG)
const cliFlag = Bun.argv.indexOf(CLI_MODE_FLAG)
if (cliFlag >= 0) {
  /* The daemon's executable is also the `tend` command: the shim-dir
     launcher re-enters it here, so the CLI exists wherever a daemon does. */
  const { runTendCliInProcess } = await import("./cli")
  process.exitCode = await runTendCliInProcess(Bun.argv.slice(cliFlag + 1))
} else if (workerFlag >= 0) {
  const { runContextDiscoveryWorker } = await import(
    "./context-discovery-worker-entry"
  )
  await runContextDiscoveryWorker(
    Bun.argv[workerFlag + 1],
    Bun.argv[workerFlag + 2],
  )
} else {
  await import("./daemon-sidecar")
}
