import { readFile, writeFile } from "node:fs/promises"
import { dirname, isAbsolute } from "node:path"

import { buildStationSourceInProcess } from "./station-build"
import { buildCapturedStationSourceInProcess } from "./station-source-build"
import { CapturedSourceBuildFailure } from "./station-discovery-worker-protocol"
import { decodeCapturedStationSource } from "./station-source-snapshot"
import {
  collectStationTransferSnapshotInProcess,
  StationSourceFailure,
  type DirectoryFingerprintResult,
} from "./station-discovery"
import type {
  StationDiscoveryWorkerRequest,
  StationDiscoveryWorkerResponse,
} from "./station-discovery-worker-protocol"

const isAbsolutePath = (value: unknown): value is string =>
  typeof value === "string" && isAbsolute(value) && !value.includes("\0")

const decodeRequest = (value: unknown): StationDiscoveryWorkerRequest => {
  if (typeof value !== "object" || value === null || !("kind" in value)) {
    throw new Error("The station discovery worker received an invalid request.")
  }
  if (
    value.kind === "fingerprints" &&
    "directories" in value &&
    Array.isArray(value.directories) &&
    value.directories.every(isAbsolutePath)
  ) {
    return { kind: "fingerprints", directories: [...value.directories] }
  }
  if (
    value.kind === "snapshot" &&
    "directory" in value &&
    isAbsolutePath(value.directory)
  ) {
    return { kind: "snapshot", directory: value.directory }
  }
  if (value.kind === "build" && "entryPath" in value && isAbsolutePath(value.entryPath)) {
    return { kind: "build", entryPath: value.entryPath }
  }
  if (value.kind === "build-captured" && "source" in value) {
    return { kind: "build-captured", source: decodeCapturedStationSource(value.source) }
  }
  throw new Error("The station discovery worker received an invalid request.")
}

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message.length > 0
    ? error.message
    : "Station discovery failed."

const sourceResult = async <T>(run: () => Promise<T>) => {
  try { return { ok: true as const, value: await run() } }
  catch (error) {
    if (!(error instanceof StationSourceFailure)) throw error
    return { ok: false as const, message: messageOf(error) }
  }
}

export const runStationDiscoveryWorker = async (
  requestPath: string | undefined,
  responsePath: string | undefined,
): Promise<void> => {
  if (!isAbsolutePath(requestPath) || !isAbsolutePath(responsePath)) {
    throw new Error("The station discovery worker needs private request paths.")
  }
  let response: StationDiscoveryWorkerResponse
  try {
    const request = decodeRequest(
      JSON.parse(await readFile(requestPath, "utf8")) as unknown,
    )
    if (request.kind === "build-captured") {
      response = { ok: true, value: await buildCapturedStationSourceInProcess(request.source, dirname(requestPath)) }
    } else if (request.kind === "snapshot") {
      response = {
        ok: true,
        value: await sourceResult(() => collectStationTransferSnapshotInProcess(request.directory)),
      }
    } else if (request.kind === "build") {
      /* The build runs here so Bun's build-graph native memory dies with
         this process; the bytes travel back for the daemon to evaluate
         against its own SDK namespace. */
      const source = await buildStationSourceInProcess(request.entryPath)
      response = {
        ok: true,
        value: { source: Buffer.from(source).toString("base64") },
      }
    } else {
      const fingerprints: DirectoryFingerprintResult[] = []
      for (const directory of request.directories) {
        fingerprints.push(
          await sourceResult(async () => (await collectStationTransferSnapshotInProcess(directory)).fingerprint),
        )
      }
      response = { ok: true, value: fingerprints }
    }
  } catch (error) {
    response = error instanceof CapturedSourceBuildFailure ? { ok: false, message: messageOf(error), terminal: true } : { ok: false, message: messageOf(error) }
  }
  /* The refusal travels back in the response; it is also said here, on the
     stderr the daemon lends this worker, so it lands in daemon.log. */
  if (!response.ok) {
    console.error(`[tend] station discovery worker: ${response.message}`)
  }
  await writeFile(responsePath, JSON.stringify(response), { mode: 0o600 })
}
