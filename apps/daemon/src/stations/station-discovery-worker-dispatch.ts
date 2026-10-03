
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"

export const invokeStationDiscoveryWorker: StationDiscoveryWorker = async (request, options) =>
  (await import("./station-discovery-worker-client")).invokeStationDiscoveryWorker(request, options)
