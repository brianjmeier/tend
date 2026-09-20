import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import type { SyncedContextSource } from "./remote-hosting"
import type { BuildSkew } from "../../../../packages/protocol/src/build-version"
import type { RemoteSnapshotMachine } from "../state/snapshot-merge"
import type { AttachCommand, StationChange } from "../../../../packages/tend/src/index"

export type RemoteMachineHandle = {
  readonly id: string
  readonly label: string
  /** Explicit control-plane convergence; not a data-plane reconnect hook. */
  deployDaemon(): Promise<DaemonChannelClient>
  wrapAttach(command: AttachCommand): AttachCommand
  /** The skew the last deployment adopted (CS-04), when there was one. */
  readonly skew?: () => BuildSkew | undefined
}

export type RemoteMachineGateway = {
  resolve(host: string): Promise<RemoteMachineHandle>
  stop(): Promise<void>
}


export type RemoteContextInput = {
  readonly directoryName: string
  readonly directory: string
  readonly contextId: string
  readonly title: string
  readonly host: string
  readonly terminalId: string
  readonly fingerprint: string
  /** The owner's reading of the shipped tree — what a hosted context names
   *  when it asks for a replacement. Absent for a tree the owner cannot
   *  publish. */
  readonly source?: SyncedContextSource
  /** The owner's change log for the context, newest first, so the hosting
   *  daemon answers `contexts.history` too. */
  readonly history?: readonly StationChange[]
}

export type HostedContext = RemoteContextInput & {
  readonly machine: RemoteMachineHandle
  readonly client: DaemonChannelClient
  syncedFingerprint: string
  transferDigest: string
  activeFingerprint: string | null
}

export type RemoteDeclaration = RemoteContextInput & {
  readonly machine: RemoteMachineHandle
  readonly snapshots: RemoteSnapshotMachine
  /** The declared fingerprint is known to be active on this machine. */
  confirmed: boolean
}

export type RemoteActivationGeneration = {
  readonly contextId: string
  readonly machineId: string
  readonly sourceDirectory: string
  readonly sourceName: string
  readonly fingerprint: string
  readonly transferDigest: string
}
