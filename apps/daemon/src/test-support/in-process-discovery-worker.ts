/**
 * The discovery worker without its process boundary. The daemon runs every
 * discovery job — fingerprints, snapshots, builds — in a disposable Bun child
 * (`stations/station-discovery-worker-client.ts`), which costs a process spawn
 * and a fresh module graph per job. A test about hosting, loading or the
 * journal is not a test of that boundary, so it hands this worker in instead.
 *
 * It answers through the very entry the child runs, over the same private
 * request and response files, and settles the response the way the client
 * does: the value a consumer sees, and the refusal it raises, are the child's.
 * What it leaves out is only the boundary itself — the deadline, the kill and
 * the memory release — which `station-discovery-worker.test.ts`,
 * `station-source-build.test.ts` and every real-daemon test keep proving on a
 * real child.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { settleStationDiscoveryResponse } from "../stations/station-discovery-worker-client"
import { runStationDiscoveryWorker } from "../stations/station-discovery-worker-entry"
import type { StationDiscoveryWorker } from "../stations/station-discovery-worker-protocol"

export const inProcessDiscoveryWorker: StationDiscoveryWorker = async (request) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-discovery-in-process-"))
  try {
    const requestPath = join(directory, "request.json"), responsePath = join(directory, "response.json")
    await writeFile(requestPath, JSON.stringify(request), { mode: 0o600 })
    await runStationDiscoveryWorker(requestPath, responsePath)
    return settleStationDiscoveryResponse(JSON.parse(await readFile(responsePath, "utf8")) as unknown)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
