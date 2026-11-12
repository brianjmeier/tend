import type { SourceCatalogue } from "../../../../packages/protocol/src/garden-template"
import { UNDECLARED_ROLE, type GardenRole } from "../gardens/gardens"
import { TEND_DOOR } from "../../../../packages/tend/src/permissions"
import { askCountsOf } from "../../../../packages/protocol/src/session-ask"
import { sameJson } from "../../../../packages/protocol/src/board-snapshot"
import type { ReplacementRejection, ReplacementRejectionReason } from "./station-source-journal-format"
import { createHash } from "node:crypto"
import { shippableStationHistory, type StationChangeLog, type StampedStationChange } from "./station-change-log"
import type { ActionCheckAnswer, ActionInvokeInput, HandoffStrategy, SessionPeerRef, StationActionListing, StationChange, StationChangeAuthor, StationHealth, StationHealthListing } from "../../../../packages/tend/src/index"
import type { DaemonRuntime, DaemonScope } from "../runtime/daemon-runtime"

import { cp, lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import { realpathSync } from "node:fs"
import { basename, dirname, isAbsolute, join } from "node:path"
import { Cause, Effect, Either, Runtime } from "effect"
import { MachineUnavailable, PublicationAuthorityBusy } from "../machines/machine-failures"
import { StationBuilding } from "./station-building"

import {
  discoverStationDirectories,
  fingerprintStationDirectories,
  fingerprintOverlayDirectory,
  inspectStationDirectories,
  StationSourceFailure,
  type DirectoryFingerprint,
  type DiscoveredStationDirectory,
} from "./station-discovery"
import { inspectCarriedTrees, type CarriedTree } from "./carried-tree"
import { narrateCondition } from "./condition-narration"
import type { ProgramPreflight } from "./program-preflight"
import { foreignPromise } from "../runtime/foreign-work"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
import { messageOf } from "../../../../packages/protocol/src/errors"
import {
  admitStationSettings,
  readStationSettingsFile,
  settingsFileOf,
} from "./station-settings"
import {
  credentialsDirectoryOf,
  enterCredential,
  listCredentials,
  openCredentialFiles,
  stationCredentials,
  type CredentialBackend,
  type CredentialRow,
  type StationCredentialDeclarations,
} from "./station-credentials"
import {
  buildStationBundle,
  evaluateStationSource,
  loadStationBundle,
  stationOwningFailure,
  stationStackOf,
} from "./station-build"
import {
  MAXIMUM_PIN_VIEW_DETAIL_LENGTH,
  pruneStationPins,
  readStationPin,
  removeStationPin,
  writeStationPin,
  type StationPin,
  type StationPinRefusal,
  type StationPinView,
} from "./station-pin"
import { stationHealthChanges, watchHeard, watchStationHealth, type StationHealthSignal } from "./station-health-watch"
import { gatedSessionChanges, gatedSessionsOf } from "../permissions/gated-sessions"
import { openStationSourceFilesystem, type StationSourceFilesystem, type RecordedSourceTree, type SourceDirectoryIdentity } from "./station-source-filesystem"
import { decodeCapturedStationSource, type CapturedStationSource } from "./station-source-snapshot"
import { buildStationViewModule } from "./station-view"
import { openStationViewSheets } from "./station-view-styles"
import { keepRecentStationViews } from "./station-view-history"
import { STATION_ENTRY_FILENAME, STATION_VIEW_FILENAME, stationEntryNameInDirectory } from "./station-discovery"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"
import { StationDiscoveryWorkerCancelled } from "./station-discovery-worker-client"
import {
  clampDetail,
  startLoopHost,
  type LoopHost,
  type LoopHostOptions,
} from "./loop-host"
import { passStops } from "./pass-handle"
import { staggerFirstPasses } from "./first-passes"
import type { Timers } from "../runtime/timers"
import {
  expandToJsonSchema,
  validateActionInput,
} from "../../../../packages/tend/src/action-schema"
import {
  prepareStationActivation,
  type StationActivationLifetime,
} from "./station-activation"
import type { ViewStore } from "./station-view-store"
import type { MachinePinSink, SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import {
  duplicateStationMessage,
  unpinnedActivationMessage,
} from "../runtime/product-copy"
import { toJsonPaint, type MutationLease, type SessionVerbs, type SessionStart } from "../sessions/tend-handle"
import { withLadderCrossings, type SeatFence } from "../conversations/ladder-crossings"
import { NO_AGENT_OVERRIDE, pendingLaunchScope, resolveLaunchPreview, resolveStationChoice, stationAgentsOf, stationLadderOf } from "../conversations/agent-policy"
import { ALLOW_EVERYTHING, type Fence } from "../conversations/agent-fence"
import {
  cloneRefs,
  declaredAgentFieldsOf,
  declaredAgentOf,
  glanceSummaryOf,
  type FormerOwner,
  type SessionRecord,
  type StationActionFacts,
  type StationRecord,
  type StateDocument,
  type StoredInvocationAnswer,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { writeOwnerFile } from "../state/owner-file"
import { makeTendHandle, RetiredActivationError } from "../sessions/tend-handle"
import { parseActionOperation } from "../sessions/grant-journal"
import { STATION_CLOSURE } from "../sessions/session-mail"
import { pendingRequestsFor, requestsAskedBy } from "./station-requests"
import {
  credentialDeclarationsOf,
  stationActionFacts,
  stationAgentCallableActions,
  parseEvery,
  settingsOf,
  SettingsRefusal,
  type ActionCaller,
  type ActionAgentChoice,
  type AgentProgram,
  type SettingsSchema,
  type StationConfig,
  type StationHostInput,
  type StationHostReceipt,
  type StationProps,
  type StationReleaseInput,
  type SessionRef,
  type SessionRemovalReason,
} from "../../../../packages/tend/src/index"
import { agentProgramsFor } from "../../../../packages/tend/src/agents"
import type { StationModelGate } from "../conversations/model-limits"
import { createModelCatalogShelf, prepareManagedModelCatalogs, type ModelDiscovery } from "../conversations/managed-model-discovery"
import type {
  AdapterRegistryUpdate,
  PreparedAdapterRegistry,
} from "../sessions/session-host"
import { FRAME_TRAITS, TEND_BUILD_ID, isRecord, isStationId, isVersionFingerprint, type CarryFrameKind, type FrameKind } from "../../../../packages/protocol/src/wire-vocabulary"
import { LOCAL_CARRIES_REFUSAL } from "../../../../packages/tend/src/station-admission"
import { CREDENTIAL_CANNOT_REACH, stationHeldElsewhere } from "../../../../packages/protocol/src/station-refusals"
import { report } from "../runtime/report"
import { countLoad, UNWATCHED, type MainThreadWatch } from "../runtime/main-thread-watch"
import { daemonLog, type DaemonLog } from "../runtime/daemon-log"
import { actionFailureLine } from "./action-failure-line"
import { rememberedDeclarations } from "./remembered-declarations"

const PROGRAM_CHECK_JOIN_MS = OWNER_STOP_BOUND_MS

const RECONCILER_KINDS: readonly FrameKind[] = [
  "duplicate-id",
  "reload-failing",
  "settings-refused",
  "station-unavailable",
  "owner-gone",
  "unpinned-activation",
  "building",
  "stopped-after-failure",
]

const RUNNING_CODE_KINDS: readonly FrameKind[] = ["loop-failing", "arrival-failing", "restarted-after-failure"]

export const STATION_QUIET_WINDOW_MS = 2_000

const untilCancelled = <Value>(work: Promise<Value>, signal: AbortSignal | undefined): Promise<Value> => {
  if (signal === undefined) return work
  return new Promise<Value>((resolve, reject) => {
    const leave = () => {
      work.catch(() => undefined)
      reject(signal.reason)
    }
    if (signal.aborted) { leave(); return }
    signal.addEventListener("abort", leave, { once: true })
    work.then(resolve, reject).finally(() => { signal.removeEventListener("abort", leave) })
  })
}

const isValidDirectoryName = (name: string): boolean =>
  /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(name) && Buffer.byteLength(name) <= 255 && !name.toLowerCase().endsWith(".bak")


export const OWNED_STATIONS_PER_OWNER = 16
export const OWNED_STATIONS_FILENAME = "owned-stations-v1.json"
const OWNED_NAME_PREFIX = "owned:"
const ownedNameOf = (stationId: string): string => `${OWNED_NAME_PREFIX}${stationId}`
const isOwnedName = (name: string): boolean => name.startsWith(OWNED_NAME_PREFIX)
const ownedStationIdOf = (name: string): string => name.slice(OWNED_NAME_PREFIX.length)
const isShell = (station: StationRecord): boolean => station.formerOwner !== undefined && station.ownerSessionId === undefined
const isShellOf = (station: StationRecord, ownerStationId: string): boolean => isShell(station) && station.formerOwner?.stationId === ownerStationId
const namesOf = (sessions: readonly SessionRecord[]): string => {
  const names = sessions.map(session => session.displayName)
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}
const ownerGoneDetail = (station: StationRecord): string => {
  const running = station.sessions.filter(session => session.alive)
  const resting = station.sessions.filter(session => !session.alive)
  const one = running.length === 1
  return [
    `The session that owned "${station.id}" is gone.`,
    ...(running.length === 0 ? [] : [`${namesOf(running)} ${one ? "stays" : "stay"} here while ${one ? "it runs" : "they run"}, then ${one ? "goes" : "go"} home.`]),
    ...(resting.length === 0 ? [] : [`${namesOf(resting)} ${resting.length === 1 ? "waits" : "wait"} to go home.`]),
  ].join(" ")
}

const isUnder = (path: string, root: string): boolean => path === root || path.startsWith(`${root}/`)

export const OWNED_REQUEST_SCOPE_MESSAGE =
  "A session-owned station reads only its own requests."

const ownedVerbs = (stationId: string, verbs: SessionVerbs): SessionVerbs => ({
  ...verbs,
  spawn: () => Promise.reject(new Error("A session-owned station spawns no sessions; delegate from its owner.")),
  listRequests: (input) => {
    if (input?.stationId !== undefined && input.stationId !== stationId) return Promise.reject(new Error(OWNED_REQUEST_SCOPE_MESSAGE))
    return verbs.listRequests(input)
  },
})

type OwnedStationRecord = {
  readonly stationId: string
  readonly directory: string
  readonly owner: { readonly session: string; readonly stationId: string }
  readonly fingerprint: string
}

const isOwnedStationRecord = (value: unknown): value is OwnedStationRecord =>
  typeof value === "object" && value !== null &&
  isStationId((value as { stationId: unknown }).stationId) &&
  typeof (value as { directory: unknown }).directory === "string" &&
  typeof (value as { fingerprint: unknown }).fingerprint === "string" &&
  typeof (value as { owner?: { session?: unknown } }).owner?.session === "string" &&
  isStationId((value as { owner?: { stationId?: unknown } }).owner?.stationId)

const isSameDirectory = (left: string, right: string): boolean => {
  const real = (path: string): string => { try { return realpathSync(path) } catch { return path } }
  return left === right || real(left) === real(right)
}
const sameIdentity = (left: SourceDirectoryIdentity, right: SourceDirectoryIdentity): boolean =>
  left.device === right.device && left.inode === right.inode

const sameList = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((entry, index) => entry === right[index])

const sameFiles = (left: CapturedStationSource["files"], right: CapturedStationSource["files"]): boolean =>
  left.length === right.length && left.every((file, index) => file.path === right[index]!.path && file.contents === right[index]!.contents)

type Activation =StationActivationLifetime & {
  activationFingerprint: string
  versionFingerprint: string
  stationSource: Uint8Array
  config: StationConfig
  modelCatalogDirectory: string
  programs: readonly AgentProgram[]
  settings: Readonly<Record<string, unknown>>
  actionTools: readonly ActionTool[]
  agentActionTools: readonly ActionTool[]
  globalAgentActionTools: readonly ActionTool[]
  ownerSessionId?: string
  ownerStationId?: string
  inFlight: Set<Promise<unknown>>
  stopLoop(): Promise<void>
}

type ReadyVersion = {
  readonly versionFingerprint: string
  readonly activationFingerprint: string
  readonly config: StationConfig
  readonly settings: Readonly<Record<string, unknown>>
  readonly stationSource: Uint8Array
}

export type StationReloadReceipt = {
  fingerprint: string
  revision: number
  machine?: string
  viewStatus?: "absent" | "built" | "failed"
}

declare const publicationOwnerBrand: unique symbol
declare const publicationReservationBrand: unique symbol
export type SourcePublicationOwner = { readonly [publicationOwnerBrand]: true }
export type SourcePublicationReservation = { readonly [publicationReservationBrand]: true }
export type SourcePublicationClaim = {
  readonly directoryName: string
  readonly stationId: string
  readonly expectedStationId?: string
  readonly requestKey: string
  readonly parentIdentity: SourceDirectoryIdentity
}

export type PreparedStationCreate = {
  readonly reservation?: { readonly owner: SourcePublicationOwner; readonly handle: SourcePublicationReservation }
  readonly directoryName: string
  readonly source: CapturedStationSource
  readonly filesystem: StationSourceFilesystem
  readonly expectedParentIdentity: SourceDirectoryIdentity
  readonly generation: {
    readonly buildId: string
    readonly config: StationConfig
    readonly stationSource: Uint8Array
    readonly view: StationPinView
    readonly fingerprints: DirectoryFingerprint
  }
} & (
  | {
      readonly publishSource: () => Promise<RecordedSourceTree>; readonly publishedSource?: never }
  | {
      readonly publishedSource: RecordedSourceTree; readonly publishSource?: never
      readonly reservation: { readonly owner: SourcePublicationOwner; readonly handle: SourcePublicationReservation } }
)

export type StationReplacementResult = StationReloadReceipt | ReplacementRejection
export type StationReplacementPreflight = {
  readonly directoryName: string
  readonly expectedStationId: string
  readonly expectedSourceDigest: string
  readonly expectedParentIdentity: SourceDirectoryIdentity
  readonly filesystem: StationSourceFilesystem
}

export type StationSourceInspection =
  | { readonly status: "ready"; readonly directoryName: string; readonly source: CapturedStationSource }
  | { readonly status: "unavailable"; readonly reason: string }

export type PreparedStationReplacement = Omit<PreparedStationCreate, "reservation" | "publishedSource" | "publishSource"> & {
  readonly reservation: { readonly owner: SourcePublicationOwner; readonly handle: SourcePublicationReservation }
  readonly requestKey: string
  readonly expectedStationId: string
  readonly expectedSource: RecordedSourceTree
  readonly preparedSource: RecordedSourceTree
  readonly preparedDirectory: string
  readonly publishSource: () => RecordedSourceTree
  readonly recovery?: { readonly layout: "unchanged" | "exchanged" }
  readonly change?: StampedStationChange & { readonly requestId: string }
}

export type ActionTool = {
  readonly name: string
  readonly description: string
  readonly input: ReturnType<typeof expandToJsonSchema>
  readonly grantFor?: "user" | "session"
  readonly grantResource?: string
}

export type ActionToolAudience =
  | { readonly kind: "user" }
  | { readonly kind: "agent"; readonly stationId: string }

type Restart = { readonly state: DirectoryState; readonly ready: ReadyVersion; readonly frame: string | null }
type Stopped = { readonly stationId: string; readonly detail: string; readonly version: ReadyVersion }

type ReloadFailure = { fingerprint: string; whole?: string; message: string; refused: SettingsSchema | null }

const reloadFailureOf = (fingerprint: string, error: unknown): ReloadFailure =>
  ({ fingerprint, message: clampDetail(messageOf(error), "The reload failed."), refused: error instanceof SettingsRefusal ? error.settings : null })

type DirectoryState = {
  name: string
  origin?: "native" | "written"
  directory: string
  entryPath: string
  native?: {
    readonly source: string
    readonly overlay: string
    readonly sourceWhole: string
    readonly overlayWhole: string
  }
  fingerprint?: DirectoryFingerprint
  evaluated?: { fingerprint: string; config: StationConfig; source: Uint8Array; settings: Readonly<Record<string, unknown>> }
  failed?: ReloadFailure
  discoveryFailed?: { message: string }
  activation?: Activation
  restored?: ReadyVersion
  pinInspected?: boolean
  unpinnedFrame?: string
  stoppedAfterFailure?: Stopped
  failureStack?: readonly string[]
  ready?: ReadyVersion
  activationAttempt?: { readonly from: string; readonly to: string; failure?: string }
  quiet?: { readonly whole: string; settled: boolean; timer: unknown }
  views?: Array<{
    fingerprint: string
    activationFingerprint: string
    view: StationPinView
  }>
  viewFailed?: { fingerprint: string; message: string }
  remote?: boolean
  delegatedStationId?: string
  owner?: { session: string; stationId: string }
  shippedSource?: { fingerprint: string; source: ShippedSource }
  carriedTrees?: ReadonlyMap<string, CarriedTree>
  carries?: readonly StationCarry[]
  carryDeclaration?: string
}

type ShippedSource = { destinationName: string; sourceDigest: string; manifest: CapturedStationSource["manifest"] }

export type StationCarry = CarriedTree & { readonly slot: string; readonly from: string; readonly requestsTo: string }

export type CarriedDeclarations = { readonly directoryName: string; readonly machineId: string | null; readonly carries: readonly StationCarry[] }

export const duplicateCarrySlotMessage = (slot: string): string =>
  `More than one station carries into the slot "${slot}"; each slot is one station's.`

export type AdmitRemoteAgentAction = (
  call: { readonly sessionId: string; readonly stationId: string; readonly station: string; readonly action: string; readonly input: unknown },
  forward: () => Promise<unknown>,
) => Promise<unknown>

export type RemoteStationDelegate = {
  ready(): Promise<void>
  ownershipForSource(directoryName: string):
    | { readonly stationId: string }
    | undefined
  ownershipClaims(): readonly {
    readonly stationId: string
    readonly sourceName: string
    readonly host: string
  }[]
  syncStation(input: {
    readonly directoryName: string
    readonly directory: string
    readonly stationId: string
    readonly title: string
    readonly host: string
    readonly terminalId: string
    readonly fingerprint: string
    readonly source?: { readonly destinationName: string; readonly sourceDigest: string; readonly manifest: CapturedStationSource["manifest"] }
    readonly history?: readonly StationChange[]
    readonly carries: readonly StationCarry[]
  }, beforeSync?: () => Promise<void | boolean>, publication?: true): Promise<void>
  onResyncWanted?(listener: () => void): void
  removeStation(stationId: string): Promise<boolean>
  releaseStation(stationId: string): Promise<void>
  setReloadFailure(stationId: string, detail: string | null): void
  setCarryCondition(stationId: string, kind: CarryFrameKind, detail: string | null): void
  setCollision(
    stationId: string,
    detail: string | null,
    frozenOwner?: "local" | "remote",
  ): void
  reconcileSources(
    directoryNames: readonly string[],
    localSources?: readonly { sourceName: string; stationId: string }[],
  ): Promise<void>
  machineForStation(stationId: string): string | undefined
  suspendStation?(stationId: string): Promise<void>
  publicationReceipt?(stationId: string, fingerprint: string, invocationId: string): Promise<StationReloadReceipt & {
    machine: string; viewStatus: "absent" | "built" | "failed"
  }>
  publicationOwnershipForSource?(directoryName: string): { stationId: string; sourceDirectory: string; machineId: string; fingerprint: string; host?: string } | undefined
  retirePublication?(stationId: string): Promise<void>
  actionListings?(): Promise<StationActionListing[]>
}

type GrantedUse = {
  readonly sessionId: string; readonly issuer: string; readonly for: "user" | "session"
  readonly operation: string; readonly resource: string; readonly input: unknown; readonly policy: import("../../../../packages/tend/src/station-config").ActionPolicy | null
  readonly via?: import("../../../../packages/tend/src/handle").CallVia
}

type RunAction = (checked: import("../../../../packages/tend/src/permissions").CheckedCall | null) => Promise<unknown>

type PreparedCall =
  | { readonly kind: "person"; readonly operation: string; readonly input: unknown; readonly runAction: RunAction }
  | { readonly kind: "forwarded"; readonly runAction: RunAction }
  | { readonly kind: "granted"; readonly use: GrantedUse; readonly runAction: RunAction }

type CallerRoute =
  | { readonly kind: "person" }
  | { readonly kind: "agent" | "forwarded"; readonly sessionId: string; readonly stationId: string; readonly callsign: string }
  | { readonly kind: "on-behalf"; readonly sessionId: string; readonly stationId: string; readonly callsign: string; readonly holderId: string }

type ReloadTarget = {
  readonly stationId: string
  readonly state: DirectoryState
  readonly directory: string
  readonly ready: ReadyVersion
  readonly retainedInvocationId?: string
  readonly retainedBinding?: string
}

export type SessionWiring = {
  verbsFor(
    stationId: string,
    lease?: import("../sessions/tend-handle").MutationLease,
  ): import("../sessions/tend-handle").SessionVerbs
  prepareAdapterRegistry(
    update: AdapterRegistryUpdate,
    document: StateDocument,
  ): PreparedAdapterRegistry
  resolveAgent?(
    token: string,
  ): { sessionId: string; stationId: string; callsign: string } | undefined
  admitGrantedCall?<T>(use: {
    sessionId: string; issuer: string; for: "user" | "session";
    operation: string; resource: string; input: unknown; policy: import("../../../../packages/tend/src/station-config").ActionPolicy | null; via?: import("../../../../packages/tend/src/handle").CallVia
  }, run: (checked: import("../../../../packages/tend/src/permissions").CheckedCall | null) => Promise<T>): Promise<T>
  checkGrantedCall?(use: GrantedUse): Promise<string | null>
  readStationCalls?(stationId: string, input: import("../../../../packages/tend/src/handle").GrantCallsInput): Promise<{ calls: import("../../../../packages/tend/src/handle").StationCallSummary[]; next: string | null }>
  recordPersonCall?<T>(use: { operation: string; input: unknown }, run: () => Promise<T>): Promise<T>
}

export type StationRow = {
  readonly name: string
  readonly origin: "native" | "written"
  readonly stationId?: string
  readonly title?: string
  readonly settings?: {
    readonly schema: SettingsSchema
    readonly values: Readonly<Record<string, unknown>>
    readonly file: string
  }
  readonly needsSetup?: string
}

export type StationHost = {
  containFailure(reason: unknown): boolean
  restart(stationId: string): Promise<void>
  sendHome(stationId: string): Promise<void>
  createSourcePublicationOwner(): SourcePublicationOwner
  reserveSourcePublication(owner: SourcePublicationOwner, claim: SourcePublicationClaim): Promise<SourcePublicationReservation>
  releaseSourcePublication(owner: SourcePublicationOwner, reservation: SourcePublicationReservation): Promise<void>
  installPreparedCreate(input: PreparedStationCreate): Promise<StationReloadReceipt>
  reconcileReleasedSource(directoryName: string): Promise<void>
  preflightReplacement(input: StationReplacementPreflight): Promise<{ readonly status: "ready" } | ReplacementRejection>
  inspectSource(input: { readonly stationId: string }): Promise<StationSourceInspection>
  carriedDeclarations(stationId: string): CarriedDeclarations | undefined
  stations(): StationRow[]
  health(): StationHealth[]
  customizeStation(name: string): Promise<void>
  configureStation(name: string, values: unknown): Promise<void>
  credentials(): Promise<CredentialRow[]>
  enterCredential(input: { readonly name: string; readonly value: unknown }): Promise<void>
  hostOwned(stationId: string, input: StationHostInput, lease: MutationLease): Promise<StationHostReceipt>
  releaseOwned(stationId: string, input: StationReleaseInput, lease: MutationLease): Promise<void>
  installPreparedReplacement(input: PreparedStationReplacement): Promise<StationReplacementResult>
  reconcileBeforeServing(): Promise<void>
  markStationsBuilding(): Promise<void>
  startPolling(): void
  tick(): Promise<void>
  live(): Promise<void>
  showBuildFailing(error: unknown): Promise<void>
  reload(
    stationId: string,
    expectedFingerprint?: string,
    retainedInvocationId?: string,
  ): Promise<StationReloadReceipt>
  readyVersion(stationId: string): string | undefined
  releaseMachinePin(stationId: string): Promise<void>
  views: ViewStore
  invokeAction(
    stationId: string,
    actionName: string,
    input: unknown,
    agent?: string | { readonly sessionId: string; readonly stationId: string; readonly callsign: string },
    start?: SessionStart,
    from?: { readonly page: string },
    signal?: AbortSignal,
  ): Promise<unknown>
  drawStation(stationId: string, view: unknown): Promise<void>
  actionTools(audience: ActionToolAudience): ActionTool[]
  actionToolsRevision(): string
  localStationActions(): StationActionListing[]
  admitRemoteAgentAction: AdmitRemoteAgentAction
  sessionCapabilityGeneration(stationId: string): string | undefined
  runSessionCapabilities(stationId: string, session: import("../../../../packages/tend/src/station-config").SessionSummary): Promise<readonly import("../../../../packages/tend/src/station-config").SessionCapabilityScope[]>
  runSessionMailPolicy(stationId: string, session: import("../../../../packages/tend/src/station-config").SessionSummary): Promise<import("../../../../packages/tend/src/station-config").SessionMailPolicy>
  runGrantReview(stationId: string, request: import("../../../../packages/tend/src/station-config").GrantReviewRequest): Promise<unknown>
  checkerGeneration(stationId: string): object | undefined
  runChecker(stationId: string, call: import("../../../../packages/tend/src/permissions").GatedCall, transcript: import("../../../../packages/tend/src/permissions").CheckRequest["transcript"]): Promise<unknown>
  lateRead(call: import("../../../../packages/tend/src/permissions").GatedCall): (() => Promise<unknown>) | null
  publicationGeneration(stationId: string): { fingerprint: string; viewStatus: "absent" | "built" | "failed" } | undefined
  declaredFacts(
    stationId: string,
  ): { machine: string; terminal: string; agent?: string } | undefined
  agentProgram(stationId: string): AgentProgram | undefined
  agentPrograms(stationId: string): readonly AgentProgram[]
  modelGate(stationId: string): StationModelGate | undefined
  fenceOf(stationId: string, seat: string | null): Fence
  seatLadderOf(stationId: string, seat: string | null): string | null
  seatsOf(stationId: string): readonly SeatFence[]
  resolvesAs(stationId: string): string
  succeedsOf(stationId: string): readonly string[]
  handoffStrategies(): readonly HandoffStrategy[]
  gardenSources(): SourceCatalogue
  gardenRoleOf(stationId: string): GardenRole | undefined
  catalogGeneration(stationId: string): object | undefined
  catalogReadScope(stationId: string, generation: object): DaemonScope | undefined
  runArrival(
    stationId: string,
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean },
  ): Promise<void>
  runPrompted(
    stationId: string,
    event: { session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }; words: string },
  ): Promise<void>
  declaresSessionLifecycle(stationId: string): boolean
  runSessionRemoval(
    stationId: string,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }
    },
  ): Promise<void>
  runSessionRestore(
    stationId: string,
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[] },
  ): Promise<void>
  mailRelations(stationId: string, sender: string, recipient: string): readonly string[]
  stop(): Promise<void>
}

const interruptedOnly = (error: unknown): boolean =>
  Cause.isInterruptedException(error) ||
  (Runtime.isFiberFailure(error) && Cause.isInterruptedOnly(error[Runtime.FiberFailureCauseId]))

const actionSchemasFingerprint = (config: Pick<StationConfig, "actions">): string =>
  createHash("sha256").update(JSON.stringify(Object.entries(config.actions ?? {}).map(([name, action]) =>
    [name, action.description, expandToJsonSchema(action.input)]))).digest("hex")

export const startStationHosting = (options: {
  readonly runtime: DaemonRuntime
  stationsRoot: string
  nativeStationsRoot?: string
  carryRoots: readonly string[]
  stateDirectory: string
  writer: StateWriter
  loadStation?: (stationId: string, input: import("../../../../packages/tend/src/index").StationLoadInput | import("../../../../packages/tend/src/index").CarriedLoadInput, lease: import("../sessions/tend-handle").MutationLease, actor?: StationChangeAuthor) => Promise<import("../../../../packages/tend/src/index").StationLoadReceipt | import("../../../../packages/tend/src/index").CarriedLoadReceipt>
  readStationSource?: (stationId: string, input: import("../../../../packages/tend/src/index").StationSourceInput) => Promise<import("../../../../packages/tend/src/index").StationSourceReceipt>
  readStationHistory?: (stationId: string, input: import("../../../../packages/tend/src/index").StationHistoryInput) => Promise<import("../../../../packages/tend/src/index").StationHistoryReceipt>
  readUpdateStatus?: () => Promise<import("../../../../packages/tend/src/index").UpdateStatusAnswer>
  requestUpdate?: (verb: "install" | "switch", input: import("../../../../packages/tend/src/index").UpdateRequestInput) => Promise<import("../../../../packages/tend/src/index").UpdateSnapshotAnswer>
  reports?: import("../sessions/tend-handle").StationReports
  logLine?: DaemonLog["line"]
  readLogGroups?: () => Promise<import("../../../../packages/tend/src/index").LogGroupListing>
  readStationHealth?: () => Promise<StationHealthListing>
  isolate?: import("../isolate/isolate-runner").IsolateRunner
  servedSnapshots?: SnapshotSource
  memory?: import("./station-activation").StationMemoryPort
  changes?: StationChangeLog
  machineId?: string
  timers: Timers
  mainThread?: MainThreadWatch
  randomId: () => string
  modelDiscovery: ModelDiscovery
  pollIntervalMs?: number
  sessions?: SessionWiring
  rehomeSessions?: (fromStationId: string, toStationId: string) => Promise<void>
  sendHome?: (sessionId: string, toStationId: string) => Promise<void>
  remoteStations?: RemoteStationDelegate
  machinePins?: MachinePinSink
  programs?: ProgramPreflight
  prepareLoopHost?: (options: LoopHostOptions) => {
    host: LoopHost
    prepareStart(): () => void
  }
  reportReconciliationFailure?: (error: unknown) => void
  reportRetirementFailure?: (error: unknown) => void
  credentials?: CredentialBackend
  discoveryWorker?: StationDiscoveryWorker
  openSourceFilesystem?: () => StationSourceFilesystem
  ownedStationsPerOwner?: number
  recentViews: number
  leaseOpen: () => boolean
  accounts: { has(program: string, account: string | undefined): boolean; revision(): number }
}): StationHost => {
  const logLine = options.logLine ?? daemonLog.line
  const ownedStationsPerOwner = options.ownedStationsPerOwner ?? OWNED_STATIONS_PER_OWNER
  if (!Number.isSafeInteger(ownedStationsPerOwner) || ownedStationsPerOwner < 1 || ownedStationsPerOwner > OWNED_STATIONS_PER_OWNER) {
    throw new Error("The owned-station bound may only reduce the daemon's.")
  }
  const { stationsRoot, stateDirectory, writer } = options
  const hostingScope = options.runtime.scope("hosting")
  const discovery = { runtime: options.runtime, worker: options.discoveryWorker }
  const composedStationsRoot = join(stateDirectory, "stations")
  const viewSheets = openStationViewSheets(stateDirectory, options.mainThread ?? UNWATCHED)
  const machineId = options.machineId ?? "local"
  const credentialBackend = options.credentials ?? openCredentialFiles(credentialsDirectoryOf(stateDirectory))
  const timers = options.timers
  const refreshLaunchPreviews = () => {
    void publishLaunchPreviews().catch(reportReconciliationFailureSafely)
  }
  const modelCatalogShelf = createModelCatalogShelf({ scope: hostingScope, discovery: options.modelDiscovery, onChanged: refreshLaunchPreviews, report })
  const programs = options.programs
  const pollIntervalMs = options.pollIntervalMs ?? 500
  const directories = new Map<string, DirectoryState>()
  type PublicationReservation = {
    readonly owner: SourcePublicationOwner
    readonly handle: SourcePublicationReservation
    readonly claim: SourcePublicationClaim
  }
  const publicationOwners = new WeakSet<SourcePublicationOwner>()
  const sourceReservations = new Map<string, PublicationReservation>()
  let installingReservedSource: string | undefined
  const retirements = new Set<DirectoryState>()
  const draining = new Map<Activation, DirectoryState>()
  let stopped = false
  let stopPromise: Promise<void> | undefined
  let current: Promise<void> | null = null
  let beforeServing: Promise<void> | undefined
  let pollingStarted = false
  let latchedFailure: { readonly error: unknown } | undefined
  let pinsPruned = false
  let ownedRestored = false
  const reportReconciliationFailure =
    options.reportReconciliationFailure ??
    ((error: unknown) =>
      report("[tend] station reconciliation failed:", error))
  const reportRetirementFailure = (error: unknown): void => {
    try {
      (options.reportRetirementFailure ?? ((failure: unknown) =>
        report("[tend] an activation did not retire cleanly:", failure)))(error)
    } catch (reportingFailure) {
      report("[tend] an activation retirement failure could not be reported:", reportingFailure)
    }
  }
  const reportReconciliationFailureSafely = (error: unknown): void => {
    try {
      reportReconciliationFailure(error)
    } catch (reportingFailure) {
      report(
        "[tend] station reconciliation failure could not be reported:",
        reportingFailure,
      )
    }
  }
  const stops = passStops()
  const firstPasses = staggerFirstPasses(timers)
  const prepareLoopHost =
    options.prepareLoopHost ??
    ((loopOptions: LoopHostOptions) => {
      const host = startLoopHost(loopOptions)
      return { host, prepareStart: () => host.start }
    })
  const actorOf = (caller: ActionCaller, props: StationProps): StationChangeAuthor => {
    if (caller.kind === "user") return { kind: "user" }
    const session = props.sessions.find(candidate => candidate.id === caller.sessionId)
    return { kind: "session", id: caller.sessionId, machine: session === undefined ? machineId : session.machine }
  }
  const stationProps = (config: StationConfig) => (): Omit<StationProps, "signal"> => {
    const document = writer.current()
    const record = document.stations.find((station) => station.id === config.id)
    const own = record?.sessions ?? []
    const ownIds = new Set(own.map((session) => session.id))
    const hosted = document.stations.flatMap((station) =>
      (station.ownerSessionId !== undefined && ownIds.has(station.ownerSessionId)) || isShellOf(station, config.id)
        ? station.sessions.map((session) => ({ session, hostedIn: station.id }))
        : [])
    return {
      id: config.id,
      title: config.title,
      machine: machineId,
      sessions: [...own.map((session) => ({ session, hostedIn: undefined })), ...hosted].map(({ session, hostedIn }) => ({
        id: session.id,
        callsign: session.callsign,
        inputRevision: session.inputRevision ?? 0,
        identityRevision: session.identityRevision,
        machine: session.machine,
        displayName: session.displayName,
        ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
        ...(session.refs === undefined ? {} : { refs: cloneRefs(session.refs) }),
        alive: session.alive,
        asks: structuredClone(session.asks),
        ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
        ...(session.lastActiveAt === undefined ? {} : { lastActiveAt: session.lastActiveAt }),
        ...(session.lastPromptAt === undefined ? {} : { lastPromptAt: session.lastPromptAt }),
        ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
        ...(session.unlisted === true ? { unlisted: true as const } : {}),
        ...(hostedIn === undefined ? {} : { hostedIn }),
        ...(session.run?.kind === "conversation"
          ? {
              conversation: {
                program: session.run.program,
                ...glanceSummaryOf(session.run),
                asks: askCountsOf(session.asks),
              },
            }
          : {}),
      })),
      requests: pendingRequestsFor(document, config.id),
      asked: requestsAskedBy(document, config.id),
      fallback: stationLadderOf(document.agents, config.id, config.agents ?? ALLOW_EVERYTHING) ?? null,
      accountsRevision: options.accounts.revision(),
    }
  }
  const propsOf = (activation: Activation): StationProps => ({ ...stationProps(activation.config)(), signal: activation.signal })

  type PreparedActivationCommit = {
    commit(): void
    registryReplacement?: AdapterRegistryUpdate["replacements"][number]
    removeStationId?: string
    startNext(): void
    drainPrevious(): void
    discard(): Promise<void>
  }

  const sameSettings = (
    left: Readonly<Record<string, unknown>>,
    right: Readonly<Record<string, unknown>>,
  ): boolean => JSON.stringify(left) === JSON.stringify(right)

  const prepareActivationCommit = (
    state: DirectoryState,
    ready: ReadyVersion,
    isRestart: boolean,
  ): PreparedActivationCommit => {
    const current = state.activation
    if (
      !isRestart &&
      current !== undefined &&
      current.activationFingerprint === ready.activationFingerprint &&
      current.config.id === ready.config.id &&
      current.modelCatalogDirectory === state.directory &&
      sameSettings(current.settings, ready.settings)
    ) {
      return {
        commit: () => {
          current.versionFingerprint = ready.versionFingerprint
        },
        startNext: () => {},
        drainPrevious: () => {},
        discard: async () => {},
      }
    }

    const config = ready.config
    const isOwned = state.owner !== undefined
    const modelCatalogs = prepareManagedModelCatalogs(isOwned ? [] : agentProgramsFor(config.machine), state.directory, modelCatalogShelf)
    const everyMs =
      config.loop === undefined ? undefined : parseEvery(config.loop.every)
    const actionTools: ActionTool[] = []
    const agentActionTools: ActionTool[] = []
    const globalAgentActionTools: ActionTool[] = []
    for (const [name, action] of Object.entries(config.actions ?? {})) {
      const tool: ActionTool = {
        name: `actions.${config.id}.${name}`,
        description: action.description,
        input: expandToJsonSchema(action.input),
        ...(action.grantResource === undefined ? {} : { grantResource: action.grantResource }),
      }
      actionTools.push(tool)
      if (action.access !== "user" || action.delegable === true) {
        agentActionTools.push({ ...tool, grantFor: action.access === "user" ? "user" : "session" })
      }
      if ((action.access === "all" || action.delegable === true) && !isOwned) {
        globalAgentActionTools.push({ ...tool, grantFor: action.access === "all" ? "session" : "user" })
      }
    }
    const sessionVerbsFor = (lease: MutationLease): SessionVerbs => {
      const verbs = options.sessions!.verbsFor(config.id, lease)
      return isOwned ? ownedVerbs(config.id, verbs) : verbs
    }
    let loopHost: LoopHost | undefined
    const lifetime = prepareStationActivation({
      scope: hostingScope,
      stationId: config.id,
      writer,
      loadStation: options.loadStation === undefined || isOwned ? undefined : (input, lease, actor) => {
        lease.assertLive()
        const active = activationOf(config.id)
        if (!active || active.config !== config) throw new Error("The originating station activation changed.")
        return options.loadStation!(config.id, input, lease, actor)
      },
      readStationSource: options.readStationSource === undefined || isOwned ? undefined : input => options.readStationSource!(config.id, input),
      readStationHistory: options.readStationHistory === undefined || isOwned ? undefined : input => options.readStationHistory!(config.id, input),
      readUpdateStatus: options.readUpdateStatus,
      requestUpdate: isOwned ? undefined : options.requestUpdate,
      reports: options.reports,
      readLogGroups: options.readLogGroups,
      readStationHealth: options.readStationHealth,
      isolate: options.isolate,
      ...(options.memory === undefined ? {} : { memory: options.memory }),
      hostStation: isOwned ? undefined : (input, lease) => hostOwned(config.id, input, lease),
      releaseStation: isOwned ? undefined : (input, lease) => releaseOwned(config.id, input, lease),
      listStationActions: isOwned ? undefined : () => listStationActions(),
      readStationCalls: isOwned || options.sessions?.readStationCalls === undefined ? undefined : (input) => options.sessions!.readStationCalls!(config.id, input),
      invokeOnBehalf: isOwned ? undefined : (input) => invokeOnBehalf(config.id, input),
      checkOnBehalf: isOwned ? undefined : (input) => checkOnBehalf(config.id, input),
      owned: isOwned,
      sessionVerbs: options.sessions === undefined ? undefined : sessionVerbsFor,
      settings: ready.settings,
      credentials: stationCredentials({
        station: declaredCredentialsOf(config),
        backend: credentialBackend,
        hosted: hostedCredentials,
      }),
      prepareLoop:
        config.loop === undefined || everyMs === undefined
          ? undefined
          : (handle, scope) => {
              const prepared = prepareLoopHost({
                scope,
                stationId: config.id,
                everyMs,
                run: config.loop!.run,
                handle,
                writer,
                stationProps: stationProps(config),
                timers,
                stops,
                firstPasses,
                mainThread: options.mainThread ?? UNWATCHED,
                deferFirstRun: true,
                report: (message, detail) => {
                  state.failureStack = stationStackOf(detail, config, state.name)
                  logLine("error", message, detail)
                },
              })
              loopHost = prepared.host
              return prepared
            },
      startWork: (scope, handle) => {
        modelCatalogs.start(scope)
        const heard = config.stationHealth
        if (heard !== undefined && !isOwned && healthChanges !== undefined && options.readStationHealth !== undefined) {
          const props = stationProps(config)
          watchStationHealth({
            scope, stationId: config.id, changes: healthChanges, read: options.readStationHealth, timers,
            run: async (health, signal) => { await heard.run(handle, health, { ...props(), signal }) },
            report: (message, detail) => logLine("error", message, detail),
          })
        }
        const checker = config.checker
        if (checker?.gated !== undefined && !isOwned) {
          const props = stationProps(config)
          watchHeard({
            scope, stationId: config.id, what: "gated sessions", changes: gatedSessionChanges(writer, config.id), timers,
            read: async () => gatedSessionsOf(writer.current(), config.id),
            run: async (sessions, signal) => { if (sessions !== null) await checker.gated?.(handle, sessions, { ...props(), signal }) },
            report: (message, detail) => logLine("error", message, detail),
          })
        }
        if (programs !== undefined && !isOwned) scope.runFork(
          foreignPromise(
            (signal) => programs.check(config.machine, signal).then(
              (failure) => narratePrograms(next, failure),
              (error: unknown) => narratePrograms(next, `Tend could not check the station's programs: ${messageOf(error)}`),
            ),
            { boundMs: PROGRAM_CHECK_JOIN_MS, timers, overrun: "fails" },
          ),
        )
      },
    })
    const next: Activation = {
      activationFingerprint: ready.activationFingerprint,
      versionFingerprint: ready.versionFingerprint,
      stationSource: ready.stationSource,
      config,
      modelCatalogDirectory: state.directory,
      programs: modelCatalogs.programs,
      settings: ready.settings,
      actionTools,
      agentActionTools,
      globalAgentActionTools,
      ...(state.owner === undefined ? {} : { ownerSessionId: state.owner.session, ownerStationId: state.owner.stationId }),
      inFlight: new Set(),
      stopLoop: () => loopHost === undefined ? Promise.resolve() : loopHost.stop(),
      ...lifetime,
    }
    let drained = false
    return {
      discard: () => lifetime.retire(),
      commit: () => {
        next.install()
        state.activation = next
        state.restored = undefined
        state.unpinnedFrame = undefined
      },
      registryReplacement: {
        stationId: config.id,
        terminal: config.machine.terminal,
      },
      removeStationId:
        current !== undefined && current.config.id !== config.id
          ? current.config.id
          : undefined,
      startNext: () => {
        if (stopped) {
          void next.retire().catch(reportRetirementFailure)
          return
        }
        next.start()
      },
      drainPrevious: () => {
        if (current === undefined || drained) return
        drained = true
        draining.set(current, state)
        void current.stopLoop().catch(reportRetirementFailure)
        void current.retireManagedWork().catch(reportRetirementFailure)
        void Promise.allSettled([...current.inFlight])
          .then(() => current.retire())
          .catch(reportRetirementFailure)
          .finally(() => {
            draining.delete(current)
            if (!sourceReservations.has(state.name)) pruneViewHistory(state)
          })
      },
    }
  }

  const hostedStates = function* (): Generator<DirectoryState> {
    yield* directories.values()
    yield* retirements
  }

  const declaredIdOf = (state: DirectoryState): string | undefined => {
    if (state.activation !== undefined) return state.activation.config.id
    if (state.evaluated !== undefined) return state.evaluated.config.id
    return state.delegatedStationId
  }

  const declaredCredentialsOf = (config: Activation["config"]): StationCredentialDeclarations => ({
    stationId: config.id,
    credentials: credentialDeclarationsOf(config),
  })

  const hostedCredentials = (): StationCredentialDeclarations[] =>
    [...directories.values()].flatMap((state) => {
      const activation = state.activation
      return activation === undefined || activation.ownerSessionId !== undefined
        ? []
        : [declaredCredentialsOf(activation.config)]
    })

  const activationOf = (stationId: string): Activation | undefined => {
    for (const state of hostedStates()) {
      if (state.activation?.config.id === stationId) return state.activation
    }
    return undefined
  }

  const narratePrograms = (activation: Activation, failure: string | null) =>
    narrateCondition(
      writer,
      activation.config.id,
      "program-missing",
      failure,
      () => activationOf(activation.config.id) === activation,
    )

  const narrateArrival = (activation: Activation, failure: string | null) =>
    narrateCondition(
      writer,
      activation.config.id,
      "arrival-failing",
      failure,
      () => activationOf(activation.config.id) === activation,
    )

  const runsOn = (stationId: string): Activation | undefined => {
    const activation = activationOf(stationId)
    return activation?.ownerStationId === undefined ? activation : activationOf(activation.ownerStationId)
  }

  const modelGateOf = (config: StationConfig<unknown, unknown>): StationModelGate | undefined => {
    const models = config.models
    if (models === undefined) return undefined
    const programs = agentProgramsFor(config.machine)
    return {
      title: config.title,
      maxInputPerMillion: models.maxInputPerMillion,
      defaults: models.defaults,
      prices: models.prices ?? {},
      catalogOf: (programId) => {
        const program = programs.find(candidate => candidate.id === programId)
        return program === undefined ? undefined : modelCatalogShelf.catalogOf(program)
      },
    }
  }

  const modelGate = (stationId: string): StationModelGate | undefined => {
    const config = runsOn(stationId)?.config
    return config === undefined ? undefined : modelGateOf(config)
  }

  const seatOf = (stationId: string, seat: string | null) => {
    const seats = runsOn(stationId)?.config.agents?.seats
    return seat !== null && seats !== undefined && Object.hasOwn(seats, seat) ? seats[seat] : undefined
  }
  const fenceOf = (stationId: string, seat: string | null): Fence => seatOf(stationId, seat)?.fence ?? runsOn(stationId)?.config.agents ?? ALLOW_EVERYTHING
  const seatLadderOf = (stationId: string, seat: string | null): string | null => seatOf(stationId, seat)?.ladder ?? null
  const seatsOf = (stationId: string): readonly SeatFence[] => Object.entries(runsOn(stationId)?.config.agents?.seats ?? {}).map(([name, seat]) => ({ name, fence: seat.fence, ladder: seat.ladder }))

  const agentFieldsOf = (stationId: string, spawning: StationConfig<unknown, unknown> | undefined, document: StateDocument): Pick<StationRecord, "agent" | "agentLabel" | "agentIcon" | "launchPreview"> => {
    const agent = spawning?.machine.agent
    const declared = agent === undefined ? {} : declaredAgentOf(agent)
    if (spawning === undefined) return declared
    const programs = agentProgramsFor(spawning.machine)
    const station = stationAgentsOf(stationId, agent, programs, modelGateOf(spawning), spawning.agents ?? ALLOW_EVERYTHING, null)
    try {
      const choice = resolveStationChoice(document, station, NO_AGENT_OVERRIDE)
      const selected = programs.find(program => program.id === choice?.program)
      return choice === undefined || selected === undefined ? declared : {
        ...declared,
        launchPreview: resolveLaunchPreview(choice, selected, modelCatalogShelf.catalogOf(selected), pendingLaunchScope(choice)),
      }
    } catch {
      return declared
    }
  }
  const publishedAgentOf = (state: DirectoryState, config: StationConfig<unknown, unknown>) =>
    agentFieldsOf(state.owner?.stationId ?? config.id, state.owner === undefined ? config : activationOf(state.owner.stationId)?.config, writer.current())
  const publishLaunchPreviews = async (): Promise<void> => {
    if (!admitting()) return
    await writer.writeIfChanged(document => {
      let changed = false
      const stations = document.stations.map(record => {
        const activation = activationOf(record.id)
        if (activation === undefined) return record
        const stationId = activation.ownerStationId ?? record.id
        const next = agentFieldsOf(stationId, runsOn(record.id)?.config, document).launchPreview
        if (JSON.stringify(record.launchPreview) === JSON.stringify(next)) return record
        changed = true
        const { launchPreview: _previous, ...rest } = record
        return next === undefined ? rest : { ...rest, launchPreview: next }
      })
      return changed ? { ...document, stations } : undefined
    })
  }

  const fenceOfCommitting = (
    actions: readonly { state: DirectoryState; ready: ReadyVersion }[],
    leaving: ReadonlySet<DirectoryState>,
  ) => {
    const committing = new Map(actions.map(({ state, ready }) => [state, ready.config]))
    const runningOf = (stationId: string): { config: StationConfig<unknown, unknown>; ownerStationId: string | undefined } | undefined => {
      for (const state of hostedStates()) {
        const next = committing.get(state)
        if (next !== undefined) {
          if (next.id === stationId) return { config: next, ownerStationId: state.owner?.stationId }
          continue
        }
        if (leaving.has(state) || state.activation?.config.id !== stationId) continue
        return { config: state.activation.config, ownerStationId: state.activation.ownerStationId }
      }
      return undefined
    }
    return (stationId: string): Fence => {
      const running = runningOf(stationId)
      const owner = running?.ownerStationId === undefined ? running : runningOf(running.ownerStationId)
      return owner?.config.agents ?? ALLOW_EVERYTHING
    }
  }

  const requireOwnersMachine = (config: StationConfig<unknown, unknown>, ownerStationId: string): void => {
    const owner = activationOf(ownerStationId)?.config.machine
    if (owner === undefined) return
    const declared = config.machine
    const sameHost = declared.transport === "local" ? owner.transport === "local" : owner.transport === "ssh" && declared.host === owner.host
    if (!sameHost || declared.terminal.id !== owner.terminal.id) {
      ownedRefusal(config.id, `it declares ${declared.transport} with ${declared.terminal.id}; its owner "${ownerStationId}" runs ${owner.transport} with ${owner.terminal.id}, and a session-owned station runs where its owner runs`)
    }
  }

  const declaredFacts = (
    stationId: string,
  ): { machine: string; terminal: string; agent?: string } | undefined => {
    const activation = runsOn(stationId)
    if (activation === undefined) return undefined
    const agent = activation.config.machine.agent
    return {
      machine: machineId,
      terminal: activation.config.machine.terminal.id,
      ...(agent === undefined ? {} : { agent: agent.id }),
    }
  }

  const agentProgram = (stationId: string): AgentProgram | undefined => {
    const activation = runsOn(stationId)
    return activation?.programs.find(program => program.id === activation.config.machine.agent?.id)
  }

  const agentPrograms = (stationId: string): readonly AgentProgram[] => {
    return runsOn(stationId)?.programs ?? []
  }

  const resolvesAs = (stationId: string): string =>
    activationOf(stationId)?.ownerStationId ?? stationId

  const succeedsOf = (stationId: string): readonly string[] => {
    const activation = activationOf(stationId)
    return activation === undefined || activation.ownerSessionId !== undefined ? [] : activation.config.succeeds ?? []
  }

  const handoffStrategies = (): readonly HandoffStrategy[] =>
    [...directories.values()].flatMap((state) => {
      const activation = state.activation
      return activation === undefined || activation.ownerSessionId !== undefined ? [] : activation.config.handoffs ?? []
    })

  const gardenSources = (): SourceCatalogue =>
    Object.fromEntries([...directories.values()].flatMap((state) => {
      const config = state.activation?.config
      if (config === undefined || state.activation?.ownerSessionId !== undefined) return []
      return Object.entries(config.sources ?? {}).map(([name, source]) => [`${config.id}.${name}`, { shape: source.shape, params: [...source.params] }])
    }))

  const gardenRoleOf = (stationId: string): GardenRole | undefined => {
    const config = activationOf(stationId)?.config
    if (config !== undefined) return { starterBoard: config.starterBoard, childRoles: [...config.childRoles] }
    const saved = writer.current().stations.find((station) => station.id === stationId)
    return saved === undefined ? undefined : { starterBoard: UNDECLARED_ROLE.starterBoard, childRoles: [...saved.childRoles ?? []] }
  }

  const catalogGeneration = (stationId: string): object | undefined => runsOn(stationId)
  const catalogReadScope = (stationId: string, generation: object): DaemonScope | undefined => {
    const activation = runsOn(stationId)
    return activation === generation && activation.catalogScope.accepting ? activation.catalogScope : undefined
  }

  const runArrival = async (
    stationId: string,
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean },
  ): Promise<void> => {
    if (stopped) {
      throw new Error(`The station "${stationId}" is not running.`)
    }
    const activation = activationOf(stationId)
    const arrival = activation?.config.arrival
    if (activation === undefined || arrival === undefined) return
    try {
      await arrival.run(activation.handle, session, propsOf(activation))
      await narrateArrival(activation, null)
    } catch (error) {
      await narrateArrival(
        activation,
        clampDetail(
          error instanceof Error ? error.message : String(error),
          "The arrival failed.",
        ),
      )
    }
  }

  const runPrompted = async (
    stationId: string,
    event: { session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }; words: string },
  ): Promise<void> => {
    const activation = stopped ? undefined : activationOf(stationId)
    const prompted = activation?.config.prompted
    if (activation === undefined || prompted === undefined) return
    const running = Promise.resolve(prompted.run(activation.handle, event, propsOf(activation)))
    activation.inFlight.add(running)
    try {
      await running
    } finally {
      activation.inFlight.delete(running)
    }
  }

  const declarations = rememberedDeclarations()
  const sessionCapabilityGeneration = (stationId: string): string | undefined => {
    const activation = stopped ? undefined : activationOf(stationId)
    if (activation === undefined) return undefined
    return activation.activationFingerprint
  }

  const runSessionCapabilities = async (
    stationId: string,
    session: import("../../../../packages/tend/src/station-config").SessionSummary,
  ): Promise<readonly import("../../../../packages/tend/src/station-config").SessionCapabilityScope[]> => {
    const activation = stopped ? undefined : activationOf(stationId)
    if (activation === undefined) throw new Error(`The station "${stationId}" is not running.`)
    const section = activation.config.sessionCapabilities
    if (section === undefined) return []
    return await declarations.ask(activation, `forSession\n${session.id}`, session, () => propsOf(activation), (asked, props) => {
      countLoad("capability declarations")
      return section.forSession(asked, props)
    })
  }

  const runSessionMailPolicy = async (
    stationId: string,
    session: import("../../../../packages/tend/src/station-config").SessionSummary,
  ): Promise<import("../../../../packages/tend/src/station-config").SessionMailPolicy> => {
    const activation = stopped ? undefined : activationOf(stationId)
    if (activation === undefined) throw new Error(`The station "${stationId}" is not running.`)
    const section = activation.config.sessionCapabilities
    const mail = section?.mail
    const policy = section === undefined || mail === undefined ? "base"
      : await declarations.ask(activation, `mail\n${session.id}`, session, () => propsOf(activation), (asked, props) => mail.call(section, asked, props))
    if (policy !== "base" && policy !== "granted") {
      throw new Error('sessionCapabilities.mail must return "base" or "granted".')
    }
    return policy
  }

  const runGrantReview = async (
    stationId: string,
    request: import("../../../../packages/tend/src/station-config").GrantReviewRequest,
  ): Promise<unknown> => {
    const activation = stopped ? undefined : activationOf(stationId)
    if (activation === undefined) throw new Error(`The station "${stationId}" is not running to review this call.`)
    const section = activation.config.grantReview
    if (section === undefined) throw new Error(`The station "${stationId}" declares no grantReview.`)
    return await section.review(activation.handle, request, propsOf(activation))
  }

  const checkerGeneration = (stationId: string): object | undefined => stopped ? undefined : activationOf(stationId)

  const runChecker = async (
    stationId: string,
    call: import("../../../../packages/tend/src/permissions").GatedCall,
    transcript: import("../../../../packages/tend/src/permissions").CheckRequest["transcript"],
  ): Promise<unknown> => {
    const activation = stopped ? undefined : activationOf(stationId)
    if (activation === undefined) throw new Error(`The checker "${stationId}" is not running.`)
    const section = activation.config.checker
    if (section === undefined) throw new Error(`The station "${stationId}" declares no checker.`)
    return await section.check(activation.handle, { call, transcript }, propsOf(activation))
  }

  const lateRead = (call: import("../../../../packages/tend/src/permissions").GatedCall): (() => Promise<unknown>) | null => {
    if (stopped || call.via !== null || call.door !== TEND_DOOR) return null
    const caller = writer.current().stations.find((station) => station.id === call.caller.stationId)?.sessions.find((session) => session.id === call.sessionId)
    if (caller === undefined) return null
    for (const station of writer.current().stations) {
      const activation = activationOf(station.id)
      if (activation === undefined || activation.ownerSessionId !== undefined) continue
      for (const [name, action] of Object.entries(activation.config.actions ?? {})) {
        if (action.readOnly !== true || call.tool !== `actions.${station.id}.${name}`) continue
        return () => invokeAs(station.id, name, call.input, { kind: "agent", sessionId: call.sessionId, stationId: call.caller.stationId, callsign: caller.callsign })
      }
    }
    return null
  }

  const declaresSessionLifecycle = (stationId: string): boolean =>
    activationOf(stationId)?.config.sessionLifecycle !== undefined

  const requireLifecycleActivation = (stationId: string): Activation => {
    const activation = stopped ? undefined : activationOf(stationId)
    if (activation === undefined) {
      throw new Error(`The station "${stationId}" is not running.`)
    }
    return activation
  }

  const runSessionRemoval = async (
    stationId: string,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }
    },
  ): Promise<void> => {
    const activation = requireLifecycleActivation(stationId)
    const section = activation.config.sessionLifecycle
    if (section === undefined) return
    await section.remove(
      activation.handle,
      event,
      propsOf(activation),
    )
  }

  const runSessionRestore = async (
    stationId: string,
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[] },
  ): Promise<void> => {
    const activation = requireLifecycleActivation(stationId)
    const restore = activation.config.sessionLifecycle?.restore
    if (restore === undefined) return
    await restore(activation.handle, session, propsOf(activation))
  }

  const mailRelations = (stationId: string, sender: string, recipient: string): readonly string[] => {
    const activation = activationOf(stationId)
    const relations = activation?.config.mail?.relations
    if (activation === undefined || relations === undefined) return []
    return relations(sender, recipient, propsOf(activation))
  }

  const invokeAction = async (
    stationId: string,
    actionName: string,
    input: unknown,
    agent?: string | { readonly sessionId: string; readonly stationId: string; readonly callsign: string },
    start?: SessionStart,
    from?: { readonly page: string },
    signal?: AbortSignal,
  ): Promise<unknown> => {
    if (agent === undefined) return invokeAs(stationId, actionName, input, { kind: "person" }, start, from, signal)
    if (typeof agent !== "string") return invokeAs(stationId, actionName, input, { kind: "forwarded", ...agent }, start, from, signal)
    const identity = options.sessions?.resolveAgent?.(agent)
    if (identity === undefined) {
      throw new Error(
        CREDENTIAL_CANNOT_REACH,
      )
    }
    return invokeAs(stationId, actionName, input, { kind: "agent", ...identity }, start, from, signal)
  }

  const onBehalfOf = (holderId: string, use: ActionInvokeInput): { readonly station: string; readonly action: string; readonly route: CallerRoute } => {
    const target = parseActionOperation(use.operation)
    if (target === null) {
      throw new Error(`"${use.operation}" names no action; an operation reads actions.<station>.<action>.`)
    }
    const document = writer.current()
    const held = new Set(document.stations.find((station) => station.id === holderId)?.sessions.map((session) => session.id) ?? [])
    const standing = document.stations.find((station) => station.sessions.some((session) => session.id === use.as))
    const acting = standing?.sessions.find((session) => session.id === use.as)
    const isHeld = standing !== undefined && acting !== undefined &&
      (standing.id === holderId || (standing.ownerSessionId !== undefined && held.has(standing.ownerSessionId)))
    if (!isHeld) throw new Error(`The station "${holderId}" does not hold the session "${use.as}" now; it acts only for a session it holds.`)
    if (activationOf(target.station) === undefined) {
      throw new Error(`The station "${target.station}" is not hosted on this daemon; a station acts for a session only on its own daemon.`)
    }
    return { station: target.station, action: target.action, route: { kind: "on-behalf", sessionId: use.as, stationId: standing.id, callsign: acting.callsign, holderId } }
  }

  const invokeOnBehalf = async (holderId: string, use: ActionInvokeInput): Promise<unknown> => {
    const target = onBehalfOf(holderId, use)
    return invokeAs(target.station, target.action, use.input, target.route)
  }

  const checkOnBehalf = async (holderId: string, use: ActionInvokeInput): Promise<ActionCheckAnswer> => {
    try {
      const target = onBehalfOf(holderId, use)
      const call = prepareCall(target.station, target.action, use.input, target.route, undefined, undefined, undefined)
      if (call.kind !== "granted") return { ok: true }
      const check = options.sessions?.checkGrantedCall
      if (check === undefined) throw new Error("Session grant admission is unavailable on this daemon.")
      const refusal = await check(call.use)
      return refusal === null ? { ok: true } : { ok: false, refusal }
    } catch (error) {
      return { ok: false, refusal: messageOf(error) }
    }
  }

  const callerRefsOf = (route: Exclude<CallerRoute, { kind: "person" }>): readonly SessionPeerRef[] => {
    if (route.kind === "forwarded") return []
    const session = writer.current().stations.find((station) => station.id === route.stationId)?.sessions.find((entry) => entry.id === route.sessionId)
    return (session?.refs ?? []).map((ref) => ({ kind: ref.kind, id: ref.id }))
  }

  const prepareCall = (
    stationId: string,
    actionName: string,
    input: unknown,
    route: CallerRoute,
    start: SessionStart | undefined,
    from: { readonly page: string } | undefined,
    signal: AbortSignal | undefined,
  ): PreparedCall => {
    const caller: ActionCaller = route.kind === "person" ? { kind: "user" } : { kind: "agent", sessionId: route.sessionId, callsign: route.callsign, stationId: route.stationId, refs: callerRefsOf(route) }
    const agentStationId = route.kind === "person" ? undefined : route.stationId
    if (stopped) {
      throw new Error(`The station "${stationId}" is not running.`)
    }
    const activation = activationOf(stationId)
    if (activation === undefined) {
      const record = writer.current().stations.find(candidate => candidate.id === stationId)
      if (record?.conditions.some(condition => condition.kind === "building")) {
        throw new StationBuilding(stationId)
      }
      throw new Error(`The station "${stationId}" is not running. It is unloaded, or reloading after a change; its actions return when it loads again, so retry shortly, and tell the person if it stays down.`)
    }
    const actions = activation.config.actions
    const action =
      actions !== undefined && Object.hasOwn(actions, actionName)
        ? actions[actionName]
        : undefined
    if (action === undefined) {
      throw new Error(
        `The station "${stationId}" has no action "${actionName}". Its code no longer offers it; list your tools again to see what it offers now, and tell the person if the work needs it.`,
      )
    }
    const decoded = validateActionInput(action.input, input ?? {})
    const isPublished = activation.ownerSessionId === undefined
    const isForeignAgent = caller.kind === "agent" && agentStationId !== stationId
    const isDelegated = action.delegable === true && isPublished
    if (isForeignAgent && !(action.access === "all" && isPublished) && !isDelegated) {
      throw new Error(
        CREDENTIAL_CANNOT_REACH,
      )
    }
    if (route.kind === "on-behalf" && action.confirm !== undefined) {
      throw new Error(`The action "${actionName}" asks for confirmation; a station acting for a session cannot give it.`)
    }
    if (action.confirm !== undefined && decoded[action.confirm] !== true) {
      throw new Error(`The action "${actionName}" asks for confirmation: a call sets ${action.confirm}: true.`)
    }
    let agentChoice: ActionAgentChoice = { kind: "not-requested" }
    const spawning = runsOn(stationId)?.config
    if (spawning !== undefined) {
      const programs = agentProgramsFor(spawning.machine)
      const station = stationAgentsOf(resolvesAs(stationId), spawning.machine.agent, programs, modelGateOf(spawning), spawning.agents ?? ALLOW_EVERYTHING, null)
      try {
        const choice = resolveStationChoice(writer.current(), station, start === undefined ? NO_AGENT_OVERRIDE : start)
        if (choice !== undefined) {
          const program = programs.find(candidate => candidate.id === choice.program)
          if (program === undefined) throw new Error(`The station does not offer the agent "${choice.program}".`)
          agentChoice = { kind: "available", choice, preview: resolveLaunchPreview(choice, program, modelCatalogShelf.catalogOf(program), pendingLaunchScope(choice)) }
        }
      } catch (error) {
        if (start !== undefined) throw error
        agentChoice = { kind: "unavailable", reason: messageOf(error) }
      }
    } else if (start !== undefined) {
      throw new Error(`The station "${stationId}" cannot start an agent while its owner is not running.`)
    }
    const runAction = async (checked: import("../../../../packages/tend/src/permissions").CheckedCall | null): Promise<unknown> => {
      signal?.throwIfAborted()
      const stationProps = propsOf(activation)
      const props = signal === undefined ? stationProps : { ...stationProps, signal: AbortSignal.any([stationProps.signal, signal]) }
      const running = Promise.resolve(action.run(
        activation.handleFor(actorOf(caller, props), {
          kind: "action",
          action: actionName,
          caller,
          tags: action.mail === undefined ? [] : action.mail.tags,
        }, start),
        decoded as never,
        { ...props, caller, agentChoice, checked, ...(start === undefined ? {} : { start }), ...(from === undefined ? {} : { from }) },
      ))
      activation.inFlight.add(running)
      try {
        const result = await running.catch((error: unknown) => {
          const line = actionFailureLine(`actions.${stationId}.${actionName}`, error)
          logLine(line.level, line.message, error)
          throw error
        })
        return result === undefined ? {} : toJsonPaint(result, "the action result")
      } finally {
        activation.inFlight.delete(running)
        const drainedFrom = draining.get(activation)
        if (drainedFrom !== undefined && !sourceReservations.has(drainedFrom.name)) pruneViewHistory(drainedFrom)
      }
    }
    const operation = `actions.${stationId}.${actionName}`
    if (caller.kind !== "agent") return { kind: "person", operation, input: decoded, runAction }
    if (action.access === "user" && action.delegable !== true) {
      throw new Error(`The action "${actionName}" is the user's; the Tend session credential cannot reach it.`)
    }
    if (route.kind === "forwarded") return { kind: "forwarded", runAction }
    const resource = action.grantResource === undefined ? "@action" : decoded[action.grantResource]
    if (typeof resource !== "string" || agentStationId === undefined || activationOf(agentStationId) === undefined) {
      throw new Error(`The Tend session credential has no current grant for action "${actionName}".`)
    }
    const isInPersonsPlace = action.access === "user" || (isForeignAgent && action.access !== "all")
    return { kind: "granted", runAction, use: { sessionId: caller.sessionId, issuer: agentStationId,
      for: isInPersonsPlace ? "user" : "session",
      operation, resource, input: decoded, policy: action.policy ?? null,
      ...(route.kind === "on-behalf" ? { via: { kind: "on-behalf" as const, stationId: route.holderId } } : {}) } }
  }

  const invokeAs = async (
    stationId: string,
    actionName: string,
    input: unknown,
    route: CallerRoute,
    start?: SessionStart,
    from?: { readonly page: string },
    signal?: AbortSignal,
  ): Promise<unknown> => {
    signal?.throwIfAborted()
    const call = prepareCall(stationId, actionName, input, route, start, from, signal)
    if (call.kind === "person") {
      const record = options.sessions?.recordPersonCall
      return untilCancelled(record === undefined ? call.runAction(null) : record({ operation: call.operation, input: call.input }, () => call.runAction(null)), signal)
    }
    if (call.kind === "forwarded") return untilCancelled(call.runAction(null), signal)
    const admit = options.sessions?.admitGrantedCall
    if (admit === undefined) throw new Error("Session grant admission is unavailable on this daemon.")
    return untilCancelled(admit(call.use, call.runAction), signal)
  }

  const admitRemoteAgentAction: AdmitRemoteAgentAction = async (call, forward) => {
    const operation = `actions.${call.station}.${call.action}`
    const listing = (await options.remoteStations?.actionListings?.() ?? []).find((each) => each.operation === operation)
    if (listing === undefined) throw new Error(CREDENTIAL_CANNOT_REACH)
    const input = isRecord(call.input) ? call.input : {}
    if (listing.confirm !== undefined && input[listing.confirm] !== true) {
      throw new Error(`The action "${call.action}" asks for confirmation: a call sets ${listing.confirm}: true.`)
    }
    const resource = listing.grantResource === undefined ? "@action" : input[listing.grantResource]
    if (typeof resource !== "string" || activationOf(call.stationId) === undefined) {
      throw new Error(`The Tend session credential has no current grant for action "${call.action}".`)
    }
    const admit = options.sessions?.admitGrantedCall
    if (admit === undefined) throw new Error("Session grant admission is unavailable on this daemon.")
    return admit({ sessionId: call.sessionId, issuer: call.stationId, for: listing.access === "all" ? "session" : "user",
      operation, resource, input: call.input, policy: null }, () => forward())
  }

  const localStationActions = (): StationActionListing[] =>
    writer.current().stations.flatMap((station) => {
      const activation = activationOf(station.id)
      return activation === undefined || activation.ownerSessionId !== undefined ? [] : stationAgentCallableActions(activation.config)
    })

  const listStationActions = async (): Promise<StationActionListing[]> => {
    const here = localStationActions()
    const remote = await options.remoteStations?.actionListings?.() ?? []
    const local = new Set(here.map((listing) => listing.station))
    return [...here, ...remote.filter((listing) => !local.has(listing.station))]
  }

  const activationSerials = new WeakMap<Activation, number>()
  let nextActivationSerial = 0
  const activationSerialOf = (activation: Activation): number => {
    const known = activationSerials.get(activation)
    if (known !== undefined) return known
    nextActivationSerial += 1
    activationSerials.set(activation, nextActivationSerial)
    return nextActivationSerial
  }
  const actionToolsRevision = (): string => JSON.stringify(writer.current().stations.map((station) => {
    const activation = activationOf(station.id)
    return [station.id, activation === undefined ? null : activationSerialOf(activation)]
  }))

  const actionTools = (audience: ActionToolAudience) => {
    const tools: ActionTool[] = []
    for (const station of writer.current().stations) {
      const activation = activationOf(station.id)
      if (activation !== undefined) {
        tools.push(
          ...(audience.kind === "agent"
            ? station.id === audience.stationId
              ? activation.agentActionTools
              : activation.globalAgentActionTools
            : activation.actionTools),
        )
      }
    }
    return tools
  }

  const declaresRemote = (config: StationConfig): boolean =>
    machineId === "local" && config.machine.transport === "ssh"

  const evaluate = async (state: DirectoryState, fingerprint: string) => {
    try {
      const bundle = await buildStationBundle({ timers: timers,
        ...discovery,
        entryPath: state.entryPath,
        directoryName: state.name,
        stateDirectory,
      })
      const file = await readStationSettingsFile(state.directory, state.name)
      const admitted = admitStationSettings(bundle.config, file.values, state.name)
      const config = admitted.config
      if (config.machine.transport === "local" && (config.carries?.length ?? 0) > 0) {
        throw new Error(LOCAL_CARRIES_REFUSAL)
      }
      if (
        machineId === "local" &&
        config.machine.transport !== "local" &&
        options.remoteStations === undefined
      ) {
        throw new Error(
          "The station declares an ssh machine; only local({...}) is hosted until machines land.",
        )
      }
      if (machineId !== "local" && config.machine.transport !== "ssh") {
        throw new Error(
          "The synced station does not declare the remote machine that received it.",
        )
      }
      state.evaluated = {
        fingerprint,
        config,
        source: bundle.source,
        settings: admitted.settings,
      }
      const wasRemote = state.remote
      state.remote = declaresRemote(config)
      if (state.remote && !wasRemote) state.pinInspected = false
      state.failed = undefined
    } catch (error) {
      const failed = reloadFailureOf(fingerprint, error)
      state.failed = state.fingerprint === undefined ? failed : { ...failed, whole: state.fingerprint.whole }
      state.evaluated = undefined
    }
  }


  const restoreFrom = async (
    state: DirectoryState,
    pin: StationPin,
  ): Promise<StationPinRefusal | undefined> => {
    let admitted: {
      config: StationConfig
      settings: Readonly<Record<string, unknown>>
    }
    try {
      const config = await loadStationBundle({ timers, bundlePath: pin.stationPath })
      const file = await readStationSettingsFile(state.directory, state.name)
      admitted = admitStationSettings(config, file.values, state.name)
    } catch (error) {
      report(
        `[tend] pin restore for ${state.name} failed:`,
        error instanceof Error ? error.message : error,
      )
      return "invalid"
    }
    if (admitted.config.machine.transport !== "local") {
      await removeStationPin({ stateDirectory, directoryName: state.name })
      return undefined
    }
    recordView(state, {
      fingerprint: pin.fingerprint,
      activationFingerprint: pin.activationFingerprint,
      view: pin.view,
    })
    state.restored = Object.freeze({
      versionFingerprint: pin.fingerprint,
      activationFingerprint: pin.activationFingerprint,
      config: admitted.config,
      settings: admitted.settings,
      stationSource: pin.stationSource,
    })
    return undefined
  }

  const restorePinnedActivation = async (state: DirectoryState): Promise<void> => {
    const pinRead = await readStationPin({
      stateDirectory,
      directoryName: state.name,
    })
    const refusal =
      "pin" in pinRead ? await restoreFrom(state, pinRead.pin) : pinRead.refusal
    if (refusal === undefined) return
    const config = state.evaluated?.config
    if (
      config?.machine.transport === "local" &&
      writer.current().stations.some((station) => station.id === config.id)
    ) {
      state.unpinnedFrame = unpinnedActivationMessage(refusal)
    }
  }

  type Desired = {
    id: string
    title: string
    icon?: string
    actions?: StationActionFacts[]
    actionsFingerprint?: string
    childRoles?: string[]
    agent?: string
    agentLabel?: string
    agentIcon?: string
    launchPreview?: import("../../../../packages/protocol/src/agents-wire").AgentLaunchPreview
    conditions: Array<{ kind: FrameKind; detail: string }>
    real: boolean
    hasLoop: boolean
    hasArrival: boolean
    view: { href: string; fingerprint: string } | null
    ownerSessionId?: string
  }
  type ActivationAction = {
    state: DirectoryState
    ready: ReadyVersion
  }

  type ViewEntry = NonNullable<DirectoryState["views"]>[number]

  const viewEntry = (
    state: DirectoryState,
    fingerprint: string | undefined,
    activationFingerprint?: string,
  ): ViewEntry | undefined =>
    fingerprint === undefined
      ? undefined
      : state.views?.find(
          (candidate) =>
            candidate.fingerprint === fingerprint &&
            (activationFingerprint === undefined ||
              candidate.activationFingerprint === activationFingerprint),
        )

  const recordView = (state: DirectoryState, entry: ViewEntry): void => {
    if (viewEntry(state, entry.fingerprint) === undefined) {
      ;(state.views ??= []).push(entry)
    }
  }

  const viewFor = (
    state: DirectoryState,
    versionFingerprint: string | undefined,
    stationId: string,
  ): Desired["view"] => {
    const version = viewEntry(state, versionFingerprint)
    return version?.view.status !== "built"
      ? null
      : {
          href: `/v1/views/${stationId}/${version.fingerprint}`,
          fingerprint: version.fingerprint,
        }
  }

  const pruneViewHistory = (state: DirectoryState): void => {
    const versions = state.views
    if (versions === undefined) return
    state.views = keepRecentStationViews(versions, [
      state.activation?.versionFingerprint,
      state.restored?.versionFingerprint,
      state.ready?.versionFingerprint,
      ...[...draining].flatMap(([activation, owner]) => owner === state && activation.inFlight.size > 0 ? [activation.versionFingerprint] : []),
    ], options.recentViews)
  }

  let durableOwnershipClaims: readonly {
    readonly stationId: string
    readonly sourceName: string
    readonly host: string
  }[] = []

  let discoveredNames = new Set<string>()

  const standingActivationFailure = (state: DirectoryState): string | undefined => {
    const tried = state.activationAttempt
    return tried?.failure !== undefined &&
      tried.from === state.activation?.versionFingerprint &&
      tried.to === state.ready?.versionFingerprint
      ? tried.failure
      : undefined
  }

  type SourceClaim = { readonly stationId: string; readonly sourceName: string }
  const reloadClaim = (target: ReloadTarget): SourceClaim => ({
    stationId: target.ready.config.id,
    sourceName: target.state.name,
  })

  const collectClaims = (claimant?: SourceClaim): Map<string, Set<string>> => {
    const claims = new Map<string, Set<string>>()
    const add = (stationId: string | undefined, sourceName: string) => {
      if (stationId === undefined) return
      const sources = claims.get(stationId) ?? new Set<string>()
      sources.add(sourceName)
      claims.set(stationId, sources)
    }
    for (const state of directories.values()) {
      if (discoveredNames.has(state.name)) {
        if (state.evaluated?.fingerprint === state.fingerprint?.activation) {
          add(state.evaluated?.config.id, state.name)
        }
        add(state.delegatedStationId, state.name)
      }
      if (state.owner !== undefined) add(ownedStationIdOf(state.name), state.name)
      add(state.activation?.config.id, state.name)
      add(state.restored?.config.id, state.name)
    }
    for (const claim of durableOwnershipClaims) add(claim.stationId, claim.sourceName)
    for (const { claim } of sourceReservations.values()) {
      add(claim.stationId, claim.directoryName)
      add(claim.expectedStationId, claim.directoryName)
    }
    if (claimant !== undefined) add(claimant.stationId, claimant.sourceName)
    return claims
  }

  const contested = (
    claims: ReadonlyMap<string, ReadonlySet<string>>,
    stationId: string | undefined,
  ): boolean =>
    stationId !== undefined && (claims.get(stationId)?.size ?? 0) > 1

  const computeWorld = (
    reloadTarget?: ReloadTarget,
    deferredRemoteStates: ReadonlySet<DirectoryState> = new Set(),
    remoteHandoff?: DirectoryState,
    restart?: Restart,
  ): {
    desired: Desired[]
    actions: ActivationAction[]
    seenIds: Set<string>
    rehomes: Array<{ from: string; to: string }>
  } => {
    const ordered = [...directories.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    )

    const readyToRun = (state: DirectoryState): ReadyVersion | undefined => {
      if (sourceReservations.has(state.name) && installingReservedSource !== state.name) return undefined
      if (state === reloadTarget?.state) return reloadTarget.ready
      if (state === restart?.state) return restart.ready
      const halted = state.stoppedAfterFailure
      if (halted !== undefined) return state.ready !== undefined && state.ready.versionFingerprint !== halted.version.versionFingerprint ? state.ready : undefined
      if (state.activation === undefined) return state.restored ?? state.ready
      return undefined
    }
    const willRunOf = (state: DirectoryState): StationConfig | undefined =>
      readyToRun(state)?.config ?? (state.stoppedAfterFailure === undefined ? state.activation?.config : undefined)
    const isRemote = (state: DirectoryState): boolean => {
      if (state === reloadTarget?.state) return declaresRemote(reloadTarget.ready.config)
      if ((state.activation !== undefined || state.restored !== undefined) && state !== remoteHandoff) return false
      const failedSource = state.discoveryFailed !== undefined ||
        (state.failed !== undefined && state.failed.fingerprint === state.fingerprint?.activation)
      const failedBeforeDelegation = failedSource && state.delegatedStationId === undefined
      return (state.remote === true && !failedBeforeDelegation) || deferredRemoteStates.has(state)
    }
    const claimIdOf = (state: DirectoryState): string | undefined =>
      isRemote(state)
        ? deferredRemoteStates.has(state)
          ? state.delegatedStationId
          : state.evaluated?.config.id ?? state.delegatedStationId
        : willRunOf(state)?.id
    const claims = collectClaims(
      reloadTarget === undefined ? undefined : reloadClaim(reloadTarget),
    )
    const runningIds = new Set<string>()
    for (const state of ordered) {
      const runningId = state.activation?.config.id
      if (runningId !== undefined) runningIds.add(runningId)
      if (state.delegatedStationId !== undefined) {
        runningIds.add(state.delegatedStationId)
      }
    }
    for (const claim of durableOwnershipClaims) {
      runningIds.add(claim.stationId)
    }

    const desired: Desired[] = []
    const actions: ActivationAction[] = []
    const seenIds = new Set<string>()
    const rehomes: Array<{ from: string; to: string }> = []

    for (const state of ordered) {
      const current = state.fingerprint
      if (current === undefined && state.discoveryFailed === undefined) continue
      const failedCurrent = state.discoveryFailed ?? (
        state.failed?.fingerprint === current?.activation ? state.failed : undefined
      )
      const failedKind: FrameKind = failedCurrent !== undefined && "refused" in failedCurrent && failedCurrent.refused !== null ? "settings-refused" : "reload-failing"
      const willRun = willRunOf(state)
      const claimId = claimIdOf(state)
      const colliding = contested(claims, claimId)
      const owned = state.owner === undefined ? {} : { ownerSessionId: state.owner.session }
      if (isRemote(state)) {
        if (
          colliding &&
          claimId !== undefined &&
          !runningIds.has(claimId) &&
          !seenIds.has(claimId)
        ) {
          seenIds.add(claimId)
          desired.push({
            id: claimId,
            title: claimId,
            conditions: [
              {
                kind: "duplicate-id",
                detail: duplicateStationMessage(claimId),
              },
            ],
            real: false,
            hasLoop: false,
            hasArrival: false,
            view: null,
          })
        }
        continue
      }

      if (willRun === undefined) {
        const halted = state.stoppedAfterFailure
        if (halted !== undefined) {
          if (!seenIds.has(halted.stationId)) {
            seenIds.add(halted.stationId)
            desired.push({
              id: halted.stationId,
              title: halted.version.config.title,
              conditions: [{ kind: "stopped-after-failure", detail: halted.detail }],
              real: false,
              hasLoop: false,
              hasArrival: false,
              view: null,
              ...owned,
            })
          }
          continue
        }
        if (failedCurrent !== undefined) {
          const id = state.owner === undefined ? `dir:${state.name}` : ownedStationIdOf(state.name)
          if (!seenIds.has(id)) {
            seenIds.add(id)
            desired.push({
              id,
              title: state.owner === undefined ? state.name : id,
              conditions: [
                { kind: failedKind, detail: failedCurrent.message },
              ],
              real: false,
              hasLoop: false,
              hasArrival: false,
              view: null,
              ...owned,
            })
          }
        }
        continue
      }

      const ready = readyToRun(state)
      const publishedFingerprint =
        ready?.versionFingerprint ?? state.activation?.versionFingerprint
      const conditions: Array<{ kind: FrameKind; detail: string }> = []
      if (colliding) {
        conditions.push({
          kind: "duplicate-id",
          detail: duplicateStationMessage(willRun.id),
        })
      }
      if (
        failedCurrent !== undefined &&
        (state.activation !== undefined || state.restored !== undefined)
      ) {
        conditions.push({
          kind: failedKind,
          detail: failedCurrent.message,
        })
      }
      if (state === restart?.state && restart.frame !== null) conditions.push({ kind: "restarted-after-failure", detail: restart.frame })
      if (state.unpinnedFrame !== undefined) {
        conditions.push({
          kind: "unpinned-activation",
          detail: state.unpinnedFrame,
        })
      }
      const retainedView = viewEntry(state, publishedFingerprint)?.view
      const viewFailure = state.viewFailed !== undefined && state.viewFailed.fingerprint === current?.whole
        ? state.viewFailed.message
        : retainedView?.status === "failed" ? retainedView.detail : undefined
      if (failedCurrent === undefined && viewFailure !== undefined) {
        conditions.push({
          kind: "reload-failing",
          detail: viewFailure,
        })
      }
      const activationFailure = ready === undefined ? standingActivationFailure(state) : undefined
      if (activationFailure !== undefined && !conditions.some(condition => condition.kind === failedKind)) {
        conditions.push({ kind: "reload-failing", detail: activationFailure })
      }
      if (colliding) {
        if (state.activation === undefined) {
          if (!runningIds.has(willRun.id) && !seenIds.has(willRun.id)) {
            seenIds.add(willRun.id)
            desired.push({
              id: willRun.id,
              title: willRun.id,
              conditions,
              real: false,
              hasLoop: false,
              hasArrival: false,
              view: null,
              ...owned,
            })
          }
          continue
        }
        const running = state.activation.config
        if (!seenIds.has(running.id)) {
          seenIds.add(running.id)
          desired.push({
            id: running.id,
            title: running.title,
            ...(running.icon === undefined ? {} : { icon: running.icon }),
            actions: stationActionFacts(running),
            actionsFingerprint: actionSchemasFingerprint(running),
            childRoles: [...running.childRoles],
            ...publishedAgentOf(state, running),
            conditions,
            real: true,
            hasLoop: running.loop !== undefined,
            hasArrival: running.arrival !== undefined,
            view: viewFor(
              state,
              state.activation.versionFingerprint,
              running.id,
            ),
            ...owned,
          })
        }
        continue
      }

      if (ready !== undefined && (state.activation?.versionFingerprint !== ready.versionFingerprint || state === restart?.state)) {
        actions.push({ state, ready })
      }
      if (!seenIds.has(willRun.id)) {
        seenIds.add(willRun.id)
        const gravestone = `dir:${state.name}`
        if (
          writer.current().stations.some((station) => station.id === gravestone)
        ) {
          rehomes.push({ from: gravestone, to: willRun.id })
        }
        desired.push({
          id: willRun.id,
          title: willRun.title,
          ...(willRun.icon === undefined ? {} : { icon: willRun.icon }),
          actions: stationActionFacts(willRun),
          actionsFingerprint: actionSchemasFingerprint(willRun),
          childRoles: [...willRun.childRoles],
          ...publishedAgentOf(state, willRun),
          conditions,
          real: true,
          hasLoop: willRun.loop !== undefined,
          hasArrival: willRun.arrival !== undefined,
          view: viewFor(state, publishedFingerprint, willRun.id),
          ...owned,
        })
      }
    }
    return { desired, actions, seenIds, rehomes }
  }

  const reloadRefusal = (stationId: string): Error =>
    new Error(`The station "${stationId}" has no update ready to reload.`)

  const withAtomicReloadReceipt = (
    document: StateDocument,
    invocationId: string,
    receipt: StationReloadReceipt,
    binding?: string,
  ): StateDocument => {
    const invocations = Object.create(null) as Record<
      string,
      StoredInvocationAnswer
    >
    for (const [id, answer] of Object.entries(document.invocations)) {
      if (id !== invocationId) invocations[id] = answer
    }
    invocations[invocationId] = {
      outcome: "result",
      result: binding === undefined ? receipt : { ...receipt, binding },
    }
    return {
      ...document,
      invocations,
      retainedInvocations: document.retainedInvocations.includes(invocationId)
        ? document.retainedInvocations
        : [...document.retainedInvocations, invocationId],
    }
  }

  const assertReloadTarget = (target: ReloadTarget): void => {
    const { stationId, state, ready } = target
    if (
      directories.get(state.name) !== state ||
      state.directory !== target.directory ||
      state.activation?.config.id !== stationId ||
      state.activation.versionFingerprint === ready.versionFingerprint ||
      !state.views?.some(
        (view) =>
          view.fingerprint === ready.versionFingerprint &&
          view.activationFingerprint === ready.activationFingerprint,
      )
    ) {
      throw reloadRefusal(stationId)
    }
    const claims = collectClaims(reloadClaim(target))
    for (const id of new Set([stationId, ready.config.id])) {
      if (contested(claims, id)) throw new Error(duplicateStationMessage(id))
    }
  }

  const formerOwnerOf = (station: StationRecord, retiring: readonly DirectoryState[]): FormerOwner | undefined => {
    const retired = retiring.find(state => state.owner !== undefined && ownedStationIdOf(state.name) === station.id)
    return retired?.owner === undefined ? station.formerOwner : { stationId: retired.owner.stationId }
  }
  const publishWorld = async (
    reloadTarget?: ReloadTarget,
    remoteHandoff?: DirectoryState,
    deferredRemoteStates?: ReadonlySet<DirectoryState>,
    beforePersist?: () => void,
    retainedPublication?: { readonly invocationId: string; readonly binding: string; readonly fingerprint: string; readonly receipt?: StationReloadReceipt },
    restart?: Restart,
  ): Promise<{
    document: StateDocument
    receipt?: StationReloadReceipt
  }> => {
    if (reloadTarget !== undefined) assertReloadTarget(reloadTarget)
    const retained = retainedPublication ?? (reloadTarget?.retainedInvocationId === undefined ? undefined : {
      invocationId: reloadTarget.retainedInvocationId, binding: reloadTarget.retainedBinding,
      fingerprint: reloadTarget.ready.versionFingerprint, receipt: undefined,
    })
    const { desired, actions, seenIds, rehomes } = computeWorld(
      reloadTarget,
      deferredRemoteStates,
      remoteHandoff,
      restart,
    )
    for (const { from, to } of rehomes) {
      await options.rehomeSessions?.(from, to)
    }
    const reservedStationIds = new Set([...sourceReservations.values()].flatMap(({ claim }) =>
      claim.expectedStationId === undefined || installingReservedSource === claim.directoryName
        ? [] : [claim.expectedStationId, claim.stationId]))
    const prepared: PreparedActivationCommit[] = []
    let committed = false
    let started = false
    try {
      for (const action of actions) prepared.push(prepareActivationCommit(action.state, action.ready, action.state === restart?.state))
      const newActivations = new Set(prepared.flatMap(({ registryReplacement }) =>
        registryReplacement === undefined ? [] : [registryReplacement.stationId]))
      const pinActivations = actions.filter(
        ({ state, ready }) => state.restored !== ready,
      )
      const retiring = [...retirements]
      const remoteRetiring = [
        ...(remoteHandoff?.activation === undefined ? [] : [{ state: remoteHandoff, activation: remoteHandoff.activation }]),
        ...[...directories.values()].flatMap((state) =>
          state.stoppedAfterFailure === undefined || state.activation === undefined || actions.some((action) => action.state === state)
            ? [] : [{ state, activation: state.activation }]),
      ]
      const registryUpdate: AdapterRegistryUpdate = {
        removeStationIds: [
          ...retiring.flatMap((state) =>
            state.activation === undefined ? [] : [state.activation.config.id],
          ),
          ...remoteRetiring.map(({ activation }) => activation.config.id),
          ...prepared.flatMap((activation) =>
            activation.removeStationId === undefined
              ? []
              : [activation.removeStationId],
          ),
        ],
        replacements: prepared.flatMap((activation) =>
          activation.registryReplacement === undefined
            ? []
            : [activation.registryReplacement],
        ),
      }
      let registry: PreparedAdapterRegistry | undefined
      let receipt: StationReloadReceipt | undefined
      const fenceOfWorld = fenceOfCommitting(actions, new Set(remoteRetiring.map(({ state }) => state)))

      const published = await writer.writeIfChanged(
        (document: StateDocument): StateDocument | undefined => {
          const existing = new Map(
            document.stations.map((station) => [station.id, station]),
          )
          const next: StationRecord[] = desired.map((entry) => {
            const record = existing.get(entry.id)
            const preserved = (record?.conditions ?? []).filter(
              (condition) =>
                !RECONCILER_KINDS.includes(condition.kind) &&
                !((newActivations.has(entry.id) || !entry.real) && RUNNING_CODE_KINDS.includes(condition.kind)) &&
                !(condition.kind === "loop-failing" && !entry.hasLoop) &&
                !(condition.kind === "arrival-failing" && !entry.hasArrival),
            )
            const icon = entry.real ? entry.icon : record?.icon
            const actions = entry.real ? entry.actions : record?.actions
            const actionsFingerprint = entry.real ? entry.actionsFingerprint : record?.actionsFingerprint
            const childRoles = entry.real ? entry.childRoles : record?.childRoles
            const launchPreview = entry.real ? entry.launchPreview : record?.launchPreview
            return {
              id: entry.id,
              title: entry.real ? entry.title : (record?.title ?? entry.title),
              ...(icon === undefined ? {} : { icon }),
              ...(actions === undefined ? {} : { actions }),
              ...(actionsFingerprint === undefined ? {} : { actionsFingerprint }),
              ...(childRoles === undefined ? {} : { childRoles }),
              ...declaredAgentFieldsOf(entry.real ? entry : record),
              ...(launchPreview === undefined ? {} : { launchPreview }),
              updatedRevision: record?.updatedRevision ?? 0,
              ...(record?.defaults === undefined
                ? {}
                : { defaults: record.defaults }),
              draw: record?.draw ?? null,
              view: entry.real ? entry.view : null,
              conditions: [...preserved, ...entry.conditions],
              sessions: record?.sessions ?? [],
              ...(entry.ownerSessionId === undefined ? {} : { ownerSessionId: entry.ownerSessionId }),
              ...(record?.boards === undefined ? {} : { boards: record.boards }),
            }
          })
          for (const station of document.stations) {
            if (seenIds.has(station.id)) continue
            if (station.sessions.length === 0 && !reservedStationIds.has(station.id)) continue
            const { ownerSessionId: _retiredOwner, formerOwner: _formerOwner, ...retained } = station
            const formerOwner = formerOwnerOf(station, retiring)
            next.push({
              ...retained,
              ...(formerOwner === undefined ? {} : { formerOwner }),
              view: null,
              conditions: [
                ...station.conditions.filter(
                  (condition) =>
                    !RECONCILER_KINDS.includes(condition.kind) &&
                    condition.kind !== "loop-failing" &&
                    condition.kind !== "arrival-failing",
                ),
                formerOwner !== undefined && !reservedStationIds.has(station.id)
                  ? { kind: "owner-gone", detail: ownerGoneDetail(station) }
                  : {
                      kind: "station-unavailable",
                      detail: reservedStationIds.has(station.id)
                        ? "The station source is reserved for publication."
                        : `No directory declares "${station.id}" anymore.`,
                    },
              ],
            })
          }
          const stations = withLadderCrossings({ ...document, stations: next }, fenceOfWorld, options.accounts.has, seatsOf).stations
          const unchanged = sameJson(stations, document.stations)
          if (
            unchanged &&
            prepared.length === 0 &&
            retiring.length === 0 &&
            remoteRetiring.length === 0 &&
            retained === undefined
          ) {
            return undefined
          }
          let nextDocument = unchanged
            ? document
            : { ...document, stations }
          if (retained !== undefined) {
            receipt = retained.receipt ?? {
              fingerprint: retained.fingerprint,
              revision: document.revision + 1,
            }
            nextDocument = withAtomicReloadReceipt(
              nextDocument,
              retained.invocationId,
              receipt,
              retained.binding,
            )
          }
          registry = options.sessions?.prepareAdapterRegistry(
            registryUpdate,
            nextDocument,
          )
          beforePersist?.()
          return nextDocument
        },
        () => {
          registry?.commit()
          for (const state of retiring) {
            void state.activation?.retire().catch(reportRetirementFailure)
            retirements.delete(state)
          }
          for (const { state, activation } of remoteRetiring) {
            if (state.activation !== activation) continue
            void activation.retire().catch(reportRetirementFailure)
            state.activation = undefined
          }
          for (const activation of prepared) activation.commit()
          for (const action of actions) action.state.stoppedAfterFailure = undefined
          committed = true
        },
      )
      await persistActivatedPins(pinActivations)
      started = true
      for (const activation of prepared) activation.startNext()
      for (const activation of prepared) activation.drainPrevious()
      for (const state of retiring) {
        const activation = state.activation
        if (activation !== undefined) {
          void activation.retire().catch(reportRetirementFailure)
        }
      }
      for (const { activation } of remoteRetiring) {
        void activation.retire().catch(reportRetirementFailure)
      }
      return { document: published, receipt }
    } catch (error) {
      if (!committed) await Promise.allSettled(prepared.map(activation => activation.discard()))
      else {
        if (!started) for (const activation of prepared) activation.startNext()
        for (const activation of prepared) activation.drainPrevious()
      }
      throw error
    }
  }

  let admissionTail: Promise<void> = Promise.resolve()
  const admitHosting = <Result>(run: () => Promise<Result>): Promise<Result> => {
    const completion = admissionTail.then(run)
    admissionTail = completion.then(() => undefined, () => undefined)
    return completion
  }
  const admitting = (): boolean => !stopped && hostingScope.accepting
  const closeAdmission = (): void => {
    stopped = true
  }
  hostingScope.own(() => {
    closeAdmission()
    return admissionTail
  })

  const persistActivatedPins = async (
    activations: readonly ActivationAction[],
  ): Promise<void> => {
    if (machineId !== "local") return
    await Promise.all(
      activations.map(async ({ state, ready }) => {
        if (state.remote === true || state.owner !== undefined) return
        const active = state.activation
        if (
          active === undefined ||
          active.versionFingerprint !== ready.versionFingerprint
        ) {
          return
        }
        const view = viewEntry(
          state,
          ready.versionFingerprint,
          ready.activationFingerprint,
        )?.view
        if (view === undefined) return
        await writeStationPin({
          stateDirectory,
          directoryName: state.name,
          fingerprint: ready.versionFingerprint,
          activationFingerprint: ready.activationFingerprint,
          stationSource: active.stationSource,
          view,
        })
      }),
    )
  }

  const activeCollisions = new Set<string>()

  const readyEntryFor = async (
    state: DirectoryState,
    activationFingerprint: string,
    wholeFingerprint: string,
  ): Promise<ReadyVersion | undefined> => {
    const retained = state.activation ?? state.restored
    if (retained !== undefined && retained.activationFingerprint === activationFingerprint) {
      if (retained.versionFingerprint === wholeFingerprint) return retained
      try {
        const file = await readStationSettingsFile(state.directory, state.name)
        const admitted = admitStationSettings(retained.config, file.values, state.name)
        if (sameSettings(admitted.settings, retained.settings)) return retained
        return {
          versionFingerprint: wholeFingerprint,
          activationFingerprint,
          config: admitted.config,
          stationSource: retained.stationSource,
          settings: admitted.settings,
        }
      } catch (error) {
        state.failed = reloadFailureOf(activationFingerprint, error)
        return undefined
      }
    }
    if (state.evaluated !== undefined && state.evaluated.fingerprint === activationFingerprint) {
      return {
        versionFingerprint: wholeFingerprint,
        activationFingerprint,
        config: state.evaluated.config,
        stationSource: state.evaluated.source,
        settings: state.evaluated.settings,
      }
    }
    return undefined
  }

  const personDirectoryOf = (state: DirectoryState): string =>
    state.origin === "native" && state.native !== undefined
      ? state.native.overlay
      : state.directory

  const sourceRootOf = (state: DirectoryState): string =>
    state.origin === "native" ? composedStationsRoot : stationsRoot

  const composeNativeDirectory = async (
    source: string,
    overlay: string,
    composed: string,
  ): Promise<void> => {
    await mkdir(dirname(composed), { recursive: true })
    await rm(composed, { recursive: true, force: true })
    await cp(source, composed, { recursive: true, dereference: true })
    const standing = await lstat(overlay).then(
      () => true,
      (error) => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
        throw error
      },
    )
    if (standing) {
      await cp(overlay, composed, { recursive: true, dereference: true, force: true })
    }
  }

  const composeNativeStations = async (
    entries: readonly DiscoveredStationDirectory[],
  ): Promise<void> => {
    const natives = entries.filter(
      (entry) =>
        entry.origin === "native" &&
        entry.failure === undefined &&
        entry.source !== undefined &&
        entry.overlay !== undefined,
    )
    if (natives.length === 0) return
    const sources = await inspectStationDirectories(
      natives.map((entry) => entry.source!),
      discovery,
    )
    const overlays = await Promise.all(
      natives.map((entry) => fingerprintOverlayDirectory(entry.overlay!)),
    )
    const fingerprints = natives.map((entry, index) => ({
      entry,
      source: sources[index]!,
      overlayWhole: overlays[index]!,
    }))
    for (const { entry, source, overlayWhole } of fingerprints) {
      if (source.ok) {
        const previous = directories.get(entry.name)?.native
        const unchanged =
          previous !== undefined &&
          previous.source === entry.source &&
          previous.overlay === entry.overlay &&
          previous.sourceWhole === source.value.whole &&
          previous.overlayWhole === overlayWhole
        if (!unchanged) {
          await composeNativeDirectory(entry.source!, entry.overlay!, entry.directory)
          const state = directories.get(entry.name) ?? {
            name: entry.name,
            directory: entry.directory,
            entryPath: entry.entryPath,
          }
          state.native = {
            source: entry.source!,
            overlay: entry.overlay!,
            sourceWhole: source.value.whole,
            overlayWhole,
          }
          directories.set(entry.name, state)
        }
      }
    }
  }

  const discoverDeclarations = async (excludeName?: string): Promise<ReadonlySet<string> | undefined> => {
    await options.remoteStations?.ready()
    if (stopped) return
    const discovered = await discoverStationDirectories({
      stationsRoot,
      nativeStationsRoot: options.nativeStationsRoot,
      composedStationsRoot,
    })
    const found = discovered.filter(entry => entry.name !== excludeName && !sourceReservations.has(entry.name) && !isOwnedName(entry.name))
    if (stopped) return
    await composeNativeStations(found)
    if (stopped) return
    const readable = found.filter(entry => entry.failure === undefined)
    const inspected = await inspectStationDirectories(
      readable.map((entry) => entry.directory),
      discovery,
    )
    const fingerprints = new Map(readable.map((entry, index) => [entry.name, inspected[index]!]))
    if (stopped) return

    for (const entry of found) {
      const state = directories.get(entry.name) ?? {
        name: entry.name,
        directory: entry.directory,
        entryPath: entry.entryPath,
      }
      if (state.directory !== entry.directory) {
        state.directory = entry.directory
        state.entryPath = entry.entryPath
      }
      state.origin = entry.origin
      if (entry.origin !== "native") state.native = undefined
      directories.set(entry.name, state)
      if (basename(state.entryPath) !== basename(entry.entryPath)) {
        state.entryPath = join(state.directory, basename(entry.entryPath))
      }
      const owned = options.remoteStations?.ownershipForSource(entry.name)
      if (owned !== undefined && state.delegatedStationId === undefined) {
        state.delegatedStationId = owned.stationId
        state.remote = true
      }
      const result = entry.failure === undefined
        ? fingerprints.get(entry.name)!
        : { ok: false as const, message: entry.failure }
      if (!result.ok) {
        state.discoveryFailed = { message: clampDetail(result.message, "Station discovery failed.") }
        state.evaluated = undefined
        state.ready = undefined
        continue
      }
      state.discoveryFailed = undefined
      state.fingerprint = result.value
      const target = state.fingerprint.activation
      const knownConfig = state.activation?.activationFingerprint === target
        ? state.activation.config
        : state.evaluated?.fingerprint === target ? state.evaluated.config : undefined
      if (knownConfig !== undefined) state.remote = declaresRemote(knownConfig)
      const isFailedAtThisTree = (failed: NonNullable<DirectoryState["failed"]>): boolean =>
        failed.fingerprint === target &&
        (failed.whole === undefined || failed.whole === state.fingerprint!.whole)
      const alreadyKnown =
        state.activation?.activationFingerprint === target ||
        state.evaluated?.fingerprint === target ||
        (state.failed !== undefined && isFailedAtThisTree(state.failed))
      if (!alreadyKnown) {
        await evaluate(state, target)
        if (stopped) return
      }
    }
    discoveredNames = new Set(found.map(entry => entry.name))
    durableOwnershipClaims = options.remoteStations?.ownershipClaims() ?? []
    return discoveredNames
  }

  const handlingFailure = new Set<Activation>()
  const heldStationId = (state: DirectoryState): string | undefined => state.activation?.config.id ?? state.stoppedAfterFailure?.stationId
  const restartedAfterFailure = new WeakSet<StationConfig>()
  const versionOf = (activation: Activation): ReadyVersion => Object.freeze({
    versionFingerprint: activation.versionFingerprint,
    activationFingerprint: activation.activationFingerprint,
    config: activation.config,
    settings: activation.settings,
    stationSource: activation.stationSource,
  })
  const evaluatedAgain = async (state: DirectoryState, version: ReadyVersion): Promise<ReadyVersion> => {
    const config = await evaluateStationSource({ stateDirectory, prefix: "restart-", source: version.stationSource, timers })
    const admitted = admitStationSettings(config, version.settings, state.name)
    return Object.freeze({ ...version, config: admitted.config, settings: admitted.settings })
  }
  const restartFrom = async (state: DirectoryState, expected: Activation | undefined, version: ReadyVersion, frame: string | null): Promise<void> => {
    const ready = await evaluatedAgain(state, version)
    if (frame !== null) restartedAfterFailure.add(ready.config)
    await admitHosting(async () => {
      if (stopped || state.activation !== expected) return
      await publishWorld(undefined, undefined, undefined, undefined, undefined, { state, ready, frame })
    })
  }
  const stopAfterFailure = (state: DirectoryState, running: Activation, failure: string): Promise<void> => admitHosting(async () => {
    if (stopped || state.activation !== running) return
    const detail = clampDetail(`Stopped: its code failed again after a restart, with nobody listening: ${failure}`, "Stopped: its code failed again after a restart.")
    state.stoppedAfterFailure = { stationId: running.config.id, detail, version: versionOf(running) }
    await publishWorld()
  })

  const containFailure = (reason: unknown): boolean => {
    const stoppedPass = stops.stationOf(reason)
    if (stoppedPass !== undefined) {
      logLine("warn", `[tend] the "${stoppedPass}" loop pass was stopped while work it did not await was pending; that work ended with the stop:`, reason)
      return true
    }
    if (reason instanceof RetiredActivationError) {
      logLine("warn", `[tend] "${reason.stationId}" work from a retired activation stopped:`, reason)
      return true
    }
    const live = [...directories.values()].flatMap((state) => state.activation === undefined ? [] : [{ state, activation: state.activation }])
    const owningId = stationOwningFailure(reason, live.map(({ activation }) => activation.config))
    const owner = live.find(({ activation }) => activation.config.id === owningId)
    if (owner === undefined) return false
    const { state, activation } = owner
    const stationId = activation.config.id
    if (stopped || handlingFailure.has(activation)) {
      logLine("error", `[tend] the station "${stationId}" failed with nobody listening while hosting is stopping or its last failure is still handled:`, reason)
      return true
    }
    handlingFailure.add(activation)
    state.failureStack = stationStackOf(reason, activation.config, state.name)
    const failure = messageOf(reason)
    const response = restartedAfterFailure.has(activation.config)
      ? { said: "it had been restarted once, so it stays stopped", undone: "stopped", run: () => stopAfterFailure(state, activation, failure) }
      : { said: "restarting it", undone: "restarted", run: () => restartFrom(state, activation, versionOf(activation), clampDetail(`Restarted after its code failed with nobody listening: ${failure}`, "Restarted after its code failed with nobody listening.")) }
    logLine("error", `[tend] the station "${stationId}" failed with nobody listening; ${response.said}:`, reason)
    response.run()
      .catch((error: unknown) => { logLine("error", `[tend] the station "${stationId}" could not be ${response.undone}:`, error) })
      .finally(() => { handlingFailure.delete(activation) })
    return true
  }

  const restart = async (stationId: string): Promise<void> => {
    if (!admitting()) throw new Error(`The station "${stationId}" is not running.`)
    const state = [...directories.values()].find((candidate) => candidate.stoppedAfterFailure?.stationId === stationId)
    const halted = state?.stoppedAfterFailure
    if (state === undefined || halted === undefined) throw new Error(`The station "${stationId}" is not stopped.`)
    await restartFrom(state, undefined, halted.version, null)
  }

  const admitReload = <Result>(
    stationId: string,
    state: DirectoryState,
    run: () => Promise<Result>,
  ): Promise<Result> =>
    admitHosting(async () => {
      const present = await discoverDeclarations()
      if (stopped || !present?.has(state.name)) throw reloadRefusal(stationId)
      return run()
    })

  const armQuiet = (state: DirectoryState, whole: string): void => {
    if (state.quiet !== undefined) timers.clearTimeout(state.quiet.timer)
    const quiet: NonNullable<DirectoryState["quiet"]> = { whole, settled: false, timer: undefined }
    quiet.timer = timers.setTimeout(() => {
      quiet.settled = true
      tickAfterCurrent()
    }, STATION_QUIET_WINDOW_MS)
    state.quiet = quiet
  }

  const activateWhenQuiet = async (state: DirectoryState): Promise<void> => {
    const running = state.activation
    const ready = state.ready
    if (running === undefined || ready === undefined || ready.versionFingerprint === running.versionFingerprint) return
    if (ready.versionFingerprint !== state.fingerprint?.whole) return
    if (state.quiet?.whole !== ready.versionFingerprint) {
      if (machineId === "local") armQuiet(state, ready.versionFingerprint)
      return
    }
    if (!state.quiet.settled) return
    if (state.owner !== undefined || sourceReservations.has(state.name)) return
    const tried = state.activationAttempt
    if (tried?.from === running.versionFingerprint && tried.to === ready.versionFingerprint) return
    const stationId = running.config.id
    const claims = collectClaims()
    if (contested(claims, stationId) || contested(claims, ready.config.id)) return
    const attempt: NonNullable<DirectoryState["activationAttempt"]> = { from: running.versionFingerprint, to: ready.versionFingerprint }
    state.activationAttempt = attempt
    const recorded = () => recordReload(ready.config.id, state, { author: { kind: "station", id: ready.config.id }, subject: "Reloaded on its own", body: "" })
    try {
      await publishWorld(Object.freeze({ stationId, state, directory: state.directory, ready }))
    } catch (error) {
      if (state.activation !== running) {
        await recorded()
        throw error
      }
      attempt.failure = clampDetail(`The new version would not load: ${messageOf(error)}`, "The reload failed.")
      await publishWorld()
      return
    }
    await recorded()
  }

  const pass = async (mode: "local" | "full" = "full") => {
    const localOnly = mode === "local"
    const deferredRemoteStates = new Set<DirectoryState>()
    const present = await discoverDeclarations()
    if (present === undefined || stopped) return
    const kept = new Set([...present, ...sourceReservations.keys()])
    if (!pinsPruned && machineId === "local") {
      await pruneStationPins({ stateDirectory, directoryNames: kept })
      pinsPruned = true
    }
    if (!ownedRestored) {
      ownedRestored = true
      await restoreOwned()
      if (stopped) return
    }
    for (const state of ownedStates()) kept.add(state.name)

    for (const [name, state] of directories) {
      if (!kept.has(name) && state.delegatedStationId === undefined) {
        directories.delete(name)
        retirements.add(state)
        if (machineId === "local") {
          await removeStationPin({ stateDirectory, directoryName: name })
        }
      }
    }

    for (const name of present) {
      const state = directories.get(name)!
      if (state.pinInspected === true) continue
      state.pinInspected = true
      if (state.activation === undefined) {
        if (state.remote === true && state.delegatedStationId !== undefined) {
          await removeStationPin({ stateDirectory, directoryName: name })
        } else if (machineId === "local") {
          await restorePinnedActivation(state)
        }
      }
      if (stopped) return
    }

    durableOwnershipClaims = options.remoteStations?.ownershipClaims() ?? []
    const durableClaims = durableOwnershipClaims

    const claims = collectClaims()
    const declaredMachines = new Map<string, string>()
    for (const state of directories.values()) {
      if (!kept.has(state.name)) continue
      const target = state.fingerprint?.activation
      const config = sourceReservations.has(state.name)
        ? state.activation?.config
        : target !== undefined && state.evaluated?.fingerprint === target
          ? state.evaluated.config
          : state.activation?.config
      const stationId = config?.id ?? state.delegatedStationId
      if (stationId !== undefined && config !== undefined) {
        declaredMachines.set(
          stationId,
          config.machine.transport === "ssh" ? config.machine.host : "local",
        )
      }
    }
    options.machinePins?.declareMachines(declaredMachines)
    const collisions = new Map(
      [...claims]
        .filter(([, names]) => names.size > 1)
        .map(([stationId]) => [
          stationId,
          duplicateStationMessage(stationId),
        ]),
    )
    const durableStationIds = new Set(
      durableClaims.map(({ stationId }) => stationId),
    )
    for (const stationId of new Set([
      ...activeCollisions,
      ...collisions.keys(),
    ])) {
      const runningClaimants = new Set<"local" | "remote">()
      for (const state of directories.values()) {
        if (state.activation?.config.id === stationId) {
          runningClaimants.add("local")
        }
        if (state.delegatedStationId === stationId) {
          runningClaimants.add("remote")
        }
      }
      if (durableStationIds.has(stationId)) runningClaimants.add("remote")
      options.remoteStations?.setCollision(
        stationId,
        collisions.get(stationId) ?? null,
        runningClaimants.size === 1 ? [...runningClaimants][0] : undefined,
      )
    }
    activeCollisions.clear()
    for (const stationId of collisions.keys()) activeCollisions.add(stationId)

    for (const state of directories.values()) {
      if (sourceReservations.has(state.name)) continue
      const config = state.evaluated?.config
      if (
        state.delegatedStationId !== undefined &&
        config?.machine.transport === "local" &&
        config.id === state.delegatedStationId &&
        !collisions.has(config.id)
      ) {
        const suspend = options.remoteStations?.suspendStation
        if (suspend === undefined) continue
        await suspend(config.id)
        if (stopped) return
        state.delegatedStationId = undefined
      }
    }
    durableOwnershipClaims = options.remoteStations?.ownershipClaims() ?? []

    for (const name of present) {
      const state = directories.get(name)!
      if (state.discoveryFailed !== undefined) {
        if (state.delegatedStationId !== undefined) {
          options.remoteStations?.setReloadFailure(state.delegatedStationId, state.discoveryFailed.message)
        }
        continue
      }
      const fingerprint = state.fingerprint!
      const target = fingerprint.activation
      const evaluatedConfig =
        state.evaluated?.fingerprint === target
          ? state.evaluated.config
          : undefined
      if (
        state.delegatedStationId !== undefined &&
        state.failed?.fingerprint === target &&
        options.remoteStations !== undefined
      ) {
        options.remoteStations.setReloadFailure(
          state.delegatedStationId,
          state.failed.message,
        )
      }
      if (
        state.delegatedStationId !== undefined &&
        evaluatedConfig !== undefined &&
        evaluatedConfig.machine.transport !== "ssh" &&
        !collisions.has(state.delegatedStationId) &&
        !collisions.has(evaluatedConfig.id) &&
        options.remoteStations !== undefined
      ) {
        if (localOnly) {
          deferredRemoteStates.add(state)
          continue
        }
        if (
          !(await options.remoteStations.removeStation(
            state.delegatedStationId,
          ))
        ) {
          continue
        }
        if (stopped) return
        state.delegatedStationId = undefined
      }
      if (
        evaluatedConfig?.machine.transport === "ssh" &&
        state.remote === true &&
        options.remoteStations !== undefined
      ) {
        const priorLocal = state.activation?.config ?? state.restored?.config
        if (
          collisions.has(evaluatedConfig.id) ||
          (priorLocal !== undefined && collisions.has(priorLocal.id))
        ) {
          state.ready = undefined
          continue
        }
        if (localOnly) {
          state.ready = undefined
          continue
        }
        if (state.activation === undefined && state.restored !== undefined) {
          await publishWorld()
          if (stopped) return
        }
        let retirementPending = false
        const retiresRemote = state.delegatedStationId !== undefined && state.delegatedStationId !== evaluatedConfig.id
        const reckoned = await reckonCarries(state, evaluatedConfig)
        if (stopped) return
        try {
          await options.remoteStations.syncStation({
            directoryName: state.name,
            directory: state.directory,
            stationId: evaluatedConfig.id,
            title: evaluatedConfig.title,
            host: evaluatedConfig.machine.host,
            terminalId: evaluatedConfig.machine.terminal.id,
            fingerprint: fingerprint.whole,
            ...shippedSourceOf(state, fingerprint.whole),
            ...await shippedHistoryOf(evaluatedConfig.id),
            carries: reckoned.carries,
          }, state.activation === undefined && !retiresRemote ? undefined : async () => {
            if (retiresRemote) {
              if (!(await options.remoteStations!.removeStation(state.delegatedStationId!))) {
                retirementPending = true
                return false
              }
              state.delegatedStationId = undefined
            }
            if (state.activation !== undefined) {
              await publishWorld(undefined, state)
              await removeStationPin({ stateDirectory, directoryName: state.name })
            }
            assertHostingOpen()
          })
        } catch (error) {
          if (error instanceof PublicationAuthorityBusy) {
            state.ready = undefined
            continue
          }
          if (!stopped) {
            options.remoteStations.setReloadFailure(
              state.delegatedStationId ?? evaluatedConfig.id,
              clampDetail(
                error instanceof Error ? error.message : String(error),
                "The remote station could not be synchronized.",
              ),
            )
          }
          if (!(error instanceof StationSourceFailure)) throw error
          state.discoveryFailed = { message: clampDetail(error.message, "Station transfer failed.") }
          state.ready = undefined
          continue
        }
        if (stopped) return
        if (retirementPending) continue
        options.remoteStations.setReloadFailure(evaluatedConfig.id, null)
        for (const [kind, detail] of Object.entries(reckoned.frames) as Array<[CarryFrameKind, string | null]>) {
          options.remoteStations.setCarryCondition(evaluatedConfig.id, kind, detail)
        }
        state.carryDeclaration = reckoned.declaration
        state.delegatedStationId = evaluatedConfig.id
        state.ready = undefined
        continue
      }
      const activationFingerprint = fingerprint.activation
      const entryIsValid =
        state.evaluated?.fingerprint === activationFingerprint ||
        state.activation?.activationFingerprint === activationFingerprint
      if (entryIsValid) {
        const viewPath = join(state.directory, STATION_VIEW_FILENAME)
        let holdsView: boolean
        try {
          holdsView = (await stat(viewPath)).isFile()
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            Reflect.get(error, "code") === "ENOENT"
          ) {
            holdsView = false
          } else {
            state.viewFailed = {
              fingerprint: fingerprint.whole,
              message: clampDetail(
                error instanceof Error ? error.message : String(error),
                "The view could not be inspected.",
              ),
            }
            continue
          }
        }
        const alreadyBuilt = viewEntry(state, fingerprint.whole) !== undefined
        if (!holdsView) {
          recordView(state, {
            fingerprint: fingerprint.whole,
            activationFingerprint,
            view: { status: "absent" },
          })
          state.viewFailed = undefined
        } else if (
          !alreadyBuilt &&
          state.viewFailed?.fingerprint !== fingerprint.whole
        ) {
          try {
            const source = await buildStationViewModule(viewPath, undefined, viewSheets)
            recordView(state, {
              fingerprint: fingerprint.whole,
              activationFingerprint,
              view: { status: "built", source },
            })
            state.viewFailed = undefined
          } catch (error) {
            state.viewFailed = {
              fingerprint: fingerprint.whole,
              message: clampDetail(
                error instanceof Error ? error.message : String(error),
                "The view could not be built.",
              ),
            }
            if (state.activation === undefined && state.restored === undefined) {
              recordView(state, {
                fingerprint: fingerprint.whole,
                activationFingerprint,
                view: { status: "failed", detail: state.viewFailed.message },
              })
            }
          }
        }
      }
      const readyEntry = await (options.mainThread ?? UNWATCHED).phase(`the station build of "${name}"`, () => readyEntryFor(state, activationFingerprint, fingerprint.whole))
      if (
        readyEntry !== undefined &&
        viewEntry(state, fingerprint.whole, activationFingerprint) !== undefined
      ) {
        state.ready = Object.freeze({
          versionFingerprint: fingerprint.whole,
          activationFingerprint,
          config: readyEntry.config,
          stationSource: readyEntry.stationSource,
          settings: readyEntry.settings,
        })
      }
    }

    for (const [name, state] of directories) {
      if (kept.has(name)) continue
      const renamed =
        state.delegatedStationId !== undefined &&
        [...directories.entries()].some(
          ([candidateName, candidate]) =>
            present.has(candidateName) &&
            candidate.delegatedStationId === state.delegatedStationId,
        )
      if (
        !renamed &&
        state.delegatedStationId !== undefined &&
        options.remoteStations !== undefined
      ) {
        if (localOnly) {
          deferredRemoteStates.add(state)
          continue
        }
        if (
          !(await options.remoteStations.removeStation(
            state.delegatedStationId,
          ))
        ) {
          continue
        }
        if (stopped) return
      }
      directories.delete(name)
      retirements.add(state)
    }

    const reconciledSourceSet = new Set(kept)
    const reconciledSources = [...kept]
    for (const claim of durableClaims) {
      if (
        collisions.has(claim.stationId) &&
        !reconciledSourceSet.has(claim.sourceName)
      ) {
        reconciledSources.push(claim.sourceName)
        reconciledSourceSet.add(claim.sourceName)
      }
    }
    if (!localOnly) {
      const localSources = [...directories.values()].flatMap(state => {
        const config = state.evaluated?.fingerprint === state.fingerprint?.activation
          ? state.evaluated?.config
          : undefined
        return present.has(state.name) && config?.machine.transport === "local" && !collisions.has(config.id)
          ? [{ sourceName: state.name, stationId: config.id }]
          : []
      })
      await options.remoteStations?.reconcileSources(reconciledSources, localSources)
      if (stopped) return
    }
    await publishWorld(
      undefined,
      undefined,
      localOnly ? deferredRemoteStates : undefined,
    )
    for (const state of [...directories.values()]) {
      if (stopped) return
      await (options.mainThread ?? UNWATCHED).phase(`the station load of "${state.name}"`, () => activateWhenQuiet(state))
    }
    for (const state of directories.values()) {
      if (!sourceReservations.has(state.name)) pruneViewHistory(state)
    }
  }

  const firstLive = Promise.withResolvers<void>()
  let live = false
  const markLive = (): void => {
    if (!admitting()) return
    if (!live) void viewSheets.prune().catch(reportReconciliationFailureSafely)
    live = true
    firstLive.resolve()
    queueSendingHome(writer.current())
  }
  const failingBuilds = new Set<string>()
  const showBuildFailing = (error: unknown): Promise<void> => admitHosting(async () => {
    if (!admitting() || live) return
    const detail = `This station's build failed: ${messageOf(error)} Tend keeps retrying it.`
    await writer.writeIfChanged(document => {
      let changed = false
      const stations: StationRecord[] = document.stations.map(record => {
        const building = record.conditions.some(condition => condition.kind === "building")
        if (activationOf(record.id) !== undefined || (!building && !failingBuilds.has(record.id))) return record
        failingBuilds.add(record.id)
        const conditions = [
          ...record.conditions.filter(condition => condition.kind !== "building" && condition.kind !== "reload-failing"),
          { kind: "reload-failing" as const, detail },
        ]
        if (JSON.stringify(conditions) === JSON.stringify(record.conditions)) return record
        changed = true
        return { ...record, conditions }
      })
      return changed ? { ...document, stations } : undefined
    })
  })

  const runPass = (run: () => Promise<void>): Promise<void> => {
    if (!admitting()) return Promise.resolve()
    if (current !== null) return current
    const tracked: Promise<void> = admitHosting(() => (options.mainThread ?? UNWATCHED).during("hosting stations pass", run)).then(markLive).finally(() => {
      if (current === tracked) current = null
    })
    current = tracked
    return tracked
  }

  const tick = (): Promise<void> => runPass(() => pass())
  const tickAfterCurrent = (): void => {
    const passing = current
    void (passing === null ? tick() : passing.then(tick, tick)).catch(reportReconciliationFailureSafely)
  }
  options.remoteStations?.onResyncWanted?.(tickAfterCurrent)

  const latch = (error: unknown): void => {
    if (stopped && error instanceof StationDiscoveryWorkerCancelled) return
    latchedFailure = { error }
  }
  const reportLatchedFailure = (): void => {
    if (latchedFailure === undefined) return
    const { error } = latchedFailure
    latchedFailure = undefined
    reportReconciliationFailureSafely(error)
  }

  const reconcileBeforeServing = (): Promise<void> => {
    if (beforeServing !== undefined) return beforeServing
    if (!admitting()) return Promise.resolve()
    if (current !== null) {
      beforeServing = current
      return beforeServing
    }
    const local = Promise.withResolvers<void>()
    beforeServing = local.promise
    let localReconciled = false
    const complete = runPass(async () => {
      try {
        await pass("local")
        localReconciled = true
        markLive()
        local.resolve()
      } catch (error) {
        local.reject(error)
        throw error
      }
      if (options.remoteStations !== undefined) await pass("full")
    })
    void complete.then(() => undefined, (error: unknown) => {
      if (localReconciled) latch(error)
    })
    return beforeServing
  }

  const markStationsBuilding = async (): Promise<void> => {
    if (!admitting()) return
    await writer.writeIfChanged(document => {
      let changed = false
      const stations: StationRecord[] = document.stations.map(record => {
        if (record.conditions.some(condition => condition.kind === "building")) return record
        changed = true
        return { ...record, conditions: [...record.conditions, { kind: "building", detail: "Building this station; it goes live when its build finishes." }] }
      })
      return changed ? { ...document, stations } : undefined
    })
  }

  const observe = (running: Promise<void>): Effect.Effect<void> =>
    Effect.async<void>((resume) => {
      const settled = running.then(() => undefined, (error: unknown) => { latch(error) })
      void settled.then(() => resume(Effect.void))
      return Effect.promise(() => settled)
    })

  const wait = (delayMs: number): Effect.Effect<void, unknown> =>
    Effect.async<void, unknown>((resume) => {
      try {
        const timer = timers.setTimeout(() => resume(Effect.void), delayMs)
        return Effect.sync(() => timers.clearTimeout(timer))
      } catch (error) {
        resume(Effect.fail(error))
      }
    })

  const startPolling = (): void => {
    if (!admitting() || pollingStarted || pollIntervalMs === 0) return
    pollingStarted = true
    hostingScope.runFork(Effect.gen(function*() {
      reportLatchedFailure()
      while (admitting()) {
        const running = current
        if (running !== null) {
          yield* observe(running)
          reportLatchedFailure()
          continue
        }
        const waited = yield* Effect.either(wait(pollIntervalMs))
        if (Either.isLeft(waited)) {
          reportReconciliationFailureSafely(waited.left)
          return
        }
        if (!admitting()) return
        if (options.leaseOpen()) continue
        yield* observe(runPass(() => pass()))
        reportLatchedFailure()
      }
    }).pipe(Effect.ensuring(Effect.sync(reportLatchedFailure))))
  }

  const views: ViewStore = {
    get: (stationId, fingerprint) => {
      for (const state of hostedStates()) {
        if (
          state.activation?.config.id !== stationId &&
          state.evaluated?.config.id !== stationId
        ) {
          continue
        }
        const view = viewEntry(state, fingerprint)?.view
        if (view?.status === "built") return view.source
      }
      return undefined
    },
  }

  const assertPublicationOwner = (owner: SourcePublicationOwner): void => {
    if (!publicationOwners.has(owner)) throw new Error("The source publication owner is not admitted by this host.")
  }
  const ownedReservation = (owner: SourcePublicationOwner, handle: SourcePublicationReservation): PublicationReservation => {
    assertPublicationOwner(owner)
    const held = [...sourceReservations.values()].find(entry => entry.handle === handle)
    if (held === undefined) throw new Error("The source publication reservation is not held by this host.")
    if (held.owner !== owner) throw new Error("The source publication reservation belongs to another owner.")
    return held
  }
  const assertHostingOpen = (): void => {
    if (!admitting()) throw new Error("Station hosting is closed.")
  }
  const createSourcePublicationOwner = (): SourcePublicationOwner => {
    assertHostingOpen()
    const owner = Object.freeze({}) as SourcePublicationOwner
    publicationOwners.add(owner)
    return owner
  }
  const reserveSourcePublication = async (owner: SourcePublicationOwner, input: SourcePublicationClaim): Promise<SourcePublicationReservation> => {
    assertPublicationOwner(owner)
    assertHostingOpen()
    const claim = Object.freeze({ ...input, parentIdentity: Object.freeze({ ...input.parentIdentity }) })
    return admitHosting(async () => {
      assertHostingOpen()
      if (machineId !== "local") throw new Error("Source publication reservations require local hosting.")
      if (!isValidDirectoryName(claim.directoryName) ||
          !isStationId(claim.stationId) || !isVersionFingerprint(claim.requestKey) ||
          (claim.expectedStationId !== undefined && !isStationId(claim.expectedStationId)) ||
          ![claim.parentIdentity.device, claim.parentIdentity.inode].every(value => /^(0|[1-9][0-9]{0,19})$/.test(value))) throw new Error("The source publication reservation claim is invalid.")
      const previous = sourceReservations.get(claim.directoryName)
      if (previous !== undefined) {
        const prior = previous.claim
        if (previous.owner === owner && prior.stationId === claim.stationId && prior.expectedStationId === claim.expectedStationId && prior.requestKey === claim.requestKey &&
            sameIdentity(prior.parentIdentity, claim.parentIdentity)) return previous.handle
        throw new Error("The source destination is already reserved.")
      }
      if ([...sourceReservations.values()].some(held => held.owner === owner && held.claim.requestKey === claim.requestKey)) throw new Error("The source publication request is already reserved for another destination.")
      if (sourceReservations.size >= 64) throw new Error("The source publication reservation capacity is exhausted.")
      const handle = Object.freeze({}) as SourcePublicationReservation
      sourceReservations.set(claim.directoryName, { owner, handle, claim })
      return handle
    })
  }
  const releaseSourcePublication = async (owner: SourcePublicationOwner, handle: SourcePublicationReservation): Promise<void> => {
    const held = ownedReservation(owner, handle)
    assertHostingOpen()
    return admitHosting(async () => {
      assertHostingOpen()
      const current = sourceReservations.get(held.claim.directoryName)
      if (current !== undefined && current !== held) throw new Error("The source publication reservation has been replaced.")
      sourceReservations.delete(held.claim.directoryName)
    })
  }

  const installPreparedCreate = async (input: PreparedStationCreate): Promise<StationReloadReceipt> => {
    const { directoryName, filesystem, publishSource } = input
    const refuse = (detail: string): never => { throw new Error(`The prepared station cannot be installed: ${detail}.`) }
    const assertOpen = () => { if (!admitting()) refuse("hosting is closed") }
    assertOpen()
    const source = decodeCapturedStationSource(input.source)
    const generation = {
      ...input.generation,
      stationSource: Buffer.from(input.generation.stationSource),
      view: { ...input.generation.view },
      fingerprints: { ...input.generation.fingerprints },
    }
    const expectedParent = { ...input.expectedParentIdentity }
    const suppliedReservation = input.reservation === undefined ? undefined : { ...input.reservation }
    const publishedSource = input.publishedSource === undefined ? undefined : structuredClone(input.publishedSource)
    return admitHosting(async () => {
      assertOpen()
      const canonicalStationsRoot = await realpath(stationsRoot)
      const destination = join(canonicalStationsRoot, directoryName)
      const remote = generation.config.machine.transport === "ssh"
      if (machineId !== "local" || (remote && !options.remoteStations?.publicationReceipt)) refuse("the declared execution host is unavailable")
      if (!isValidDirectoryName(directoryName)) refuse("the directory name is invalid")
      if (generation.buildId !== TEND_BUILD_ID) refuse("the generation belongs to another build")
      if (!isVersionFingerprint(generation.fingerprints.whole) || !isVersionFingerprint(generation.fingerprints.activation)) refuse("ordinary fingerprints are invalid")
      if (generation.view.status === "failed" && generation.view.detail.length > MAXIMUM_PIN_VIEW_DETAIL_LENGTH) refuse("the view diagnostic exceeds its limit")
      const permittedReservation = suppliedReservation === undefined ? undefined : ownedReservation(suppliedReservation.owner, suppliedReservation.handle)
      if (remote && permittedReservation === undefined) refuse("remote publication requires its reservation")
      if (publishedSource !== undefined && permittedReservation === undefined) refuse("recorded publication requires its reservation")
      if (permittedReservation !== undefined &&
          (permittedReservation.claim.directoryName !== directoryName || permittedReservation.claim.stationId !== generation.config.id ||
           !sameIdentity(permittedReservation.claim.parentIdentity, expectedParent))) refuse("the reservation does not match this destination generation")
      const assertReservation = () => {
        if (sourceReservations.get(directoryName) !== permittedReservation) refuse("the destination is reserved or its reservation was released")
      }
      assertReservation()
      const inspectParent = () => {
        const parent = filesystem.openRoot(realpathSync(stationsRoot))
        try { if (!sameIdentity(filesystem.identity(parent), expectedParent)) refuse("the destination parent changed") }
        catch (error) { parent.close(); throw error }
        return parent
      }
      const assertAbsent = async () => {
        inspectParent().close()
        const occupied = await lstat(destination).then(() => true, error => {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
          throw error
        })
        if (occupied) refuse("the destination is already owned")
        inspectParent().close()
      }
      const assertClaims = () => {
        assertReservation()
        const remoteOwner = options.remoteStations?.ownershipForSource(directoryName)
        const resumedRemote = remote && publishedSource !== undefined && permittedReservation !== undefined && remoteOwner?.stationId === generation.config.id
        const durableHolder = durableOwnershipClaims.find(claim => claim.sourceName === directoryName && (!resumedRemote || claim.stationId !== generation.config.id))
        if (durableHolder !== undefined) throw stationHeldElsewhere(directoryName, durableHolder.host)
        if (directories.has(directoryName) || (remoteOwner !== undefined && !resumedRemote)) refuse("the destination is already owned")
        const claims = collectClaims({ stationId: generation.config.id, sourceName: directoryName })
        if (contested(claims, generation.config.id)) throw new Error(duplicateStationMessage(generation.config.id))
      }
      const assertDestination = (record: RecordedSourceTree) => {
        const recordedFiles = decodeCapturedStationSource(record.source).files
        const parent = inspectParent()
        try {
          if (record.name !== directoryName || !sameIdentity(record.parentIdentity, expectedParent)) refuse("publication returned a different destination")
          const directory = filesystem.openDirectory(parent, directoryName)
          try {
            const inspected = filesystem.inspectTree(directory)
            if (!sameIdentity(inspected.identity, record.treeIdentity)) refuse("the destination tree changed")
            if (!sameFiles(inspected.source.files, source.files) ||
                !sameFiles(recordedFiles, source.files) ||
                !sameList(inspected.directories, record.directories)) refuse("the destination contents changed")
          } finally { directory.close() }
        } finally { parent.close() }
      }
      const assertLanding = async () => {
        if (publishedSource === undefined) await assertAbsent()
        else assertDestination(publishedSource)
      }
      await assertLanding()
      await discoverDeclarations(directoryName)
      assertOpen()
      assertClaims()
      await assertLanding()
      assertClaims()
      assertOpen()
      const record = publishedSource ?? await publishSource!()
      assertOpen()
      assertDestination(record)
      await discoverDeclarations(directoryName)
      assertOpen()
      assertClaims()
      const [actual] = await fingerprintStationDirectories([destination], discovery)
      assertOpen()
      assertDestination(record)
      if (actual?.whole !== generation.fingerprints.whole || actual.activation !== generation.fingerprints.activation) refuse("ordinary fingerprints changed")
      const state: DirectoryState = {
        name: directoryName,
        directory: destination,
        entryPath: join(destination, STATION_ENTRY_FILENAME),
        fingerprint: actual,
        evaluated: { fingerprint: actual.activation, config: generation.config, source: generation.stationSource, settings: Object.freeze({}) },
        ready: Object.freeze({ versionFingerprint: actual.whole, activationFingerprint: actual.activation, config: generation.config, stationSource: generation.stationSource, settings: Object.freeze({}) }),
        views: [{ fingerprint: actual.whole, activationFingerprint: actual.activation, view: generation.view }],
        pinInspected: true,
      }
      directories.set(directoryName, state)
      discoveredNames.add(directoryName)
      installingReservedSource = directoryName
      try {
        if (generation.config.machine.transport === "ssh") {
          state.remote = true; state.delegatedStationId = generation.config.id
          await options.remoteStations!.syncStation({ directoryName, directory: destination, stationId: generation.config.id,
            title: generation.config.title, host: generation.config.machine.host, terminalId: generation.config.machine.terminal.id, fingerprint: actual.whole,
            ...shippedSourceOf(state, actual.whole), ...await shippedHistoryOf(generation.config.id),
            carries: (await reckonCarries(state, generation.config)).carries })
          assertOpen(); assertDestination(record); assertReservation()
          const key = permittedReservation!.claim.requestKey
          const receipt = await options.remoteStations!.publicationReceipt!(generation.config.id, actual.whole, `publication-${key}`)
          assertOpen(); assertDestination(record); assertReservation()
          if (receipt.fingerprint !== actual.whole || receipt.machine === "local" || !receipt.machine || !Number.isSafeInteger(receipt.revision) || receipt.revision < 1 ||
              !["absent", "built", "failed"].includes(receipt.viewStatus)) refuse("the declared host returned an invalid receipt")
          return receipt
        }
        const published = await publishWorld(undefined, undefined, undefined, () => assertDestination(record))
        if (state.activation?.config !== generation.config || state.activation.versionFingerprint !== actual.whole) refuse("the retained generation did not activate")
        return { fingerprint: actual.whole, revision: published.document.revision }
      } catch (error) {
        if (state.activation === undefined) {
          directories.delete(directoryName)
          discoveredNames.delete(directoryName)
        }
        throw error
      } finally {
        installingReservedSource = undefined
      }
    })
  }

  const reconcileReleasedSource = async (directoryName: string): Promise<void> => {
    if (!isValidDirectoryName(directoryName)) throw new Error("The source directory is invalid.")
    return admitHosting(async () => {
      assertHostingOpen()
      if (sourceReservations.has(directoryName) || directories.get(directoryName)?.activation) return
      await pass("local")
    })
  }
  const preflightReplacement = async (input: StationReplacementPreflight): Promise<{ readonly status: "ready" } | ReplacementRejection> => {
    const { directoryName, expectedStationId, expectedSourceDigest, filesystem } = input
    const parentIdentity = { ...input.expectedParentIdentity }
    return admitHosting(async () => {
      assertHostingOpen()
      if (machineId !== "local" || !isValidDirectoryName(directoryName) ||
          !isStationId(expectedStationId) || !/^[0-9a-f]{64}$/.test(expectedSourceDigest)) throw new Error("The replacement preflight is invalid.")
      if (sourceReservations.has(directoryName)) throw new Error("The source destination is already reserved.")
      const held = directories.get(directoryName)
      if (held !== undefined && held.origin === "native") return { status: "rejected", reason: "native" }
      const remoteOwner = options.remoteStations?.publicationOwnershipForSource?.(directoryName)
      if ((held === undefined ? undefined : heldStationId(held)) !== expectedStationId && remoteOwner?.stationId !== expectedStationId) return { status: "rejected", reason: "expected-station" }
      if (remoteOwner && !isSameDirectory(remoteOwner.sourceDirectory, join(realpathSync(stationsRoot), directoryName))) return { status: "rejected", reason: "ownership" }
      if (!remoteOwner && (options.remoteStations?.ownershipForSource(directoryName) !== undefined || durableOwnershipClaims.some(claim => claim.sourceName === directoryName))) return { status: "rejected", reason: "ownership" }
      const parent = filesystem.openRoot(realpathSync(stationsRoot))
      try {
        if (!sameIdentity(filesystem.identity(parent), parentIdentity)) throw new Error("The replacement destination root changed.")
        const directory = filesystem.openDirectory(parent, directoryName)
        try {
          if (filesystem.inspectTree(directory).source.sourceDigest !== expectedSourceDigest) return { status: "rejected", reason: "expected-source" }
        } finally { directory.close() }
      } finally { parent.close() }
      return { status: "ready" }
    })
  }
  let sourceFilesystem: StationSourceFilesystem | undefined
  const sourceFilesystemOf = (): StationSourceFilesystem => (sourceFilesystem ??= (options.openSourceFilesystem ?? openStationSourceFilesystem)())
  hostingScope.own(() => { sourceFilesystem?.close(); sourceFilesystem = undefined })
  const readSourceTree = (root: string, directoryName: string): StationSourceInspection => {
    const canonicalRoot = realpathSync(root)
    try {
      const filesystem = sourceFilesystemOf()
      const parent = filesystem.openRoot(canonicalRoot)
      try {
        const directory = filesystem.openDirectory(parent, directoryName)
        try { return { status: "ready", directoryName, source: filesystem.inspectTree(directory).source } }
        finally { directory.close() }
      } finally { parent.close() }
    } catch (error) {
      return { status: "unavailable", reason: `the source at ${join(canonicalRoot, directoryName)} is not publishable: ${messageOf(error)}` }
    }
  }
  const recordReload = async (
    stationId: string,
    state: DirectoryState,
    entry: { readonly author: StationChangeAuthor; readonly subject: string; readonly body: string },
  ): Promise<void> => {
    if (options.changes === undefined || machineId !== "local") return
    const inspected = readSourceTree(sourceRootOf(state), state.name)
    const to = inspected.status === "ready" ? { sourceDigest: inspected.source.sourceDigest, manifest: inspected.source.manifest } : null
    const unreadable = inspected.status === "ready" ? [] : [`The tree could not be read as a source: ${inspected.reason}.`]
    await options.changes.record({ stationId, requestId: `reload-${options.randomId()}`, author: entry.author,
      subject: entry.subject, body: [entry.body, ...unreadable].filter(part => part.length > 0).join("\n\n"),
      from: await options.changes.reading(stationId), to })
  }
  const carrySlotClaims = (): ReadonlyMap<string, ReadonlySet<string>> => {
    const claims = new Map<string, Set<string>>()
    for (const state of directories.values()) {
      const config = state.evaluated?.config
      if (config === undefined || !discoveredNames.has(state.name)) continue
      for (const { slot } of config.carries ?? []) claims.set(slot, (claims.get(slot) ?? new Set()).add(config.id))
    }
    return claims
  }

  const carryRootsReal = async (): Promise<readonly string[]> =>
    Promise.all(options.carryRoots.map(root => realpath(root).catch(() => root)))

  const reckonCarries = async (state: DirectoryState, config: StationConfig): Promise<{
    readonly carries: readonly StationCarry[]
    readonly declaration: string
    readonly frames: Readonly<Record<CarryFrameKind, string | null>>
  }> => {
    const declared = config.carries ?? []
    const claims = carrySlotClaims()
    const roots = await carryRootsReal()
    const refused: string[] = []
    const admitted: Array<{ readonly from: string; readonly slot: string; readonly requestsTo: string; readonly real: string }> = []
    for (const { from, slot, requestsTo } of declared) {
      if ((claims.get(slot)?.size ?? 0) > 1) {
        refused.push(duplicateCarrySlotMessage(slot))
        continue
      }
      const real = await realpath(isAbsolute(from) ? from : join(stationsRoot, from)).catch(() => undefined)
      if (real === undefined) refused.push(`${from} does not exist`)
      else if (!roots.some(root => isUnder(real, root))) refused.push(`${from} is outside the carry roots`)
      else admitted.push({ from, slot, requestsTo, real })
    }
    const results = await inspectCarriedTrees(
      admitted.map(({ slot, real }) => ({ from: real, previous: state.carriedTrees?.get(slot) ?? null })),
      discovery,
    ).catch((error: unknown) => {
      refused.push(`the carried trees could not be read: ${error instanceof Error ? error.message : String(error)}`)
      return []
    })
    const carries: StationCarry[] = []
    const trees = new Map<string, CarriedTree>()
    const skipped: string[] = []
    const announced: string[] = []
    const carried: Array<readonly [string, string]> = []
    for (const [index, { from, slot, requestsTo, real }] of admitted.entries()) {
      const result = results[index]
      if (result === undefined) continue
      if (!result.ok) {
        refused.push(result.message)
        continue
      }
      trees.set(slot, result.value)
      carries.push({ ...result.value, slot, from: real, requestsTo })
      if (result.value.skipped.length > 0) {
        const count = result.value.skipped.length
        skipped.push(`${count} symlink${count === 1 ? "" : "s"} in ${slot}: ${result.value.skipped.join(", ")}`)
      }
      const files = result.value.files.length
      announced.push(`${from} → ${slot}, ${files.toLocaleString("en-US")} file${files === 1 ? "" : "s"}`)
      carried.push([from, slot])
    }
    const declaration = JSON.stringify(carried)
    const changed = (state.carryDeclaration ?? "[]") !== declaration
    state.carriedTrees = trees
    state.carries = carries
    const detail = (lines: readonly string[]): string | null =>
      lines.length === 0 ? null : clampDetail(lines.join("; "), "The carry was refused.")
    return {
      carries,
      declaration,
      frames: {
        "carry-refused": detail(refused),
        "carry-skipped": detail(skipped),
        "carry-declared": changed ? detail(announced) ?? "No trees are carried." : null,
      },
    }
  }

  const shippedHistoryOf = async (stationId: string): Promise<{ history?: readonly StationChange[] }> => {
    if (options.changes === undefined) return {}
    const history = shippableStationHistory(await options.changes.history(stationId))
    return history.length === 0 ? {} : { history }
  }
  const shippedSourceOf = (state: DirectoryState, fingerprint: string): { source?: ShippedSource } => {
    if (state.shippedSource?.fingerprint !== fingerprint) {
      const inspected = readSourceTree(sourceRootOf(state), state.name)
      if (inspected.status !== "ready") return {}
      state.shippedSource = { fingerprint, source: { destinationName: state.name, sourceDigest: inspected.source.sourceDigest, manifest: inspected.source.manifest } }
    }
    return { source: state.shippedSource.source }
  }
  const ownedRefusal = (stationId: string, detail: string): never => {
    throw new Error(`The session-owned station "${stationId}" cannot be activated: ${detail}.`)
  }
  const ownedRecordsPath = join(stateDirectory, OWNED_STATIONS_FILENAME)
  const readOwnedRecords = async (): Promise<OwnedStationRecord[]> => {
    let text: string
    try {
      text = await readFile(ownedRecordsPath, "utf8")
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return []
      throw error
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = undefined
    }
    if (!Array.isArray(parsed) || !parsed.every(isOwnedStationRecord)) {
      report(`[tend] the owned-station records at ${ownedRecordsPath} are invalid and were set aside.`)
      return []
    }
    return parsed
  }
  const writeOwnedRecords = (records: readonly OwnedStationRecord[]): Promise<void> => writeOwnerFile(ownedRecordsPath, JSON.stringify(records, null, 2), 0o600)
  const recordOwned = async (record: OwnedStationRecord): Promise<void> => {
    const others = (await readOwnedRecords()).filter(held => held.stationId !== record.stationId)
    await writeOwnedRecords([...others, record])
  }
  const dropOwnedRecord = async (stationId: string): Promise<void> => {
    const records = await readOwnedRecords()
    const kept = records.filter(held => held.stationId !== stationId)
    if (kept.length !== records.length) await writeOwnedRecords(kept)
  }
  const sessionsStanding = (document: StateDocument): Set<string> =>
    new Set(document.stations.flatMap(station => station.sessions.map(session => session.id)))
  const inspectOwnedTree = async (directory: string, stationId: string): Promise<string> => {
    const refuse = (detail: string): never => ownedRefusal(stationId, detail)
    if (!isAbsolute(directory)) refuse("the directory must be an absolute path")
    const canonical = await realpath(directory).catch(() => refuse(`there is no directory at ${directory}`))
    const [root, state] = await Promise.all([
      realpath(stationsRoot).catch(() => stationsRoot),
      realpath(stateDirectory).catch(() => stateDirectory),
    ])
    if (isUnder(canonical, root)) refuse("the directory is under the stations root, where a declaration activates by discovery")
    if (isUnder(canonical, state)) refuse("the directory is under the daemon's state directory")
    const entryName = await stationEntryNameInDirectory(canonical)
    if (entryName === undefined) refuse("the directory holds no tend.station.ts")
    try {
      const filesystem = sourceFilesystemOf()
      const opened = filesystem.openRoot(canonical)
      try {
        filesystem.inspectTree(opened)
      } finally {
        opened.close()
      }
    } catch (error) {
      refuse(`the tree is not publishable: ${messageOf(error)}`)
    }
    return canonical
  }
  const fingerprintOwned = async (canonical: string): Promise<DirectoryFingerprint> =>
    (await fingerprintStationDirectories([canonical], discovery))[0]!
  const buildOwned = async (canonical: string, stationId: string, fingerprint: DirectoryFingerprint): Promise<ReadyVersion> => {
    const refuse = (detail: string): never => ownedRefusal(stationId, detail)
    const found = await stationEntryNameInDirectory(canonical)
    const entryName = found === undefined ? refuse("the directory holds no tend.station.ts") : found
    const bundle = await buildStationBundle({ timers: timers,
      ...discovery,
      entryPath: join(canonical, entryName),
      directoryName: `owned-${stationId}`,
      stateDirectory,
    })
    const config = bundle.config
    if (config.id !== stationId) refuse(`the tree declares "${config.id}"`)
    if (config.loop !== undefined) refuse("a session-owned station declares no loop")
    if (config.stationHealth !== undefined) refuse("a session-owned station does not hear station health")
    if (machineId === "local" && config.machine.transport !== "local") {
      refuse("a session-owned station runs where its owner runs; this daemon hosts local({...}) declarations")
    }
    if (machineId !== "local" && config.machine.transport !== "ssh") {
      refuse("the synced station does not declare the remote machine that received it")
    }
    return Object.freeze({
      versionFingerprint: fingerprint.whole,
      activationFingerprint: fingerprint.activation,
      config,
      stationSource: bundle.source,
      settings: Object.freeze({}),
    })
  }
  const seedOwned = (
    state: DirectoryState,
    canonical: string,
    fingerprint: DirectoryFingerprint,
    ready: ReadyVersion,
  ): void => {
    state.directory = canonical
    state.entryPath = join(canonical, STATION_ENTRY_FILENAME)
    state.fingerprint = fingerprint
    state.evaluated = { fingerprint: fingerprint.activation, config: ready.config, source: ready.stationSource, settings: ready.settings }
    state.ready = ready
    state.failed = undefined
    state.discoveryFailed = undefined
    recordView(state, { fingerprint: fingerprint.whole, activationFingerprint: fingerprint.activation, view: { status: "absent" } })
  }
  const failureMessage = (error: unknown, fallback: string): string => clampDetail(messageOf(error), fallback)
  const hostOwned = async (callerStationId: string, input: StationHostInput, lease: MutationLease): Promise<StationHostReceipt> => {
    lease.assertLive()
    assertHostingOpen()
    const { directory, owner, expectedStationId } = input
    if (!isStationId(expectedStationId)) throw new Error("The session-owned station id is invalid.")
    const refuse = (detail: string): never => ownedRefusal(expectedStationId, detail)
    if (owner.stationId !== callerStationId) refuse(`the owner is named as "${owner.stationId}", but "${callerStationId}" is asking`)
    return admitHosting(async () => {
      assertHostingOpen()
      lease.assertLive()
      const ownerStation = writer.current().stations.find(station => station.id === callerStationId)
      if (!ownerStation?.sessions.some(session => session.id === owner.session)) {
        refuse(`the session "${owner.session}" is not in "${callerStationId}"`)
      }
      const name = ownedNameOf(expectedStationId)
      const existing = directories.get(name)
      if (existing !== undefined && existing.owner?.session !== owner.session) refuse("it is already activated for another session")
      const ownedBySession = [...directories.values()].filter(state => state !== existing && state.owner?.session === owner.session)
      if (ownedBySession.length >= ownedStationsPerOwner) {
        refuse(`the session "${owner.session}" already owns ${ownedStationsPerOwner} stations`)
      }
      const canonical = await inspectOwnedTree(directory, expectedStationId)
      assertHostingOpen()
      lease.assertLive()
      const fingerprint = await fingerprintOwned(canonical)
      const standing = existing?.activation
      if (existing !== undefined && standing?.versionFingerprint === fingerprint.whole) {
        existing.directory = canonical
        existing.entryPath = join(canonical, STATION_ENTRY_FILENAME)
        return { stationId: expectedStationId, fingerprint: fingerprint.whole, revision: writer.current().revision }
      }
      let ready: ReadyVersion
      try {
        ready = await buildOwned(canonical, expectedStationId, fingerprint)
        requireOwnersMachine(ready.config, callerStationId)
      } catch (error) {
        if (existing !== undefined) {
          existing.fingerprint = fingerprint
          existing.failed = reloadFailureOf(fingerprint.activation, error)
          existing.discoveryFailed = undefined
          await publishWorld()
        }
        throw error
      }
      assertHostingOpen()
      lease.assertLive()
      if (contested(collectClaims({ stationId: expectedStationId, sourceName: name }), expectedStationId)) {
        throw new Error(duplicateStationMessage(expectedStationId))
      }
      const state: DirectoryState = existing ?? {
        name,
        directory: canonical,
        entryPath: join(canonical, STATION_ENTRY_FILENAME),
        pinInspected: true,
        owner: { session: owner.session, stationId: callerStationId },
      }
      const previous = { directory: state.directory, entryPath: state.entryPath, fingerprint: state.fingerprint,
        evaluated: state.evaluated, ready: state.ready, views: state.views, failed: state.failed, discoveryFailed: state.discoveryFailed }
      seedOwned(state, canonical, fingerprint, ready)
      directories.set(name, state)
      try {
        const target: ReloadTarget | undefined = standing === undefined
          ? undefined
          : Object.freeze({ stationId: expectedStationId, state, directory: canonical, ready })
        const published = await publishWorld(target)
        if (state.activation?.versionFingerprint !== fingerprint.whole) refuse("the activation did not take")
        await recordOwned({ stationId: expectedStationId, directory: canonical, owner: { session: owner.session, stationId: callerStationId }, fingerprint: fingerprint.whole })
        return { stationId: expectedStationId, fingerprint: fingerprint.whole, revision: published.document.revision }
      } catch (error) {
        if (state.activation === undefined) directories.delete(name)
        else if (state.activation === standing) Object.assign(state, previous)
        throw error
      }
    })
  }
  const restoreOwned = async (): Promise<void> => {
    const records = await readOwnedRecords()
    if (records.length === 0) return
    const standing = sessionsStanding(writer.current())
    const kept: OwnedStationRecord[] = []
    for (const record of records) {
      if (stopped) return
      if (!standing.has(record.owner.session)) continue
      kept.push(record)
      const name = ownedNameOf(record.stationId)
      if (directories.has(name)) continue
      const state: DirectoryState = {
        name,
        directory: record.directory,
        entryPath: join(record.directory, STATION_ENTRY_FILENAME),
        pinInspected: true,
        owner: { session: record.owner.session, stationId: record.owner.stationId },
      }
      directories.set(name, state)
      try {
        const canonical = await inspectOwnedTree(record.directory, record.stationId)
        const fingerprint = await fingerprintOwned(canonical)
        state.directory = canonical
        state.entryPath = join(canonical, STATION_ENTRY_FILENAME)
        state.fingerprint = fingerprint
        try {
          const built = await buildOwned(canonical, record.stationId, fingerprint)
          requireOwnersMachine(built.config, record.owner.stationId)
          seedOwned(state, canonical, fingerprint, built)
        } catch (error) {
          state.failed = reloadFailureOf(fingerprint.activation, error)
        }
      } catch (error) {
        state.discoveryFailed = { message: failureMessage(error, "Station discovery failed.") }
      }
    }
    if (kept.length !== records.length) await writeOwnedRecords(kept)
  }
  const ownedStates = (): DirectoryState[] => [...directories.values()].filter(state => state.owner !== undefined)
  const orphanedOwned = (document: StateDocument): DirectoryState[] => {
    const owned = ownedStates()
    if (owned.length === 0) return owned
    const standing = sessionsStanding(document)
    return owned.filter(state => !standing.has(state.owner!.session))
  }
  const retireOwned = async (state: DirectoryState): Promise<void> => {
    directories.delete(state.name)
    retirements.add(state)
    await dropOwnedRecord(ownedStationIdOf(state.name))
  }
  let retiringOrphans = false
  const retireOrphanedOwned = (): Promise<void> => admitHosting(async () => {
    retiringOrphans = false
    if (!admitting()) return
    const orphans = orphanedOwned(writer.current())
    if (orphans.length === 0) return
    for (const state of orphans) await retireOwned(state)
    await publishWorld()
  })
  const homeOf = (shell: StationRecord, session: SessionRecord): string | undefined =>
    [...[...(session.movedFrom ?? [])].reverse(), session.lifecycleOwner?.stationId, shell.formerOwner?.stationId ?? undefined]
      .find((id): id is string => id !== undefined && id !== shell.id && declaredFacts(id) !== undefined)
  const sendOccupantsHome = async (shell: StationRecord, running: boolean): Promise<void> => {
    const send = options.sendHome
    if (send === undefined) return
    for (const session of shell.sessions) {
      if (session.alive && !running) continue
      const home = homeOf(shell, session)
      if (home === undefined) continue
      await send(session.id, home).catch((error: unknown) =>
        report(`[tend] "${session.id}" could not go home from "${shell.id}" to "${home}":`, error))
    }
  }
  const clearShell = async (stationId: string): Promise<SessionRecord[]> => {
    const shell = writer.current().stations.find(station => station.id === stationId && isShell(station))
    if (shell !== undefined) await sendOccupantsHome(shell, true)
    await publishWorld()
    return writer.current().stations.find(station => station.id === stationId)?.sessions ?? []
  }
  const wantsSendingHome = (document: StateDocument): boolean =>
    document.stations.some(station => isShell(station) &&
      (station.sessions.length === 0 || station.sessions.some(session => !session.alive && homeOf(station, session) !== undefined)))
  let sendingHome = false
  const sendRestingHome = (): Promise<void> => admitHosting(async () => {
    sendingHome = false
    if (!admitting()) return
    for (const shell of writer.current().stations.filter(isShell)) await sendOccupantsHome(shell, false)
    await publishWorld()
  })
  const queueSendingHome = (document: StateDocument): void => {
    if (sendingHome || !admitting() || options.sendHome === undefined || !wantsSendingHome(document)) return
    sendingHome = true
    void sendRestingHome().catch(reportReconciliationFailureSafely)
  }
  const sendHome = (stationId: string): Promise<void> => admitHosting(async () => {
    assertHostingOpen()
    if (!writer.current().stations.some(station => station.id === stationId && isShell(station))) {
      throw new Error(`The station "${stationId}" has no sessions to send home: its owner is not gone.`)
    }
    const stays = await clearShell(stationId)
    if (stays.length > 0) throw new Error(`${namesOf(stays)} found no station to go home to; move them by hand.`)
  })
  const releaseOwned = async (callerStationId: string, input: StationReleaseInput, lease: MutationLease): Promise<void> => {
    lease.assertLive()
    assertHostingOpen()
    const { stationId } = input
    if (!isStationId(stationId)) throw new Error("The session-owned station id is invalid.")
    const refuse = (detail: string): never => {
      throw new Error(`The session-owned station "${stationId}" cannot be released: ${detail}.`)
    }
    return admitHosting(async () => {
      assertHostingOpen()
      lease.assertLive()
      const document = writer.current()
      const state = directories.get(ownedNameOf(stationId))
      if (state?.owner === undefined) {
        const standing = document.stations.find(station => station.id === stationId)
        if (standing === undefined) return
        if (standing.formerOwner === undefined) refuse("it is not session-owned")
        if (standing.formerOwner?.stationId === null) refuse("an older build left it without naming its owner, and its sessions go home as they rest")
        if (standing.formerOwner?.stationId !== callerStationId) refuse(`its owner is gone and "${callerStationId}" did not own it`)
        const stays = await clearShell(stationId)
        if (stays.length > 0) refuse(`${namesOf(stays)} found no station to go home to`)
        return
      }
      const owner = state.owner.session
      const caller = document.stations.find(station => station.id === callerStationId)
      if (!caller?.sessions.some(session => session.id === owner)) refuse(`its owner "${owner}" is not in "${callerStationId}"`)
      await retireOwned(state)
      await publishWorld()
    })
  }
  const previewChoicesOf = (document: StateDocument): string => JSON.stringify([
    document.agents?.default,
    document.stations.map(station => [station.id, station.defaults?.agent]),
  ])
  let previewChoices = previewChoicesOf(writer.current())
  hostingScope.own(writer.subscribe(document => {
    const next = previewChoicesOf(document)
    if (next === previewChoices) return
    previewChoices = next
    refreshLaunchPreviews()
  }))
  hostingScope.own(writer.subscribe(queueSendingHome))
  hostingScope.own(writer.subscribe(document => {
    if (retiringOrphans || !admitting() || orphanedOwned(document).length === 0) return
    retiringOrphans = true
    void retireOrphanedOwned().catch(reportReconciliationFailureSafely)
  }))
  const inspectSource = async (input: { readonly stationId: string }): Promise<StationSourceInspection> => {
    const { stationId } = input
    return admitHosting(async () => {
      assertHostingOpen()
      if (machineId !== "local") return { status: "unavailable", reason: "only the configuration owner reads a station's source" }
      const directoryName =
        [...directories].find(([, state]) => heldStationId(state) === stationId || state.delegatedStationId === stationId)?.[0] ??
        options.remoteStations?.ownershipClaims().find(claim => claim.stationId === stationId)?.sourceName ??
        durableOwnershipClaims.find(claim => claim.stationId === stationId)?.sourceName
      if (directoryName === undefined) return { status: "unavailable", reason: `no running station "${stationId}"` }
      const state = directories.get(directoryName)
      return readSourceTree(state === undefined ? stationsRoot : sourceRootOf(state), directoryName)
    })
  }
  const onDiskReady = (stationId: string): string | undefined => {
    const state = [...directories.values()].find((candidate) => candidate.activation?.config.id === stationId)
    const ready = state?.ready
    return ready !== undefined &&
      ready.versionFingerprint === state?.fingerprint?.whole &&
      ready.versionFingerprint !== state.activation?.versionFingerprint
      ? ready.versionFingerprint
      : undefined
  }
  const reloadTo = async (stationId: string, expectedFingerprint: string, retainedInvocationId: string | undefined): Promise<StationReloadReceipt> => {
    const state = [...directories.values()].find(
      (candidate) => candidate.activation?.config.id === stationId,
    )
    const active = state?.activation
    if (
      state !== undefined &&
      active?.versionFingerprint === expectedFingerprint
    ) {
      return admitReload(stationId, state, async () => {
        if (contested(collectClaims(), stationId)) throw new Error(duplicateStationMessage(stationId))
        const running = state.activation
        if (running?.versionFingerprint !== expectedFingerprint) throw reloadRefusal(stationId)
        await persistActivatedPins([
          {
            state,
            ready: versionOf(running),
          },
        ])
        state.unpinnedFrame = undefined
        if (retainedInvocationId !== undefined) {
          let receipt: StationReloadReceipt | undefined
          await writer.write((document) => {
            if (
              state.activation?.versionFingerprint !== expectedFingerprint
            ) {
              throw reloadRefusal(stationId)
            }
            receipt = {
              fingerprint: expectedFingerprint,
              revision: document.revision + 1,
            }
            return withAtomicReloadReceipt(
              document,
              retainedInvocationId,
              receipt,
            )
          })
          return receipt!
        }
        return {
          fingerprint: expectedFingerprint,
          revision: writer.current().revision,
        }
      })
    }
    const ready = state?.ready
    if (
      state === undefined ||
      ready === undefined ||
      ready.versionFingerprint === active?.versionFingerprint
    ) {
      throw reloadRefusal(stationId)
    }
    if (ready.versionFingerprint !== expectedFingerprint) {
      throw new Error(`The station "${stationId}" has ${ready.versionFingerprint} ready to reload, not ${expectedFingerprint}.`)
    }
    const target: ReloadTarget = Object.freeze({
      stationId,
      state,
      directory: state.directory,
      ready,
      retainedInvocationId,
    })
    return admitReload(stationId, target.state, async () => {
      const published = await publishWorld(target)
      const installed = target.state.activation
      if (
        installed === undefined ||
        installed.versionFingerprint !== target.ready.versionFingerprint ||
        installed.config !== target.ready.config
      ) {
        throw reloadRefusal(stationId)
      }
      await recordReload(installed.config.id, target.state, { author: { kind: "user" }, subject: "Reloaded from disk", body: "" })
      return published.receipt ?? {
        fingerprint: installed.versionFingerprint,
        revision: published.document.revision,
      }
    })
  }
  const stationRow = (state: DirectoryState): StationRow => {
    const config =
      state.activation !== undefined
        ? state.activation.config
        : state.evaluated?.config
    const settings =
      state.activation !== undefined
        ? state.activation.settings
        : state.evaluated?.settings
    const declared = config === undefined ? undefined : config.settings
    const stationId = declaredIdOf(state)
    const row: StationRow = {
      name: state.name,
      origin: state.origin === undefined ? "written" : state.origin,
      ...(stationId === undefined ? {} : { stationId }),
      ...(config === undefined ? {} : { title: config.title }),
    }
    const schema = state.failed?.refused ?? declared
    const withSettings =
      schema === undefined
        ? row
        : {
            ...row,
            settings: {
              schema,
              values: settings === undefined ? {} : settings,
              file: settingsFileOf(personDirectoryOf(state)),
            },
          }
    return state.failed !== undefined && state.failed.refused !== null
      ? { ...withSettings, needsSetup: state.failed.message }
      : withSettings
  }
  const stations = (): StationRow[] =>
    [...directories.values()]
      .filter((state) => !isOwnedName(state.name))
      .map(stationRow)
      .sort((left, right) => left.name.localeCompare(right.name))
  const stationIdOfState = (state: DirectoryState): string =>
    heldStationId(state) ?? state.evaluated?.config.id ?? `dir:${state.name}`
  const health = (): StationHealth[] => {
    const held = new Map([...directories.values()].filter((state) => state.owner === undefined).map((state) => [stationIdOfState(state), state]))
    return options.writer.current().stations
      .filter((record) => record.ownerSessionId === undefined)
      .map((record) => {
        const state = held.get(record.id)
        return {
          stationId: record.id,
          title: record.title,
          destinationName: state?.name ?? null,
          activation: state?.activation === undefined ? null : { fingerprint: state.activation.versionFingerprint },
          conditions: record.conditions.map(({ kind, detail }) => ({ kind, detail })),
          stack: record.conditions.some(({ kind }) => FRAME_TRAITS[kind].thrown) ? state?.failureStack ?? [] : [],
        }
      })
  }
  const healthChanges: StationHealthSignal | undefined = options.servedSnapshots === undefined
    ? undefined
    : stationHealthChanges({ served: options.servedSnapshots, health })
  const currentFailure = (state: DirectoryState): string | undefined => {
    if (state.discoveryFailed !== undefined) return state.discoveryFailed.message
    const failed = state.failed
    return failed !== undefined && failed.fingerprint === state.fingerprint?.activation
      ? failed.message
      : undefined
  }
  const copyStationIntoUserRoot = async (source: string, name: string): Promise<void> => {
    const destination = join(stationsRoot, name)
    const temporary = join(stationsRoot, `.customize-${name}-${options.randomId()}`)
    try {
      await cp(source, temporary, { recursive: true, dereference: true })
      const overlay = await lstat(destination).then(() => true, error => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
        throw error
      })
      if (overlay) {
        await cp(destination, temporary, { recursive: true, dereference: true, force: true })
      }
      await rm(destination, { recursive: true, force: true })
      await rename(temporary, destination)
    } catch (error) {
      await rm(temporary, { recursive: true, force: true })
      throw error
    }
  }
  const customizeStation = async (name: string): Promise<void> => {
    const state = directories.get(name)
    if (state === undefined || state.origin !== "native" || options.nativeStationsRoot === undefined) {
      throw new Error(`The station "${name}" is not a shipped station.`)
    }
    const destination = join(stationsRoot, name)
    const standingEntry = await stationEntryNameInDirectory(destination)
    if (standingEntry !== undefined) {
      throw new Error(`The station "${name}" already has a copy in the stations directory.`)
    }
    await copyStationIntoUserRoot(join(options.nativeStationsRoot, name), name)
    await tick()
  }
  const configureStation = async (name: string, values: unknown): Promise<void> => {
    const state = directories.get(name)
    if (state === undefined) throw new Error(`There is no station named "${name}".`)
    const schema = state.failed?.refused ?? (state.activation?.config ?? state.evaluated?.config)?.settings
    if (schema === undefined) {
      throw new Error(`"${name}" has no evaluated definition to configure against.`)
    }
    settingsOf(schema, values, name)
    const directory = personDirectoryOf(state)
    await mkdir(directory, { recursive: true })
    const destination = settingsFileOf(directory)
    const temporary = join(directory, `.settings-${options.randomId()}.json.tmp`)
    try {
      await writeFile(temporary, `${JSON.stringify(values, null, 2)}\n`, { mode: 0o600 })
      await rename(temporary, destination)
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
    await tick()
  }
  const installPreparedReplacement = async (input: PreparedStationReplacement): Promise<StationReplacementResult> => {
    const { directoryName, filesystem, expectedStationId, preparedDirectory, publishSource, requestKey } = input
    const nativeStation = directories.get(directoryName)
    if (nativeStation !== undefined && nativeStation.origin === "native") {
      throw new Error("A shipped station cannot be replaced; customize it first.")
    }
    const source = decodeCapturedStationSource(input.source)
    const expected = structuredClone(input.expectedSource)
    const oldSource = decodeCapturedStationSource(expected.source)
    const preparedSource = structuredClone(input.preparedSource)
    const recovery = input.recovery === undefined ? undefined : { ...input.recovery }
    const parentIdentity = { ...input.expectedParentIdentity }
    const reservation = { ...input.reservation }
    const generation = { ...input.generation, stationSource: Buffer.from(input.generation.stationSource),
      view: { ...input.generation.view }, fingerprints: { ...input.generation.fingerprints } }
    const key = JSON.stringify(["station-source-replacement", requestKey])
    const binding = JSON.stringify([directoryName, expectedStationId, expected.name,
      expected.parentIdentity.device, expected.parentIdentity.inode, expected.treeIdentity.device, expected.treeIdentity.inode,
      oldSource.sourceDigest, expected.directories, parentIdentity.device, parentIdentity.inode, source.sourceDigest,
      generation.config.id, generation.buildId, generation.fingerprints.whole, generation.fingerprints.activation])
    const change = input.change === undefined ? undefined : structuredClone(input.change)
    const recorded = async <Receipt extends StationReloadReceipt>(receipt: Receipt): Promise<Receipt> => {
      if (options.changes === undefined || change === undefined) return receipt
      await options.changes.record({ stationId: generation.config.id, requestId: change.requestId, author: change.author,
        subject: change.subject, body: change.body,
        from: { sourceDigest: oldSource.sourceDigest, manifest: oldSource.manifest }, to: { sourceDigest: source.sourceDigest, manifest: source.manifest } })
      return receipt
    }
    const refuse = (detail: string): never => { throw new Error(`The prepared station cannot be replaced: ${detail}.`) }
    let canReject = false
    let refusal: { error: Error; reason: ReplacementRejectionReason } | undefined
    const reject = (reason: ReplacementRejectionReason, detail: string): never => {
      if (!canReject) return refuse(detail)
      refusal = { error: new Error(detail), reason }
      throw refusal.error
    }
    return admitHosting(async () => {
      assertHostingOpen()
      const remote = generation.config.machine.transport === "ssh"
      if (machineId !== "local" || (remote && !options.remoteStations?.publicationReceipt)) refuse("the declared execution host is unavailable")
      if (!isValidDirectoryName(directoryName) || generation.buildId !== TEND_BUILD_ID) refuse("the directory or build is invalid")
      if (generation.view.status === "failed") refuse("the replacement view did not build")
      if (recovery !== undefined && recovery.layout !== "unchanged" && recovery.layout !== "exchanged") refuse("the recovery layout is invalid")
      if (!isVersionFingerprint(generation.fingerprints.whole) || !isVersionFingerprint(generation.fingerprints.activation)) refuse("ordinary fingerprints are invalid")
      const held = ownedReservation(reservation.owner, reservation.handle)
      if (held.claim.directoryName !== directoryName || held.claim.stationId !== generation.config.id ||
          held.claim.requestKey !== requestKey || !sameIdentity(held.claim.parentIdentity, parentIdentity) ||
          (held.claim.expectedStationId !== undefined && held.claim.expectedStationId !== expectedStationId) ||
          (recovery !== undefined && held.claim.expectedStationId === undefined)) refuse("the reservation does not match")
      const prior = writer.current().invocations[key]
      let retainedReceipt: StationReloadReceipt | undefined
      if (prior !== undefined) {
        const result = prior.outcome === "result" && typeof prior.result === "object" && prior.result !== null &&
          !Array.isArray(prior.result) ? prior.result as Record<string, unknown> : undefined
        if (result?.binding !== binding || result?.fingerprint !== generation.fingerprints.whole ||
            typeof result?.revision !== "number" || !Number.isSafeInteger(result.revision) || result.revision < 1) return refuse("the retained witness does not match")
        retainedReceipt = { fingerprint: result.fingerprint, revision: result.revision }
        if (remote) {
          if (typeof result.machine !== "string" || result.machine === "local" || !["absent", "built", "failed"].includes(result.viewStatus as string)) return refuse("the retained remote witness is invalid")
          retainedReceipt = { ...retainedReceipt, machine: result.machine, viewStatus: result.viewStatus as "absent" | "built" | "failed" }
        }
        if (recovery === undefined) return recorded(retainedReceipt)
      }
      canReject = prior === undefined && recovery?.layout !== "exchanged"
      const priorState = directories.get(directoryName)
      const existing: DirectoryState = priorState ?? { name: directoryName,
        directory: join(realpathSync(stationsRoot), directoryName), entryPath: join(realpathSync(stationsRoot), directoryName, STATION_ENTRY_FILENAME), pinInspected: true }
      const oldActivation = existing.activation
      const oldRemote = options.remoteStations?.publicationOwnershipForSource?.(directoryName)
      if (oldRemote && (!isSameDirectory(oldRemote.sourceDirectory, existing.directory) || !options.remoteStations?.retirePublication)) reject("ownership", "the previous execution host cannot be retired")
      if (heldStationId(existing) !== expectedStationId &&
          oldRemote?.stationId !== expectedStationId &&
          !(recovery?.layout === "exchanged" && oldRemote?.stationId === generation.config.id && oldRemote.fingerprint === generation.fingerprints.whole) &&
          !(recovery !== undefined && retainedReceipt !== undefined && oldActivation?.config.id === generation.config.id &&
            oldActivation.versionFingerprint === generation.fingerprints.whole)) {
        if (recovery === undefined || oldActivation !== undefined) reject("expected-station", "the expected station is not active here")
      }
      if (recovery !== undefined && oldActivation === undefined && oldRemote === undefined && retainedReceipt === undefined) {
        const inspected = await readStationPin({ stateDirectory, directoryName })
        if (!("pin" in inspected)) return refuse("recovery has no prior activated pin or retained witness")
        const config = await loadStationBundle({ timers, bundlePath: inspected.pin.stationPath })
        const file = await readStationSettingsFile(existing.directory, directoryName)
        const admitted = admitStationSettings(config, file.values, directoryName)
        if (admitted.config.machine.transport !== "local" || admitted.config.id !== expectedStationId) reject("expected-station", "the prior activated pin does not match the expected station")
      }
      let inserted = false
      const assertClaims = () => {
        assertHostingOpen()
        if (sourceReservations.get(directoryName) !== held || directories.get(directoryName) !== (inserted ? existing : priorState) ||
            existing.activation !== oldActivation) refuse("the active owner changed")
        const currentRemote = options.remoteStations?.publicationOwnershipForSource?.(directoryName)
        if (JSON.stringify(currentRemote) !== JSON.stringify(oldRemote)) refuse("the remote owner changed")
        if (!oldRemote && (options.remoteStations?.ownershipForSource(directoryName) !== undefined ||
            durableOwnershipClaims.some(claim => claim.sourceName === directoryName))) reject("ownership", "the destination has remote custody")
        const claims = collectClaims({ sourceName: directoryName, stationId: generation.config.id })
        for (const id of new Set([expectedStationId, generation.config.id])) {
          if ([...(claims.get(id) ?? [])].some(name => name !== directoryName)) reject("ownership", duplicateStationMessage(id))
        }
      }
      const exchanged = recovery?.layout === "exchanged"
      const canonicalRecord = exchanged ? { ...preparedSource, name: expected.name, parentIdentity: expected.parentIdentity } : expected
      const stagedRecord = exchanged ? { ...expected, name: preparedSource.name, parentIdentity: preparedSource.parentIdentity } : preparedSource
      const canonicalSource = exchanged ? source : oldSource
      const stagedSource = exchanged ? oldSource : source
      const inspectCanonical = (record: RecordedSourceTree, contents: CapturedStationSource) => {
        const parent = filesystem.openRoot(realpathSync(stationsRoot))
        try {
          if (record.name !== directoryName || !sameIdentity(record.parentIdentity, parentIdentity) ||
              !sameIdentity(filesystem.identity(parent), parentIdentity)) refuse("the destination parent changed")
          const directory = filesystem.openDirectory(parent, directoryName)
          try {
            const inspected = filesystem.inspectTree(directory)
            if (!sameIdentity(inspected.identity, record.treeIdentity) ||
                !sameFiles(inspected.source.files, contents.files) ||
                !sameFiles(record.source.files, contents.files) ||
                !sameList(inspected.directories, record.directories)) refuse("the destination tree or contents changed")
          } finally { directory.close() }
        } finally { parent.close() }
      }
      const assertPrepared = () => {
        const parent = filesystem.openRoot(dirname(preparedDirectory))
        try {
          if (basename(preparedDirectory) !== stagedRecord.name ||
              !sameIdentity(filesystem.identity(parent), stagedRecord.parentIdentity)) refuse("the prepared source parent changed")
        } finally { parent.close() }
        const directory = filesystem.openRoot(preparedDirectory)
        try {
          const inspected = filesystem.inspectTree(directory)
          if (!sameIdentity(inspected.identity, stagedRecord.treeIdentity) ||
              !sameList(inspected.directories, stagedRecord.directories) ||
              !sameFiles(inspected.source.files, stagedSource.files)) refuse("the prepared source changed")
        } finally { directory.close() }
      }
      if (!sameFiles(preparedSource.source.files, source.files)) refuse("the prepared source changed")
      inspectCanonical(canonicalRecord, canonicalSource)
      await discoverDeclarations(directoryName)
      assertClaims()
      assertPrepared()
      const fingerprintDirectory = exchanged ? join(realpathSync(stationsRoot), directoryName) : preparedDirectory
      const [actual] = await fingerprintStationDirectories([fingerprintDirectory], discovery)
      if (actual?.whole !== generation.fingerprints.whole || actual.activation !== generation.fingerprints.activation) refuse("ordinary fingerprints changed")
      assertClaims()
      assertPrepared()
      inspectCanonical(canonicalRecord, canonicalSource)
      canReject = false
      if (oldActivation?.versionFingerprint === actual.whole && oldActivation.config.id === generation.config.id &&
          (recovery !== undefined || oldSource.sourceDigest === source.sourceDigest)) {
        if (recovery !== undefined) {
          await persistActivatedPins([{ state: existing, ready: { versionFingerprint: actual.whole, activationFingerprint: actual.activation,
            config: oldActivation.config, stationSource: oldActivation.stationSource, settings: oldActivation.settings } }])
          assertClaims(); inspectCanonical(canonicalRecord, canonicalSource); assertPrepared()
          if (retainedReceipt !== undefined) return recorded(retainedReceipt)
        }
        let receipt!: StationReloadReceipt
        await writer.write(document => {
          assertClaims(); inspectCanonical(canonicalRecord, canonicalSource); assertPrepared()
          receipt = { fingerprint: actual.whole, revision: document.revision + 1 }
          return withAtomicReloadReceipt(document, key, receipt, binding)
        })
        return recorded(receipt)
      }
      const previous = { fingerprint: existing.fingerprint, evaluated: existing.evaluated, ready: existing.ready,
        views: existing.views, failed: existing.failed, discoveryFailed: existing.discoveryFailed,
        restored: existing.restored, remote: existing.remote, delegatedStationId: existing.delegatedStationId }
      const controllerUnchanged = oldActivation?.activationFingerprint === actual.activation && oldActivation.config.id === generation.config.id
      const ready: ReadyVersion = Object.freeze({ versionFingerprint: actual.whole, activationFingerprint: actual.activation,
        config: controllerUnchanged ? oldActivation!.config : generation.config,
        stationSource: controllerUnchanged ? oldActivation!.stationSource : generation.stationSource,
        settings: controllerUnchanged ? oldActivation!.settings : Object.freeze({}) })
      existing.fingerprint = actual
      existing.evaluated = { fingerprint: actual.activation, config: ready.config, source: ready.stationSource, settings: ready.settings }
      existing.ready = ready
      existing.failed = undefined
      existing.discoveryFailed = undefined
      existing.restored = undefined
      existing.views = [...(existing.views ?? []).filter(view => view.fingerprint !== actual.whole),
        { fingerprint: actual.whole, activationFingerprint: actual.activation, view: generation.view }]
      if (priorState === undefined) {
        directories.set(directoryName, existing)
        discoveredNames.add(directoryName)
        inserted = true
      }
      installingReservedSource = directoryName
      try {
        if (remote) {
          let publishedRecord = canonicalRecord
          const publishCanonical = () => {
            assertClaims(); inspectCanonical(canonicalRecord, canonicalSource); assertPrepared()
            if (!exchanged && oldSource.sourceDigest !== source.sourceDigest) publishedRecord = publishSource()
            inspectCanonical(publishedRecord, source)
          }
          existing.remote = true
          existing.delegatedStationId = generation.config.id
          if (oldActivation) {
            await publishWorld(undefined, existing, undefined, publishCanonical)
            await oldActivation.retire()
          } else publishCanonical()
          const assertPublished = () => {
            assertHostingOpen()
            if (sourceReservations.get(directoryName) !== held || directories.get(directoryName) !== existing || existing.activation !== undefined) refuse("the publication owner changed")
            inspectCanonical(publishedRecord, source)
          }
          assertPublished()
          const machine = generation.config.machine
          if (machine.transport !== "ssh") return refuse("the declared execution host changed")
          const retryableRemote = oldActivation === undefined && oldRemote?.stationId === expectedStationId &&
            generation.config.id === expectedStationId && oldRemote.host === machine.host
          const syncInput = { directoryName, directory: existing.directory, stationId: generation.config.id,
            title: generation.config.title, host: machine.host, terminalId: machine.terminal.id, fingerprint: actual.whole,
            ...shippedSourceOf(existing, actual.whole), ...await shippedHistoryOf(generation.config.id),
            carries: (await reckonCarries(existing, generation.config)).carries }
          let activated: Awaited<ReturnType<NonNullable<RemoteStationDelegate["publicationReceipt"]>>> | undefined
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await options.remoteStations!.syncStation(syncInput, undefined, true)
              assertPublished()
              break
            } catch (error) {
              if (!retryableRemote || !(error instanceof MachineUnavailable) || attempt === 1) throw error
              assertPublished()
            }
          }
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              activated = await options.remoteStations!.publicationReceipt!(generation.config.id, actual.whole, `publication-${requestKey}`)
              break
            } catch (error) {
              if (!retryableRemote || !(error instanceof MachineUnavailable) || attempt === 1) throw error
              assertPublished()
            }
          }
          if (!activated) throw new Error("The execution host returned no publication receipt.")
          assertPublished()
          if (activated.fingerprint !== actual.whole || !activated.machine || activated.machine === "local" || !Number.isSafeInteger(activated.revision) || activated.revision < 1 ||
              !["absent", "built", "failed"].includes(activated.viewStatus)) refuse("the execution host returned an invalid receipt")
          if (retainedReceipt && JSON.stringify(retainedReceipt) !== JSON.stringify(activated)) refuse("the retained execution receipt changed")
          await writer.write(document => { assertPublished(); return withAtomicReloadReceipt(document, key, activated, binding) })
          return recorded(activated)
        }
        if (oldRemote) {
          await options.remoteStations!.retirePublication!(oldRemote.stationId)
          assertClaims(); inspectCanonical(canonicalRecord, canonicalSource); assertPrepared()
          existing.remote = false
          existing.delegatedStationId = undefined
        }
        const target: ReloadTarget | undefined = oldActivation === undefined ? undefined : { stationId: oldActivation.config.id,
          state: existing, directory: existing.directory, ready, retainedInvocationId: key, retainedBinding: binding }
        const published = await publishWorld(target, undefined, undefined, () => {
          assertClaims(); inspectCanonical(canonicalRecord, canonicalSource); assertPrepared()
          if (exchanged || (retainedReceipt !== undefined && oldSource.sourceDigest === source.sourceDigest)) return
          const record = publishSource()
          if (!sameIdentity(record.treeIdentity, preparedSource.treeIdentity)) refuse("publication returned another prepared tree")
          inspectCanonical(record, source)
        }, { invocationId: key, binding, fingerprint: actual.whole, receipt: retainedReceipt })
        return recorded(published.receipt!)
      } catch (error) {
        if (existing.activation === oldActivation && oldActivation?.versionFingerprint !== ready.versionFingerprint) {
          Object.assign(existing, previous)
          if (inserted) { directories.delete(directoryName); discoveredNames.delete(directoryName) }
        }
        throw error
      } finally { installingReservedSource = undefined }
    }).catch(error => {
      if (refusal && error === refusal.error) return { status: "rejected" as const, reason: refusal.reason }
      throw error
    })
  }

  return {
    containFailure,
    restart,
    createSourcePublicationOwner,
    reserveSourcePublication,
    releaseSourcePublication,
    installPreparedCreate,
    installPreparedReplacement,
    preflightReplacement,
    inspectSource,
    carriedDeclarations: stationId => {
      if (machineId !== "local") return undefined
      const found = [...directories].find(([name, state]) => discoveredNames.has(name) && state.evaluated?.config.id === stationId)
      if (found === undefined) return undefined
      const [directoryName, state] = found
      return { directoryName, machineId: options.remoteStations?.machineForStation(stationId) ?? null, carries: state.carries ?? [] }
    },
    stations,
    health,
    customizeStation,
    configureStation,
    credentials: () => listCredentials(credentialBackend, hostedCredentials()),
    enterCredential: (input) => enterCredential(credentialBackend, hostedCredentials(), input),
    hostOwned,
    releaseOwned,
    sendHome,
    reconcileReleasedSource,
    reconcileBeforeServing,
    markStationsBuilding,
    startPolling,
    tick,
    live: () => firstLive.promise,
    showBuildFailing,
    reload: async (stationId, expectedFingerprint, retainedInvocationId) => {
      if (!admitting()) {
        throw new Error(`The station "${stationId}" is not running.`)
      }
      if (options.leaseOpen()) throw new Error("Tend is switching builds.")
      if (expectedFingerprint !== undefined) return reloadTo(stationId, expectedFingerprint, retainedInvocationId)
      const standing = onDiskReady(stationId)
      if (standing !== undefined) return reloadTo(stationId, standing, retainedInvocationId)
      await current?.catch(() => undefined)
      await tick()
      const ready = onDiskReady(stationId)
      if (ready !== undefined) return reloadTo(stationId, ready, retainedInvocationId)
      const state = [...directories.values()].find((candidate) => candidate.activation?.config.id === stationId)
      const failure = state === undefined
        ? undefined
        : currentFailure(state) ?? (state.viewFailed?.fingerprint === state.fingerprint?.whole ? state.viewFailed?.message : undefined)
      throw failure === undefined ? reloadRefusal(stationId) : new Error(failure)
    },
    readyVersion: onDiskReady,
    releaseMachinePin: async (stationId) => {
      if (!admitting() || options.remoteStations === undefined) {
        throw new Error(
          `The station "${stationId}" is not held by another machine.`,
        )
      }
      return admitHosting(async () => {
        if (stopped) throw new Error(`The station "${stationId}" is not held by another machine.`)
        await options.remoteStations!.ready()
        if (stopped) throw new Error(`The station "${stationId}" is not held by another machine.`)
        const remoteClaims = options.remoteStations!.ownershipClaims()
        if ([...sourceReservations.values()].some(({ claim }) => {
          const state = directories.get(claim.directoryName)
          return claim.stationId === stationId || claim.expectedStationId === stationId || state?.activation?.config.id === stationId ||
            state?.delegatedStationId === stationId ||
            options.remoteStations!.ownershipForSource(claim.directoryName)?.stationId === stationId ||
            remoteClaims.some(remote => remote.sourceName === claim.directoryName && remote.stationId === stationId)
        })) throw new Error("The station source is reserved for publication.")
        await options.remoteStations!.releaseStation(stationId)
        if (stopped) return
        for (const state of directories.values()) {
          if (state.delegatedStationId === stationId) {
            state.delegatedStationId = undefined
          }
        }
        await pass()
      })
    },
    views,
    invokeAction,
    localStationActions,
    admitRemoteAgentAction,
    drawStation: (stationId, view) => {
      const activation = activationOf(stationId)
      return makeTendHandle({
        stationId,
        writer,
        running: STATION_CLOSURE,
        revoked: () => activationOf(stationId) !== activation,
      }).draw(view)
    },
    actionTools,
    actionToolsRevision,
    declaredFacts,
    succeedsOf,
    publicationGeneration: stationId => {
      for (const state of hostedStates()) {
        const active = state.activation
        if (active?.config.id !== stationId) continue
        const view = viewEntry(state, active.versionFingerprint, active.activationFingerprint)
        if (view) return { fingerprint: active.versionFingerprint, viewStatus: view.view.status }
      }
      return undefined
    },
    agentProgram,
    agentPrograms,
    modelGate,
    fenceOf,
    seatLadderOf,
    seatsOf,
    resolvesAs,
    handoffStrategies,
    gardenSources,
    gardenRoleOf,
    sessionCapabilityGeneration,
    runSessionCapabilities,
    runSessionMailPolicy,
    runGrantReview,
    checkerGeneration,
    runChecker,
    lateRead,
    catalogGeneration,
    catalogReadScope,
    runArrival,
    runPrompted,
    declaresSessionLifecycle,
    runSessionRemoval,
    runSessionRestore,
    mailRelations,
    stop: () => {
      if (stopPromise !== undefined) return stopPromise
      closeAdmission()
      for (const state of hostedStates()) {
        if (state.quiet !== undefined) timers.clearTimeout(state.quiet.timer)
      }
      const beginRetirement = () => [
        ...[...hostedStates()].flatMap((state) => {
          const activation = state.activation
          return activation === undefined
            ? []
            : [activation.retire()]
        }),
        ...[...draining.keys()].map((activation) => activation.retire()),
      ]
      beginRetirement()
      stopPromise = (async () => {
        const failures: unknown[] = []
        const join = (work: Promise<unknown>): Promise<void> =>
          work.then(() => undefined, (error: unknown) => { failures.push(error) })
        await (current ?? Promise.resolve()).then(() => undefined, (error: unknown) => {
          if (!interruptedOnly(error) && !(error instanceof StationDiscoveryWorkerCancelled)) failures.push(error)
        })
        await admissionTail
        beginRetirement()
        await join(hostingScope.close())
        if (failures.length === 1) throw failures[0]
        if (failures.length > 1) throw new AggregateError(failures, "Station hosting shutdown failed.")
      })()
      return stopPromise
    },
  }
}
