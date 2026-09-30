/**
 * The daemon's door to the discovery worker, opened lazily. The modules
 * that run one job (`station-discovery`, `station-build`,
 * `station-source-build`) are also the modules the worker child itself
 * evaluates, so a static import of the client here would load the
 * client's whole graph — `effect` and the subprocess bracket — into every
 * child before it reads its request. Reaching the client on first use
 * keeps the child's graph to the work it does; the daemon pays the load
 * once, on its first job. Imports nothing but the protocol's types.
 */

import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"

export const invokeStationDiscoveryWorker: StationDiscoveryWorker = async (request, options) =>
  (await import("./station-discovery-worker-client")).invokeStationDiscoveryWorker(request, options)
