import { readFile, writeFile } from "node:fs/promises"
import { isAbsolute } from "node:path"

import {
  collectContextTransferSnapshotInProcess,
  type DirectoryFingerprint,
} from "./context-discovery"
import type {
  ContextDiscoveryWorkerRequest,
  ContextDiscoveryWorkerResponse,
} from "./context-discovery-worker-protocol"

const isAbsolutePath = (value: unknown): value is string =>
  typeof value === "string" && isAbsolute(value) && !value.includes("\0")

const decodeRequest = (value: unknown): ContextDiscoveryWorkerRequest => {
  if (typeof value !== "object" || value === null || !("kind" in value)) {
    throw new Error("The context discovery worker received an invalid request.")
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
  throw new Error("The context discovery worker received an invalid request.")
}

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message.length > 0
    ? error.message
    : "Context discovery failed."

export const runContextDiscoveryWorker = async (
  requestPath: string | undefined,
  responsePath: string | undefined,
): Promise<void> => {
  if (!isAbsolutePath(requestPath) || !isAbsolutePath(responsePath)) {
    throw new Error("The context discovery worker needs private request paths.")
  }
  let response: ContextDiscoveryWorkerResponse
  try {
    const request = decodeRequest(
      JSON.parse(await readFile(requestPath, "utf8")) as unknown,
    )
    if (request.kind === "snapshot") {
      response = {
        ok: true,
        value: await collectContextTransferSnapshotInProcess(
          request.directory,
        ),
      }
    } else {
      const fingerprints: DirectoryFingerprint[] = []
      for (const directory of request.directories) {
        fingerprints.push(
          (await collectContextTransferSnapshotInProcess(directory)).fingerprint,
        )
      }
      response = { ok: true, value: fingerprints }
    }
  } catch (error) {
    response = { ok: false, message: messageOf(error) }
  }
  await writeFile(responsePath, JSON.stringify(response), { mode: 0o600 })
}
