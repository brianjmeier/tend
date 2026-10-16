import type { DaemonRuntime } from "../runtime/daemon-runtime"
import type { CapturedStationSource } from "./station-source-snapshot"
import type { CarriedTree } from "./carried-tree"
import type { FailureCause } from "./station-settings"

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
      readonly kind: "carried"
      readonly trees: readonly { readonly from: string; readonly previous: CarriedTree | null }[]
    }
  | {
      readonly kind: "snapshot"
      readonly directory: string
    }
  | {
      readonly kind: "build"
      readonly entryPath: string
    }

export class CapturedSourceBuildFailure extends Error {}

export type StationDiscoveryWorkerResponse =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly message: string; readonly cause: FailureCause; readonly terminal?: true }

export type StationDiscoveryWorker = (
  request: StationDiscoveryWorkerRequest,
  options: { readonly runtime: DaemonRuntime; readonly timeoutMs?: number },
) => Promise<unknown>
