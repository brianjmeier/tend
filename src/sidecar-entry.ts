import {
  CONTEXT_DISCOVERY_WORKER_FLAG,
  SIDECAR_ENTRY_SYMBOL_KEY,
} from "./context-discovery-worker-protocol"

Reflect.set(globalThis, Symbol.for(SIDECAR_ENTRY_SYMBOL_KEY), true)

const workerFlag = Bun.argv.indexOf(CONTEXT_DISCOVERY_WORKER_FLAG)
if (workerFlag >= 0) {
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
