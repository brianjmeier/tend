/**
 * The daemon's door to the discovery worker, opened lazily. The modules
 * that run one job (`context-discovery`, `context-build`,
 * `context-source-build`) are also the modules the worker child itself
 * evaluates, so a static import of the client here would load the
 * client's whole graph — `effect` and the subprocess bracket — into every
 * child before it reads its request. Reaching the client on first use
 * keeps the child's graph to the work it does; the daemon pays the load
 * once, on its first job. Imports nothing but the protocol's types.
 */

import type { ContextDiscoveryWorker } from "./context-discovery-worker-protocol"

export const invokeContextDiscoveryWorker: ContextDiscoveryWorker = async (request, options) =>
  (await import("./context-discovery-worker-client")).invokeContextDiscoveryWorker(request, options)
