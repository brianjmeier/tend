import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { CapturedStationSource } from "./station-source-snapshot"

export const STATION_DISCOVERY_WORKER_FLAG =
  "--tend-station-discovery-worker"
export const SIDECAR_ENTRY_SYMBOL_KEY = "tend.sidecar.entry"
export const SIDECAR_EXTERNAL_BUNDLE_SYMBOL_KEY =
  "tend.sidecar.external-bundle"

export type StationDiscoveryWorkerRequest =
  | { readonly kind: "build-captured"; readonly source: CapturedStationSource }
  | {
      readonly kind: "fingerprints"
      readonly directories: readonly string[]
    }
  | {
      readonly kind: "snapshot"
      readonly directory: string
    }
  | {
      readonly kind: "build"
      readonly entryPath: string
    }

/** A captured tree that does not compile: its bytes are fixed by the digest, so no retry changes the answer. */
export class CapturedSourceBuildFailure extends Error {}

export type StationDiscoveryWorkerResponse =
  | { readonly ok: true; readonly value: unknown }
  /** `terminal`: the bytes themselves failed — a compile or resolution error a retry cannot change. */
  | { readonly ok: false; readonly message: string; readonly terminal?: true }

/** Runs one discovery job and answers its value, or throws its refusal. The
 *  daemon's is `invokeStationDiscoveryWorker`: a disposable Bun child per
 *  job, bounded by `timeoutMs`. Every consumer that runs a job takes one of
 *  these as an optional collaborator, so a test can answer the same request
 *  through the same worker entry without the process boundary
 *  (`test-support/in-process-discovery-worker.ts`). */
export type StationDiscoveryWorker = (
  request: StationDiscoveryWorkerRequest,
  options: { readonly runtime: DaemonRuntime; readonly timeoutMs?: number },
) => Promise<unknown>
