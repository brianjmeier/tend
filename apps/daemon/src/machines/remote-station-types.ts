import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import type { SyncedStationSource } from "./remote-hosting"
import type { BuildSkew } from "../../../../packages/protocol/src/build-version"
import type { Convergence } from "./machine-provisioner"
import type { RemoteSnapshotMachine } from "../../../../packages/protocol/src/snapshot-merge"
import type { AttachCommand, StationChange } from "../../../../packages/tend/src/index"

export type RemoteMachineHandle = {
  readonly id: string
  readonly label: string
  deployDaemon(converging: (convergence: Convergence) => void, cancel?: AbortSignal): Promise<DaemonChannelClient>
  wrapAttach(command: AttachCommand): AttachCommand
  readonly skew?: () => BuildSkew | undefined
}

export type MachineUpdate = { readonly label: string; readonly to: string }

export type RemoteMachineGateway = {
  resolve(host: string): Promise<RemoteMachineHandle>
  stop(): Promise<void>
}


export type RemoteStationInput = {
  readonly directoryName: string
  readonly directory: string
  readonly stationId: string
  readonly title: string
  readonly host: string
  readonly terminalId: string
  readonly fingerprint: string
  readonly source?: SyncedStationSource
  readonly history?: readonly StationChange[]
  readonly carries: readonly RemoteCarry[]
}

export type RemoteCarry = {
  readonly slot: string
  readonly from: string
  readonly requestsTo: string
  readonly digest: string
  readonly files: readonly { readonly path: string; readonly sha256: string; readonly executable: boolean; readonly link: string | null }[]
  readonly run: readonly string[]
}

export type HostedStation = RemoteStationInput & {
  readonly machine: RemoteMachineHandle
  readonly client: DaemonChannelClient
  syncedFingerprint: string
  transferDigest: string
  activeFingerprint: string | null
}

export type RemoteDeclaration = RemoteStationInput & {
  readonly machine: RemoteMachineHandle
  readonly snapshots: RemoteSnapshotMachine
  confirmed: boolean
}

export type RemoteActivationGeneration = {
  readonly stationId: string
  readonly machineId: string
  readonly sourceDirectory: string
  readonly sourceName: string
  readonly fingerprint: string
  readonly transferDigest: string
}
