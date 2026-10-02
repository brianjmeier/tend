import type { ReplacementRejection, ReplacementRejectionReason } from "./station-source-journal-format"
import { shippableStationHistory, type StationChangeLog, type StampedStationChange } from "./station-change-log"
import type { HandoffStrategy, StationActionListing, StationChange, StationChangeAuthor } from "../../../../packages/tend/src/index"
import type { DaemonRuntime, DaemonScope } from "../runtime/daemon-runtime"
/**
 * Hosting (§2): a daemon discovering, running, supervising, and
 * hot-reloading station files. All machinery, never authored.
 *
 * Reconciliation has one single-flight owner and two boot milestones. Before
 * the wire opens it discovers and builds local declarations, arbitrates them
 * with durable remote ownership, and publishes that honest network-free
 * world. The same owned pass then converges remote declarations in the
 * background; ordinary polling repeats the complete pass through `tick()`.
 * Every publication still moves the board from one honest world to the next
 * in a single write, with nothing torn between them.
 *
 * The rules it enforces are §6 and §11, exactly:
 *
 * - A failed reload keeps the last working version running, wearing
 *   `reload-failing` with the builder's own sentence.
 * - A directory whose build has never once succeeded gets a
 *   directory-titled display region — id `dir:<name>`, never an identity a
 *   session can attach to — wearing the same frame.
 * - Two directories declaring one id: neither activates; a running
 *   claimant keeps running, frozen at its version; the labeled frame names
 *   the duplicate station. When neither runs, the id appears once, the id for
 *   a title.
 * - A removed directory (or a changed id — removal and addition in one
 *   edit) stops its code; sessions keep the record alive under
 *   `station-unavailable`, and a record with nothing to keep leaves.
 * - Identity is declared, not located: directories are where code lives,
 *   ids are who stations are, and the two never mix.
 *
 * Conditions are shared territory: the reconciler owns `duplicate-id`,
 * `reload-failing`, `station-unavailable`; the loop host owns
 * `loop-failing`; the first-run check owns `program-missing`; later
 * arrivals and adapters own theirs. Each writer replaces only its own
 * kinds, so nobody erases anybody's narration.
 *
 * The first-run check (LD-02) runs with every activation — boot, a changed
 * source reloading — on the programs the declaration names, so a missing
 * terminal or agent program reaches the frame without waiting for a spawn
 * to fail; it gates no spawn. It is fetched through `programs`; absent,
 * nothing is checked.
 */

import { randomUUID } from "node:crypto"
import { cp, lstat, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import { realpathSync } from "node:fs"
import { basename, dirname, isAbsolute, join } from "node:path"
import { Effect, Either } from "effect"
import { MachineUnavailable, PublicationAuthorityBusy } from "../machines/machine-failures"

import {
  discoverStationDirectories,
  fingerprintStationDirectories,
  fingerprintOverlayDirectory,
  inspectStationDirectories,
  StationSourceFailure,
  type DirectoryFingerprint,
  type DiscoveredStationDirectory,
} from "./station-discovery"
import { narrateCondition } from "./condition-narration"
import type { ProgramPreflight } from "./program-preflight"
import { foreignPromise } from "../runtime/foreign-work"
import { messageOf } from "../../../../packages/protocol/src/errors"
import {
  admitStationSettings,
  isSettingsRefusal,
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
  loadStationBundle,
} from "./station-build"
import { pi } from "../../../../packages/tend/src/agents"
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
import { openStationSourceFilesystem, type StationSourceFilesystem, type RecordedSourceTree, type SourceDirectoryIdentity } from "./station-source-filesystem"
import { decodeCapturedStationSource, type CapturedStationSource } from "./station-source-snapshot"
import { buildStationViewModule } from "./station-view"
import { keepRecentStationViews } from "./station-view-history"
import { STATION_ENTRY_FILENAME, STATION_VIEW_FILENAME, stationEntryNameInDirectory } from "./station-discovery"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"
import {
  clampDetail,
  startLoopHost,
  type LoopHost,
  type LoopHostOptions,
} from "./loop-host"
import { realTimers, type Timers } from "../runtime/timers"
import {
  expandToJsonSchema,
  validateActionInput,
} from "../../../../packages/tend/src/action-schema"
import {
  prepareStationActivation,
  type StationActivationLifetime,
} from "./station-activation"
import type { ViewStore } from "./station-view-store"
import type { MachinePinSink } from "../state/snapshot-merge"
import {
  duplicateStationMessage,
  unpinnedActivationMessage,
} from "../runtime/product-copy"
import { toJsonPaint, type MutationLease, type SessionVerbs, type SessionStart } from "../sessions/tend-handle"
import { resolveStationChoice, stationAgentsOf } from "../conversations/agent-policy"
import {
  cloneRefs,
  declaredAgentFieldsOf,
  declaredAgentOf,
  type StationActionFacts,
  type StationRecord,
  type StateDocument,
  type StoredInvocationAnswer,
} from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { writeOwnerFile } from "../state/owner-file"
import { makeTendHandle } from "../sessions/tend-handle"
import { STATION_CLOSURE } from "../sessions/session-mail"
import { pendingRequestsFor, requestsAskedBy } from "./station-requests"
import {
  credentialDeclarationsOf,
  stationActionFacts,
  stationAgentCallableActions,
  parseEvery,
  settingsOf,
  type ActionCaller,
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
import { createModelCatalogShelf, prepareManagedModelCatalogs, type ModelDiscovery } from "../conversations/managed-model-discovery"
import type {
  AdapterRegistryUpdate,
  PreparedAdapterRegistry,
} from "../sessions/session-host"
import { TEND_BUILD_ID, isRecord, isStationId, isVersionFingerprint, type FrameKind } from "../../../../packages/protocol/src/wire-vocabulary"
import { stationHeldElsewhere } from "../../../../packages/protocol/src/station-refusals"
import { report } from "../runtime/report"

/** The one repair program, until CFG-02 makes providers peers: the same
 *  `pi()` every shipped example declares. */
const REPAIR_PROGRAM: AgentProgram = pi()

/** How long a retiring activation waits for an unanswered program check
 *  before reporting it: a version ask that hangs must not hold the drain. */
const PROGRAM_CHECK_JOIN_MS = 5_000

/** The kinds this reconciler owns on a station's condition list. */
const RECONCILER_KINDS: readonly FrameKind[] = [
  "duplicate-id",
  "reload-failing",
  "station-unavailable",
  "unpinned-activation",
]

/** The kinds a running version's own code earns: its loop and its arrival
 *  failing are what a daemon refusing that code looks like on the frame. */
const RUNNING_CODE_KINDS: readonly FrameKind[] = ["loop-failing", "arrival-failing"]

const asSentence = (text: string): string => /[.!?]$/.test(text) ? text : `${text}.`

/** One entry the stations root may hold: a single component, never a backup. */
const isValidDirectoryName = (name: string): boolean =>
  /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(name) && Buffer.byteLength(name) <= 255 && !name.toLowerCase().endsWith(".bak")


/** How many stations one session may own at once — a daemon bound, not a
 *  rule about what an owner does with them. */
export const OWNED_STATIONS_PER_OWNER = 16
/** The durable owner records, beside the state document. */
export const OWNED_STATIONS_FILENAME = "owned-stations-v1.json"
/** A session-owned state's name in the directory table: a spelling no
 *  root entry can wear, so discovery and ownership never meet on a name. */
const OWNED_NAME_PREFIX = "owned:"
const ownedNameOf = (stationId: string): string => `${OWNED_NAME_PREFIX}${stationId}`
const isOwnedName = (name: string): boolean => name.startsWith(OWNED_NAME_PREFIX)
const ownedStationIdOf = (name: string): string => name.slice(OWNED_NAME_PREFIX.length)

const isUnder = (path: string, root: string): boolean => path === root || path.startsWith(`${root}/`)

export const OWNED_REQUEST_SCOPE_MESSAGE =
  "A session-owned station reads only its own requests."

/** A session-owned station's hand: no spawn, and the requests it reads are
 *  only its own — no wider than the session that owns it may read (§5). */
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

/** The ownership ledger records a source directory as the owner spelled it — through the stations root's symlink, on this setup — while the hosting speaks in real paths; the same directory under two spellings is the same owner. */
const isSameDirectory = (left: string, right: string): boolean => {
  const real = (path: string): string => { try { return realpathSync(path) } catch { return path } }
  return left === right || real(left) === real(right)
}
const sameIdentity = (left: SourceDirectoryIdentity, right: SourceDirectoryIdentity): boolean =>
  left.device === right.device && left.inode === right.inode

const sameList = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((entry, index) => entry === right[index])

/** Pairwise path and encoded contents: the whole-tree byte check every prepared admission shares. */
const sameFiles = (left: CapturedStationSource["files"], right: CapturedStationSource["files"]): boolean =>
  left.length === right.length && left.every((file, index) => file.path === right[index]!.path && file.contents === right[index]!.contents)

type Activation =StationActivationLifetime & {
  /** The entry import graph this code came from. */
  activationFingerprint: string
  /** The whole code/view pair currently published on the snapshot. */
  versionFingerprint: string
  /** The exact controller source this activation evaluated. A view-only
   *  reload hands the same bytes to its successor, so a restored pin's
   *  controller is written back unchanged. */
  stationSource: Uint8Array
  config: StationConfig
  modelCatalogDirectory: string
  programs: readonly AgentProgram[]
  /** The admitted settings the handle carries, defaults filled. */
  settings: Readonly<Record<string, unknown>>
  actionTools: readonly ActionTool[]
  /** Locally published agent actions, including opted-in user delegation.
   *  The wire menu applies the exact session's grants afterward. */
  agentActionTools: readonly ActionTool[]
  /** The actions this station deliberately publishes to agents elsewhere. */
  globalAgentActionTools: readonly ActionTool[]
  /** The session this activation was made for, when it is session-owned. */
  ownerSessionId?: string
  /** The station that hosted it, when it is session-owned: the machine and
   *  programs its sessions run are that station's. */
  ownerStationId?: string
}

type ReadyVersion = {
  /** The whole directory fingerprint exposed as pendingVersion. */
  readonly versionFingerprint: string
  /** The entry graph paired with this version's view. */
  readonly activationFingerprint: string
  readonly config: StationConfig
  readonly settings: Readonly<Record<string, unknown>>
  /** The exact controller bytes this config was evaluated from; the pair
   *  never separates, whether it came from evaluation or a restored pin. */
  readonly stationSource: Uint8Array
}

export type StationReloadReceipt = {
  /** The exact whole code/view pair the host accepted. */
  fingerprint: string
  /** The committed snapshot revision carrying that active pair. */
  revision: number
  /** Present only for canonical publication executed by a remote host. */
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
  /** A replacement retains the prior ID through cold-start reconciliation. */
  readonly expectedStationId?: string
  readonly requestKey: string
  readonly parentIdentity: SourceDirectoryIdentity
}

/** Internal composition boundary; the caller retains source filesystem custody. */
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
  | { /** Runs once inside hosting admission. It must not enqueue another host call. */
      readonly publishSource: () => Promise<RecordedSourceTree>; readonly publishedSource?: never }
  | { /** Recovery of the journal's exact recorded tree; never adopts an arbitrary occupant. */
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

/** What a running station's source looks like to a replacement: the tree as
 *  the source filesystem reads it, or the reason it cannot — a symlink, a
 *  dot-file, an entry the filesystem refuses. */
export type StationSourceInspection =
  | { readonly status: "ready"; readonly directoryName: string; readonly source: CapturedStationSource }
  | { readonly status: "unavailable"; readonly reason: string }

/** Internal replacement admission; source custody and recovery remain with the caller. */
export type PreparedStationReplacement = Omit<PreparedStationCreate, "reservation" | "publishedSource" | "publishSource"> & {
  readonly reservation: { readonly owner: SourcePublicationOwner; readonly handle: SourcePublicationReservation }
  readonly requestKey: string
  readonly expectedStationId: string
  readonly expectedSource: RecordedSourceTree
  readonly preparedSource: RecordedSourceTree
  readonly preparedDirectory: string
  readonly publishSource: () => RecordedSourceTree
  /** Journal-only recovery after it has reconciled the durable exchange intent. */
  readonly recovery?: { readonly layout: "unchanged" | "exchanged" }
  /** The commit message the admission carried, its author stamped by the daemon that saw the caller. */
  readonly change?: StampedStationChange & { readonly requestId: string }
}

export type ActionTool = {
  readonly name: string
  readonly description: string
  readonly input: ReturnType<typeof expandToJsonSchema>
  /** Internal menu gate; omitted from the wire description. */
  readonly grantFor?: "user" | "session"
}

/** Publication only (§6). The user's projection is every running action.
 *  Agent candidates follow local and `access: "all"` reach, then the wire
 *  menu filters them against that session's active grants. */
export type ActionToolAudience =
  | { readonly kind: "user" }
  | { readonly kind: "agent"; readonly stationId: string }

type DirectoryState = {
  name: string
  /** Where the code came from: the shipped native root or the user's root.
   *  Refreshed every pass, because the user's copy wins by name once written. */
  origin?: "native" | "written"
  directory: string
  entryPath: string
  /** A native's two sides and the fingerprints composition last saw for
   *  both: the shipped tree (with its overlay laid over) is what `directory`
   *  names. */
  native?: {
    readonly source: string
    readonly overlay: string
    readonly sourceWhole: string
    readonly overlayWhole: string
  }
  fingerprint?: DirectoryFingerprint
  evaluated?: { fingerprint: string; config: StationConfig; source: Uint8Array; settings: Readonly<Record<string, unknown>> }
  /** `whole` rides along because a settings refusal is decided by
   *  settings.json, a tree file outside the activation fingerprint: the
   *  same activation can stop refusing once the file changes. */
  failed?: { fingerprint: string; whole?: string; message: string }
  /** The schema admission refused, kept so a repair brief can name what the
   *  station declares even though no config survives the refusal. */
  refusedSettings?: SettingsSchema
  discoveryFailed?: { message: string }
  activation?: Activation
  /** The valid durable pair selected for this daemon boot. */
  restored?: ReadyVersion
  /** A pin is inspected once at boot; later discovery is source-only. */
  pinInspected?: boolean
  /** The repair narration carried by the one disk activation that replaced it. */
  unpinnedFrame?: string
  /** The newest passing whole pair; active or waiting for explicit reload. */
  ready?: ReadyVersion
  /** The one reload hosting tried on its own from a failing running
   *  version to a ready one; a pair is tried once, and its failure stands
   *  on the frame while both versions do. */
  selfReload?: { readonly from: string; readonly to: string; failure?: string }
  /** Built views, each paired to the entry graph it was built beside (§8).
   *  History keeps a running activation's bundle serving while a newer
   *  pair stands ready; only a fingerprint published in a snapshot is ever
   *  fetched. Absent and failed outcomes suppress older bundles while keeping
   *  the exact generation's diagnostic across activation and pin restore. */
  views?: Array<{
    fingerprint: string
    activationFingerprint: string
    view: StationPinView
  }>
  viewFailed?: { fingerprint: string; message: string }
  /** On the reading daemon this directory is discovered here and activated
   *  by its machine daemon; it must never become a local activation. */
  remote?: boolean
  delegatedStationId?: string
  /** A session-owned state: activated from a directory outside the root for
   *  this session, kept while the session stands on the document, and the
   *  station that hosted it for that session. */
  owner?: { session: string; stationId: string }
  /** The owner's reading of the tree a hosting daemon is told about, read once per fingerprint. */
  shippedSource?: { fingerprint: string; source: ShippedSource }
}

type ShippedSource = { destinationName: string; sourceDigest: string; manifest: CapturedStationSource["manifest"] }

/** An agent here calling an action a reached machine hosts: who calls, the action, its input, and the hop across the link once admitted. */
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
  /** Prepare source before invoking the handoff; false keeps retirement pending. */
  syncStation(input: {
    readonly directoryName: string
    readonly directory: string
    readonly stationId: string
    readonly title: string
    readonly host: string
    readonly terminalId: string
    readonly fingerprint: string
    /** The owner's reading of the tree it ships, for the hosted station to
     *  name when it asks for a replacement; absent when the tree is not
     *  publishable (a symlink inside it). */
    readonly source?: { readonly destinationName: string; readonly sourceDigest: string; readonly manifest: CapturedStationSource["manifest"] }
    /** The owner's change log for the station, so the hosting daemon answers `stations.history`. */
    readonly history?: readonly StationChange[]
  }, beforeSync?: () => Promise<void | boolean>, publication?: true): Promise<void>
  removeStation(stationId: string): Promise<boolean>
  releaseStation(stationId: string): Promise<void>
  setReloadFailure(stationId: string, detail: string | null): void
  setCollision(
    stationId: string,
    detail: string | null,
    frozenOwner?: "local" | "remote",
  ): void
  reconcileSources(
    directoryNames: readonly string[],
    localSources?: readonly { sourceName: string; stationId: string }[],
  ): Promise<void>
  /** Optional only to keep standalone host fixtures source-compatible; the
   * production coordinator always provides it. */
  suspendStation?(stationId: string): Promise<void>
  publicationReceipt?(stationId: string, fingerprint: string, invocationId: string): Promise<StationReloadReceipt & {
    machine: string; viewStatus: "absent" | "built" | "failed"
  }>
  publicationOwnershipForSource?(directoryName: string): { stationId: string; sourceDirectory: string; machineId: string; fingerprint: string; host?: string } | undefined
  retirePublication?(stationId: string): Promise<void>
  /** Optional only to keep standalone host fixtures source-compatible; the
   * production coordinator always provides it. What the machines it reaches
   * host, read across the link (DAY-07). */
  actionListings?(): Promise<StationActionListing[]>
}

type ReloadTarget = {
  readonly stationId: string
  readonly state: DirectoryState
  readonly directory: string
  readonly ready: ReadyVersion
  readonly retainedInvocationId?: string
  readonly retainedBinding?: string
}

/** What hosting needs from the session host — wired by the daemon entry,
 *  optional so hosting stands alone under test. */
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
  ): { sessionId: string; stationId: string } | undefined
  admitGrantedCall?<T>(use: {
    sessionId: string; issuer: string; for: "user" | "session";
    operation: string; resource: string; input: unknown
  }, run: () => Promise<T>): Promise<T>
  /** The journal of calls made to one station's own actions. */
  readStationCalls?(stationId: string, input: import("../../../../packages/tend/src/handle").GrantCallsInput): Promise<{ calls: import("../../../../packages/tend/src/handle").StationCallSummary[]; next: string | null }>
  /** The person's own action call, recorded in the daemon journal around its run. */
  recordPersonCall?<T>(use: { operation: string; input: unknown }, run: () => Promise<T>): Promise<T>
}

/** One station the board lists. */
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

export type RepairBrief = {
  readonly stationId: string
  readonly directory: string
  readonly title: string
  readonly brief: string
}

export type StationHost = {
  /** Internal capabilities for a journal that has already validated durable evidence. */
  createSourcePublicationOwner(): SourcePublicationOwner
  reserveSourcePublication(owner: SourcePublicationOwner, claim: SourcePublicationClaim): Promise<SourcePublicationReservation>
  /** The owning journal must reconcile evidence before releasing its exclusion. */
  releaseSourcePublication(owner: SourcePublicationOwner, reservation: SourcePublicationReservation): Promise<void>
  installPreparedCreate(input: PreparedStationCreate): Promise<StationReloadReceipt>
  reconcileReleasedSource(directoryName: string): Promise<void>
  preflightReplacement(input: StationReplacementPreflight): Promise<{ readonly status: "ready" } | ReplacementRejection>
  /** The configuration owner's reading of one running station's source. */
  inspectSource(input: { readonly stationId: string }): Promise<StationSourceInspection>
  /** The stations the board lists: every discovered directory. */
  stations(): StationRow[]
  /** A shipped station updates with the app; the user's copy is theirs and
   *  shadows it by name from then on. */
  customizeStation(name: string): Promise<void>
  /** Write one station's settings file from the user's answers, then let the
   *  ordinary discovery pass carry the change as a pending version. */
  configureStation(name: string, values: unknown): Promise<void>
  /** Settings › Credentials on this host: one row per credential a hosted
   *  station declares, entered or not — never a value. */
  credentials(): Promise<CredentialRow[]>
  /** The person enters a value for a credential a station here declares. */
  enterCredential(input: { readonly name: string; readonly value: unknown }): Promise<void>
  /** The brief a repair conversation opens with (ST-19): the daemon's own
   *  sentence for a station that cannot run, the file that refused (the
   *  settings file and its schema for a settings refusal, the entry
   *  otherwise), the station's README when it has one, and where to edit.
   *  A shipped station is never copied: the brief names its read-only
   *  composed code and the session works in the person's overlay for it
   *  (Brian's ruling, 84419b70). */
  repairBrief(name: string): Promise<RepairBrief>
  /** `tend.stations.host` for the calling station: a directory outside
   *  the root, owned by one of the caller's sessions, activated without
   *  journal, pin or view. */
  hostOwned(stationId: string, input: StationHostInput, lease: MutationLease): Promise<StationHostReceipt>
  /** `tend.stations.release` for the calling station: a station it hosts
   *  for one of its sessions is retired and its record dropped. */
  releaseOwned(stationId: string, input: StationReleaseInput, lease: MutationLease): Promise<void>
  installPreparedReplacement(input: PreparedStationReplacement): Promise<StationReplacementResult>
  /** Publish the network-free local/durable world, then keep the first remote
   *  convergence pass owned in the background. The daemon awaits only this
   *  milestone before opening its wire. */
  reconcileBeforeServing(): Promise<void>
  /** Begin the ordinary poll schedule after the wire owns its endpoint. */
  startPolling(): void
  /** One reconcile pass. The poll calls this; tests call it directly. */
  tick(): Promise<void>
  /** Amendment 02: activate one station's newest passing whole pair. */
  reload(
    stationId: string,
    expectedFingerprint?: string,
    retainedInvocationId?: string,
  ): Promise<StationReloadReceipt>
  /** Drop one station's machine pin, then reconcile: the ledger stops
   *  overriding the definition, and the next pass hosts it where the
   *  definition says. Refuses in the coordinator's own voice. */
  releaseMachinePin(stationId: string): Promise<void>
  /** The §8 view store the wire serves — built bundles per fingerprint. */
  views: ViewStore
  /** Run a station's action (§6): validated input in, JSON answer out.
   *  Runs whenever called, mid-loop included — verbs serialize at the
   *  writer, and userland state between closures is the author's to guard. */
  invokeAction(
    stationId: string,
    actionName: string,
    input: unknown,
    agent?: string | { readonly sessionId: string; readonly stationId: string },
    /** `stations.start` (AG-03): the program the person picked; a
     *  conversation the action spawns without naming one starts on it. */
    start?: SessionStart,
  ): Promise<unknown>
  /** The user's region draw — the same handle implementation without an
   *  activation lease, because app identity survives station reloads. */
  drawStation(stationId: string, view: unknown): Promise<void>
  /** Live actions as tool data, projected for who is asking: the user sees
   *  every running station's actions, an agent its current owner's reachable
   *  ones. */
  actionTools(audience: ActionToolAudience): ActionTool[]
  /** Every agent-callable action the stations this daemon hosts declare — what it answers a reading daemon's `stations.actions`. */
  localStationActions(): StationActionListing[]
  /** Admit an agent's call to an action a reached machine hosts, then `forward` it there (DAY-07). */
  admitRemoteAgentAction: AdmitRemoteAgentAction
  /** The owning station's declarative session capability provider. */
  sessionCapabilityGeneration(stationId: string): string | undefined
  runSessionCapabilities(stationId: string, session: import("../../../../packages/tend/src/station-config").SessionSummary): Promise<readonly import("../../../../packages/tend/src/station-config").SessionCapabilityScope[]>
  /** The issuing station's authored review of one call under its reviewed grant. */
  runGrantReview(stationId: string, request: import("../../../../packages/tend/src/station-config").GrantReviewRequest): Promise<unknown>
  /** A running station's declared facts, for move legality (§5). `agent`
   *  is the declared agent program's id, when one is declared — the program
   *  its new conversations start on; a moving conversation keeps its own. */
  publicationGeneration(stationId: string): { fingerprint: string; viewStatus: "absent" | "built" | "failed" } | undefined
  declaredFacts(
    stationId: string,
  ): { machine: string; terminal: string; agent?: string } | undefined
  /** The declared agent program, for conversation spawns (chat-surface §5). */
  agentProgram(stationId: string): AgentProgram | undefined
  /** Every program a running station's machine offers — shipped, custom and
   *  explicit peers alike. An unavailable station offers none. */
  agentPrograms(stationId: string): readonly AgentProgram[]
  /** The station whose agent layers a station's sessions resolve by: a
   *  session-owned station's owner, else itself. */
  resolvesAs(stationId: string): string
  /** Every handoff strategy a running station supplies (`handoffs`); a
   *  session-owned station supplies none. */
  handoffStrategies(): readonly HandoffStrategy[]
  /** Opaque active generation for cache-read fencing. */
  catalogGeneration(stationId: string): object | undefined
  /** The activation scope that cancels an authored catalog read on reload. */
  catalogReadScope(stationId: string, generation: object): DaemonScope | undefined
  /** The destination's arrival (§6): runs after a move commits; its
   *  failure lands on the frame, never on the mover. */
  runArrival(
    stationId: string,
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean },
  ): Promise<void>
  /** Whether this station's activation declares a `sessionLifecycle`
   *  section (§6) — the fact spawn records an owner on. */
  declaresSessionLifecycle(stationId: string): boolean
  /** The owner's `remove` hook on its current activation (§6), with its
   *  ordinary station-scoped handle. A hook that throws refuses the verb
   *  that called it — no narration, no frame. */
  runSessionRemoval(
    stationId: string,
    event: {
      reason: SessionRemovalReason
      session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }
    },
  ): Promise<void>
  /** The owner's `restore` hook, dispatched before an archived record
   *  returns. Absent section or absent hook is nothing to do. */
  runSessionRestore(
    stationId: string,
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[] },
  ): Promise<void>
  /** The running station's `mail.relations` answer for one agent's send,
   *  evaluated against its current props; none declared answers none. */
  mailRelations(stationId: string, sender: string, recipient: string): readonly string[]
  stop(): Promise<void>
}

export const startStationHosting = (options: {
  readonly runtime: DaemonRuntime
  stationsRoot: string
  nativeStationsRoot?: string
  stateDirectory: string
  writer: StateWriter
  /** `tend.stations.load` for hosted station code; `actor` is the caller the
   *  action ran for, when the load came through one. */
  loadStation?: (stationId: string, input: import("../../../../packages/tend/src/index").StationLoadInput, lease: import("../sessions/tend-handle").MutationLease, actor?: StationChangeAuthor) => Promise<import("../../../../packages/tend/src/index").StationLoadReceipt>
  /** `tend.stations.source` for hosted station code: the owner answers from
   *  its root, a hosting daemon from what the owner last shipped it. */
  readStationSource?: (stationId: string, input: import("../../../../packages/tend/src/index").StationSourceInput) => Promise<import("../../../../packages/tend/src/index").StationSourceReceipt>
  /** `tend.stations.history` for hosted station code. */
  readStationHistory?: (stationId: string, input: import("../../../../packages/tend/src/index").StationHistoryInput) => Promise<import("../../../../packages/tend/src/index").StationHistoryReceipt>
  /** The per-station change log (WC-08): a replacement or a reload that
   *  activates writes one entry here in the same step. */
  changes?: StationChangeLog
  /** `local` for discovery on the user's computer; a canonical user@hostname
   *  when this daemon is hosting directories synced to that machine. */
  machineId?: string
  timers?: Timers
  /** How the machine learns its programs' models at rest — a no-prompt
   *  exchange with each program that can describe its models. */
  modelDiscovery: ModelDiscovery
  /** 0 disables the poll — the caller drives tick() itself. */
  pollIntervalMs?: number
  /** The session host's surface; absent, session verbs answer not-built. */
  sessions?: SessionWiring
  /** A gravestone's sessions come home when its directory first evaluates:
   *  the whole population moves from `dir:<name>` to the declared id. */
  rehomeSessions?: (fromStationId: string, toStationId: string) => Promise<void>
  /** Present only on the reading daemon. Remote daemons host their already
   *  synced ssh declarations through the ordinary activation path. */
  remoteStations?: RemoteStationDelegate
  /** Where the board learns what each definition declares — the half of a
   *  machine pin only the source tree knows. Reading daemon only. */
  machinePins?: MachinePinSink
  /** The first-run check on each activation's declared programs; absent,
   *  no program is checked. Bootstrap hands in the daemon's inherited PATH. */
  programs?: ProgramPreflight
  /** Fault-injection seam for proving loop construction and start
   *  preparation happen before persistence. */
  prepareLoopHost?: (options: LoopHostOptions) => {
    host: LoopHost
    prepareStart(): () => void
  }
  /** Internal observation seam for a post-wire reconcile defect. */
  reportReconciliationFailure?: (error: unknown) => void
  /** Where a retiring activation's cleanup failure is spoken the moment it
   *  happens; the parent scope still retains it for the drain. */
  reportRetirementFailure?: (error: unknown) => void
  /** This host's credential store; the 0600 files under the state
   *  directory when nothing else is given. */
  credentials?: CredentialBackend
  /** Who answers discovery jobs — fingerprints and builds. Absent, each job
   *  runs in a disposable Bun child (`station-discovery-worker-client.ts`). */
  discoveryWorker?: StationDiscoveryWorker
  /** Opens the adapter hosting reads its own source trees through (the
   *  sync's owner reading, `inspectSource`); absent, the real one. */
  openSourceFilesystem?: () => StationSourceFilesystem
  /** How many stations one session may own; absent, the daemon's bound,
   *  OWNED_STATIONS_PER_OWNER. A test stands a smaller one to reach it; a
   *  larger one is refused. */
  ownedStationsPerOwner?: number
}): StationHost => {
  const ownedStationsPerOwner = options.ownedStationsPerOwner ?? OWNED_STATIONS_PER_OWNER
  if (!Number.isSafeInteger(ownedStationsPerOwner) || ownedStationsPerOwner < 1 || ownedStationsPerOwner > OWNED_STATIONS_PER_OWNER) {
    throw new Error("The owned-station bound may only reduce the daemon's.")
  }
  const { stationsRoot, stateDirectory, writer } = options
  const hostingScope = options.runtime.scope("hosting")
  const discovery = { runtime: options.runtime, worker: options.discoveryWorker }
  /* The daemon-owned tree a native is hosted from: the bundle's tree with the
     person's overlay laid over it. Nothing downstream knows it is composed. */
  const composedStationsRoot = join(stateDirectory, "stations")
  const machineId = options.machineId ?? "local"
  const credentialBackend = options.credentials ?? openCredentialFiles(credentialsDirectoryOf(stateDirectory))
  const timers = options.timers ?? realTimers
  const modelCatalogShelf = createModelCatalogShelf({ scope: hostingScope, discovery: options.modelDiscovery })
  const programs = options.programs
  const pollIntervalMs = options.pollIntervalMs ?? 500
  const directories = new Map<string, DirectoryState>()
  type PublicationReservation = {
    readonly owner: SourcePublicationOwner
    readonly handle: SourcePublicationReservation
    readonly claim: SourcePublicationClaim
  }
  const publicationOwners = new WeakSet<SourcePublicationOwner>()
  /** Keyed by destination name; a handle is found by scanning the held entries. */
  const sourceReservations = new Map<string, PublicationReservation>()
  let installingReservedSource: string | undefined
  /** Removed directories remain callable until their document removal and
   *  registry retirement commit as one publication handoff. */
  const retirements = new Set<DirectoryState>()
  let stopped = false
  let stopPromise: Promise<void> | undefined
  /** The one reconciliation pass in flight. Every trigger — a caller's
   *  `tick()`, the poll fiber, pre-wire convergence — shares it, so a second
   *  trigger joins the running pass instead of starting another. */
  let current: Promise<void> | null = null
  let beforeServing: Promise<void> | undefined
  let pollingStarted = false
  /** A failure of an owned pass, held until the poll fiber reports it. */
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
  const prepareLoopHost =
    options.prepareLoopHost ??
    ((loopOptions: LoopHostOptions) => {
      const host = startLoopHost(loopOptions)
      return { host, prepareStart: () => host.start }
    })
  /** Who an action runs for, as a change log entry names it: the user, or
   *  the authenticated session on the machine the board records for it. */
  const actorOf = (caller: ActionCaller, props: StationProps): StationChangeAuthor => {
    if (caller.kind === "user") return { kind: "user" }
    const session = props.sessions.find(candidate => candidate.id === caller.sessionId)
    return { kind: "session", id: caller.sessionId, machine: session === undefined ? machineId : session.machine }
  }
  const stationProps = (config: StationConfig) => (): StationProps => {
    const document = writer.current()
    const record = document.stations.find((station) => station.id === config.id)
    const own = record?.sessions ?? []
    const ownIds = new Set(own.map((session) => session.id))
    /* A station reaches the sessions standing in a station one of its own
       sessions owns, so it sees them as its own. */
    const hosted = document.stations.flatMap((station) =>
      station.ownerSessionId !== undefined && ownIds.has(station.ownerSessionId) ? station.sessions : [])
    return {
      id: config.id,
      title: config.title,
      machine: machineId,
      sessions: [...own, ...hosted].map((session) => ({
        id: session.id,
        inputRevision: session.inputRevision ?? 0,
        machine: session.machine,
        displayName: session.displayName,
        ...(session.subtitle === undefined ? {} : { subtitle: session.subtitle }),
        ...(session.refs === undefined ? {} : { refs: cloneRefs(session.refs) }),
        alive: session.alive,
        ...(session.createdAt === undefined ? {} : { createdAt: session.createdAt }),
        ...(session.lastActiveAt === undefined ? {} : { lastActiveAt: session.lastActiveAt }),
        ...(session.parentId === undefined ? {} : { parentId: session.parentId }),
        ...(session.unlisted === true ? { unlisted: true as const } : {}),
        /* The same glance the board carries — program beside the summary,
           exactly the wire projection's shape. */
        ...(session.run?.kind === "conversation"
          ? {
              conversation: {
                program: session.run.program,
                ...session.run.summary,
              },
            }
          : {}),
      })),
      /* Reads are props (§5): what waits for this station and what it
         asked, read from the same committed document as its sessions. */
      requests: pendingRequestsFor(document, config.id),
      asked: requestsAskedBy(document, config.id),
      fallback: document.agents?.fallback ?? null,
    }
  }

  type PreparedActivationCommit = {
    /** Deliberately only bounded in-memory installation: all validation and
     *  object construction happened before persistence began. */
    commit(): void
    /** The registry delta is folded into one prepared transaction. */
    registryReplacement?: AdapterRegistryUpdate["replacements"][number]
    removeStationId?: string
    /** Schedules, but never runs, a new loop's first turn. */
    startNext(): void
    /** Old loop draining may await user code, so it begins after publish. */
    drainPrevious(): void
    discard(): Promise<void>
  }

  /** Settings are values, not identity: two admissions of one schema that
   *  carry the same JSON are the same configuration. */
  const sameSettings = (
    left: Readonly<Record<string, unknown>>,
    right: Readonly<Record<string, unknown>>,
  ): boolean => JSON.stringify(left) === JSON.stringify(right)

  /** Prepare every operation that can refuse before the writer persists.
   *  The resulting commit performs the synchronous activation-pointer,
   *  adapter-registry and loop-host handoff; it contains no validation and
   *  awaits nothing, so the writer's before-publish phase cannot strand an
   *  accepted document behind a rejected callback. */
  const prepareActivationCommit = (
    state: DirectoryState,
    ready: ReadyVersion,
  ): PreparedActivationCommit => {
    const current = state.activation
    if (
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
    /* A session-owned activation is narrowed here, not by its author: no
       stations.*, no cross-station exports, no spawn — and no programs of its
       own: its sessions run its owner's (`runsOn`), so it prepares no
       catalog and checks no program. */
    const isOwned = state.owner !== undefined
    /* A station read has no future conversation cwd. The station source
       directory is the stable project scope of this activation's inventory. */
    const modelCatalogs = prepareManagedModelCatalogs(isOwned ? [] : agentProgramsFor(config.machine), state.directory, modelCatalogShelf)
    /* Parsing is one of the few activation steps that may reject; do it now,
       before the document can be accepted. */
    const everyMs =
      config.loop === undefined ? undefined : parseEvery(config.loop.every)
    /* The tool list describes possible calls; the current grant is checked
       again at invocation, including across stations. */
    const actionTools: ActionTool[] = []
    const agentActionTools: ActionTool[] = []
    const globalAgentActionTools: ActionTool[] = []
    for (const [name, action] of Object.entries(config.actions ?? {})) {
      const tool: ActionTool = {
        name: `actions.${config.id}.${name}`,
        description: action.description,
        input: expandToJsonSchema(action.input),
        grantFor: action.access === "user" ? "user" : "session",
      }
      actionTools.push(tool)
      if (action.access !== "user" || action.delegable === true) agentActionTools.push(tool)
      if ((action.access === "all" || action.delegable === true) && !isOwned) globalAgentActionTools.push(tool)
    }
    const sessionVerbsFor = (lease: MutationLease): SessionVerbs => {
      const verbs = options.sessions!.verbsFor(config.id, lease)
      return isOwned ? ownedVerbs(config.id, verbs) : verbs
    }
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
      hostStation: isOwned ? undefined : (input, lease) => hostOwned(config.id, input, lease),
      releaseStation: isOwned ? undefined : (input, lease) => releaseOwned(config.id, input, lease),
      listStationActions: isOwned ? undefined : () => listStationActions(),
      readStationCalls: isOwned || options.sessions?.readStationCalls === undefined ? undefined : (input) => options.sessions!.readStationCalls!(config.id, input),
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
          : (handle, scope) => prepareLoopHost({
              scope,
              stationId: config.id,
              everyMs,
              run: config.loop!.run,
              handle,
              writer,
              stationProps: stationProps(config),
              timers,
              deferFirstRun: true,
            }),
      startWork: (scope) => {
        modelCatalogs.start(scope)
        if (programs !== undefined && !isOwned) scope.runFork(
          foreignPromise(
            (signal) => programs.check(config.machine, signal).then(
              (failure) => narratePrograms(next, failure),
              (error: unknown) => narratePrograms(next, `Tend could not check the station's programs: ${messageOf(error)}`),
            ),
            { boundMs: PROGRAM_CHECK_JOIN_MS, timers },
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
      ...lifetime,
    }
    return {
      discard: () => lifetime.retire(),
      commit: () => {
        /* Revoke before swapping the pointer: a straggler from the old loop
           cannot paint over the new pair. Registry methods are concrete Map
           updates in SessionHost; all user input was validated above. */
        void current?.retire().catch(reportRetirementFailure)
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
        /* A hung old run cannot block reload; revocation is the write fence. */
        if (current !== undefined) {
          void current.retire().catch(reportRetirementFailure)
        }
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

  /** Every station this host runs for itself, with what it declared. A
   *  session-owned tree declares nothing: its handle holds no credentials. */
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

  /** The first-run check's own kind on the shared condition list. The
   *  check's outcome belongs to the activation that asked: a replaced
   *  activation's late answer withdraws instead of painting the new one. */
  const narratePrograms = (activation: Activation, failure: string | null) =>
    narrateCondition(
      writer,
      activation.config.id,
      "program-missing",
      failure,
      () => activationOf(activation.config.id) === activation,
    )

  /** The arrival's own kind on the shared condition list — nobody else's. */
  const narrateArrival = (activation: Activation, failure: string | null) =>
    narrateCondition(
      writer,
      activation.config.id,
      "arrival-failing",
      failure,
      () => activationOf(activation.config.id) === activation,
    )

  /** The activation whose machine and programs a station's sessions run: its
   *  own, or — session-owned — the station that hosted it, so a session moved
   *  into it keeps the program it was taught there. An owner not running
   *  offers nothing. */
  const runsOn = (stationId: string): Activation | undefined => {
    const activation = activationOf(stationId)
    return activation?.ownerStationId === undefined ? activation : activationOf(activation.ownerStationId)
  }

  /** The agent a station's record publishes: its own declared one, or — session-owned — its owner's, the one its sessions run. */
  const publishedAgentOf = (state: DirectoryState, config: StationConfig<unknown, unknown>) => {
    const agent = state.owner === undefined ? config.machine.agent : activationOf(state.owner.stationId)?.config.machine.agent
    return agent === undefined ? {} : declaredAgentOf(agent)
  }

  /** A session-owned tree declares where it runs, as every station does, and that is where its owner runs: the same transport, host and terminal. */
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

  /** The directory a `dir:<name>` gravestone stands for, when the id wears
   *  that shape at all. */
  const directoryNameOfGravestone = (stationId: string): string | undefined =>
    stationId.startsWith("dir:") ? stationId.slice("dir:".length) : undefined

  /** The declared agent program itself — conversation spawn's half of the
   *  declaration, live from the activation like every other lookup here.
   *  A directory that has never evaluated has no activation, so its
   *  gravestone answers the repair program: Tend is agent first, and a
   *  station that cannot run still gets one. */
  const agentProgram = (stationId: string): AgentProgram | undefined => {
    const activation = runsOn(stationId)
    if (activation !== undefined) return activation.programs.find(program => program.id === activation.config.machine.agent?.id)
    const name = directoryNameOfGravestone(stationId)
    return name !== undefined && directories.get(name) !== undefined
      ? REPAIR_PROGRAM
      : undefined
  }

  /** Every peer a running station's machine offers, in catalog order. An
   *  unavailable station declares nothing, so it offers nothing. */
  const agentPrograms = (stationId: string): readonly AgentProgram[] => {
    return runsOn(stationId)?.programs ?? []
  }

  /** The station whose agent layers a station's sessions resolve by: a
   *  session-owned station's owner, else itself. */
  const resolvesAs = (stationId: string): string =>
    activationOf(stationId)?.ownerStationId ?? stationId

  const handoffStrategies = (): readonly HandoffStrategy[] =>
    [...directories.values()].flatMap((state) => {
      const activation = state.activation
      return activation === undefined || activation.ownerSessionId !== undefined ? [] : activation.config.handoffs ?? []
    })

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
      await arrival.run(activation.handle, session, stationProps(activation.config)())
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
    return await activation.config.sessionCapabilities?.forSession(session, stationProps(activation.config)()) ?? []
  }

  const runGrantReview = async (
    stationId: string,
    request: import("../../../../packages/tend/src/station-config").GrantReviewRequest,
  ): Promise<unknown> => {
    const activation = stopped ? undefined : activationOf(stationId)
    if (activation === undefined) throw new Error(`The station "${stationId}" is not running to review this call.`)
    const section = activation.config.grantReview
    if (section === undefined) throw new Error(`The station "${stationId}" declares no grantReview.`)
    return await section.review(activation.handle, request, stationProps(activation.config)())
  }

  const declaresSessionLifecycle = (stationId: string): boolean =>
    activationOf(stationId)?.config.sessionLifecycle !== undefined

  /** The owner's activation, or the refusal that keeps §6 fail-closed: a
   *  session whose owner is not here cannot be removed or returned. */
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
      stationProps(activation.config)(),
    )
  }

  const runSessionRestore = async (
    stationId: string,
    session: { id: string; displayName: string; subtitle?: string; refs?: SessionRef[] },
  ): Promise<void> => {
    const activation = requireLifecycleActivation(stationId)
    const restore = activation.config.sessionLifecycle?.restore
    if (restore === undefined) return
    await restore(activation.handle, session, stationProps(activation.config)())
  }

  const mailRelations = (stationId: string, sender: string, recipient: string): readonly string[] => {
    const activation = activationOf(stationId)
    const relations = activation?.config.mail?.relations
    if (activation === undefined || relations === undefined) return []
    return relations(sender, recipient, stationProps(activation.config)())
  }

  const invokeAction = async (
    stationId: string,
    actionName: string,
    input: unknown,
    agent?: string | { readonly sessionId: string; readonly stationId: string },
    start?: SessionStart,
  ): Promise<unknown> => {
    /* The caller comes from wire authority, never action input: local agent
       credentials re-resolve here, while a remote daemon forwards the
       identity it already verified over the authenticated daemon channel. */
    let caller: ActionCaller = { kind: "user" }
    let agentStationId: string | undefined
    const isForwarded = agent !== undefined && typeof agent !== "string"
    if (agent !== undefined) {
      const identity =
        typeof agent === "string"
          ? options.sessions?.resolveAgent?.(agent)
          : agent
      if (identity === undefined) {
        throw new Error(
          "The Tend session credential cannot reach that procedure.",
        )
      }
      agentStationId = identity.stationId
      caller = { kind: "agent", sessionId: identity.sessionId }
    }
    if (stopped) {
      throw new Error(`The station "${stationId}" is not running.`)
    }
    const activation = activationOf(stationId)
    if (activation === undefined) {
      throw new Error(`The station "${stationId}" is not running.`)
    }
    const actions = activation.config.actions
    const action =
      actions !== undefined && Object.hasOwn(actions, actionName)
        ? actions[actionName]
        : undefined
    if (action === undefined) {
      throw new Error(
        `The station "${stationId}" has no action "${actionName}".`,
      )
    }
    const decoded = validateActionInput(action.input, input ?? {})
    /* The one seam (ADR 2026-10-01, one action seam): access, confirmation,
       review and record are decided here for every caller alike — the
       person's dispatch, the station's own agents and another station's. */
    const isPublished = activation.ownerSessionId === undefined
    const isForeignAgent = caller.kind === "agent" && agentStationId !== stationId
    const isDelegated = action.delegable === true && isPublished
    if (isForeignAgent && !(action.access === "all" && isPublished) && !isDelegated) {
      throw new Error(
        "The Tend session credential cannot reach that procedure.",
      )
    }
    if (action.confirm !== undefined && decoded[action.confirm] !== true) {
      throw new Error(`The action "${actionName}" asks for confirmation: a call sets ${action.confirm}: true.`)
    }
    /* A start's program is the explicit layer of the one resolution
       (AG-03, docs/adr/2026-09-30-agent-policy.md), judged before the action
       runs: a name the station does not offer refuses here, before the
       action prepares anything for a spawn it could never make. */
    if (start !== undefined) {
      resolveStationChoice(writer.current(), stationAgentsOf(resolvesAs(stationId), agentProgram(stationId), agentPrograms(stationId)), { program: start.program })
    }
    const runAction = async (): Promise<unknown> => {
      const props = stationProps(activation.config)()
      const result = await action.run(
        activation.handleFor(actorOf(caller, props), {
          kind: "action",
          action: actionName,
          caller,
          tags: action.mail === undefined ? [] : action.mail.tags,
        }, start),
        decoded as never,
        { ...props, caller, ...(start === undefined ? {} : { start: { program: start.program } }) },
      )
      /* A JSON result (§6): normalized by the same walk a draw takes, so a
         value JSON cannot carry refuses with its path named. */
      const carried = result === undefined ? {} : toJsonPaint(result, "the action result")
      return carried
    }
    const operation = `actions.${stationId}.${actionName}`
    if (caller.kind !== "agent") {
      const record = options.sessions?.recordPersonCall
      return record === undefined ? runAction() : record({ operation, input: decoded }, runAction)
    }
    if (action.access === "user" && action.delegable !== true) {
      throw new Error(`The action "${actionName}" is the user's; the Tend session credential cannot reach it.`)
    }
    /* DAY-07 (Brian, 2026-10-02): an agent identity forwarded over the daemon
       channel was admitted by the reading daemon, where its session, its
       grants and the issuer's review live; access and confirmation are
       judged here again above, and the call journal is the reading daemon's. */
    if (isForwarded) return runAction()
    const resource = action.grantResource === undefined ? "@action" : decoded[action.grantResource]
    if (typeof resource !== "string" || agentStationId === undefined || activationOf(agentStationId) === undefined) {
      throw new Error(`The Tend session credential has no current grant for action "${actionName}".`)
    }
    const admit = options.sessions?.admitGrantedCall
    if (admit === undefined) throw new Error("Session grant admission is unavailable on this daemon.")
    /* Another station's agent reaches a station-local delegable action only in
       the person's place; the station's own agents keep their session route. */
    const isInPersonsPlace = action.access === "user" || (isForeignAgent && action.access !== "all")
    return admit({ sessionId: caller.sessionId, issuer: agentStationId,
      for: isInPersonsPlace ? "user" : "session",
      operation, resource, input: decoded }, runAction)
  }

  /** DAY-07: an agent of a station here calls an action a reached machine
   *  hosts. This daemon holds its session, its grants and its issuer's
   *  review, so it admits the call as `invokeAction` would — against the
   *  action as that machine lists it — and journals it; `forward` carries
   *  it across the link, where access and confirmation are judged again. */
  const admitRemoteAgentAction: AdmitRemoteAgentAction = async (call, forward) => {
    const operation = `actions.${call.station}.${call.action}`
    const listing = (await options.remoteStations?.actionListings?.() ?? []).find((each) => each.operation === operation)
    if (listing === undefined) throw new Error("The Tend session credential cannot reach that procedure.")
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
      operation, resource, input: call.input }, forward)
  }

  /** What this daemon hosts — the answer it gives a reading daemon too. */
  const localStationActions = (): StationActionListing[] =>
    writer.current().stations.flatMap((station) => {
      const activation = activationOf(station.id)
      return activation === undefined || activation.ownerSessionId !== undefined ? [] : stationAgentCallableActions(activation.config)
    })

  /** `tend.stations.actions`: this daemon's own, then each reached machine's; a station both list stays this daemon's. */
  const listStationActions = async (): Promise<StationActionListing[]> => {
    const here = localStationActions()
    const remote = await options.remoteStations?.actionListings?.() ?? []
    const local = new Set(here.map((listing) => listing.station))
    return [...here, ...remote.filter((listing) => !local.has(listing.station))]
  }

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

  /** Whether this daemon hosts a declaration by delegating it to an SSH
   * machine. The one home for that rule: evaluation stores it per directory,
   * and a captured reload target answers from its own config. */
  const declaresRemote = (config: StationConfig): boolean =>
    machineId === "local" && config.machine.transport === "ssh"

  const evaluate = async (state: DirectoryState, fingerprint: string) => {
    let declared: StationConfig | undefined
    try {
      const bundle = await buildStationBundle({
        ...discovery,
        entryPath: state.entryPath,
        directoryName: state.name,
        stateDirectory,
      })
      declared = bundle.config
      const file = await readStationSettingsFile(state.directory, state.name)
      const admitted = admitStationSettings(bundle.config, file.values, state.name)
      const config = admitted.config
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
      state.refusedSettings = undefined
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const refusal = clampDetail(message, "The reload failed.")
      state.failed = {
        fingerprint,
        ...(state.fingerprint === undefined ? {} : { whole: state.fingerprint.whole }),
        message: refusal,
      }
      state.evaluated = undefined
      state.refusedSettings = isSettingsRefusal(refusal) ? declared?.settings : undefined
    }
  }


  /** Restore one receipt, or say why one could not be: a refusal, or
   *  `undefined` for the quiet outcomes (restored, or a pin that now
   *  belongs to a remote machine). */
  const restoreFrom = async (
    state: DirectoryState,
    pin: StationPin,
  ): Promise<StationPinRefusal | undefined> => {
    let admitted: {
      config: StationConfig
      settings: Readonly<Record<string, unknown>>
    }
    try {
      const config = await loadStationBundle({ bundlePath: pin.stationPath })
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

  /** Restore one local receipt. Discovery remains the authority for the
   * current directory, which may stand ready behind the restored pair. The
   * frame only speaks for a station the document remembers activating —
   * a first sighting has no pin to miss. */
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
    /** The definition's icon and titled actions (ledger 177). */
    icon?: string
    actions?: StationActionFacts[]
    /** The declared agent program (AG-03): what a new conversation starts
     *  on unless the start names another — its id, name and mark, as the
     *  record keeps them (`declaredAgentOf`). */
    agent?: string
    agentLabel?: string
    agentIcon?: string
    conditions: Array<{ kind: FrameKind; detail: string }>
    real: boolean
    /** Whether the version that will run has a loop — a loop-failing
     *  condition with no loop to own it could otherwise never end. */
    hasLoop: boolean
    /** Same rule for arrivals: the narration ends with its owner. */
    hasArrival: boolean
    /** The built view the wire should point at, when the station has one. */
    view: { href: string; fingerprint: string } | null
    pendingVersion: { fingerprint: string } | null
    /** The session a session-owned station lives and dies with. */
    ownerSessionId?: string
  }
  type ActivationAction = {
    state: DirectoryState
    ready: ReadyVersion
  }

  type ViewEntry = NonNullable<DirectoryState["views"]>[number]

  /** The one history entry for a whole fingerprint, optionally required to
   *  sit beside a particular entry graph. */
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

  /** History holds one entry per whole fingerprint; a repeat is the same version. */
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
    ])
  }

  let durableOwnershipClaims: readonly {
    readonly stationId: string
    readonly sourceName: string
    readonly host: string
  }[] = []

  let discoveredNames = new Set<string>()

  /** A failed self-reload's sentence, while the pair it tried still stands. */
  const standingSelfReloadFailure = (state: DirectoryState): string | undefined => {
    const tried = state.selfReload
    return tried?.failure !== undefined &&
      tried.from === state.activation?.versionFingerprint &&
      tried.to === state.ready?.versionFingerprint
      ? tried.failure
      : undefined
  }

  /** One more claimant in the durable claims' own vocabulary. */
  type SourceClaim = { readonly stationId: string; readonly sourceName: string }
  const reloadClaim = (target: ReloadTarget): SourceClaim => ({
    stationId: target.ready.config.id,
    sourceName: target.state.name,
  })

  /** Every current declaration and retained generation claims independently.
   * Repeated evidence for one source is one claimant; a pending identity never
   * erases the identity its still-running last-good generation owns. */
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

  /** More than one distinct source claims the id. */
  const contested = (
    claims: ReadonlyMap<string, ReadonlySet<string>>,
    stationId: string | undefined,
  ): boolean =>
    stationId !== undefined && (claims.get(stationId)?.size ?? 0) > 1

  /**
   * The §6/§11 world, computed without side effects: what the board should
   * say, and which activations must change to make it true. The document is
   * written before any loop starts, so a first run always finds its region.
   */
  const computeWorld = (
    reloadTarget?: ReloadTarget,
    deferredRemoteStates: ReadonlySet<DirectoryState> = new Set(),
    remoteHandoff?: DirectoryState,
  ): {
    desired: Desired[]
    actions: ActivationAction[]
    seenIds: Set<string>
    rehomes: Array<{ from: string; to: string }>
  } => {
    const ordered = [...directories.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    )

    /* Who claims which id, as the world on disk intends it now. */
    const readyToRun = (state: DirectoryState): ReadyVersion | undefined =>
      sourceReservations.has(state.name) && installingReservedSource !== state.name
        ? undefined
        : state === reloadTarget?.state
        ? reloadTarget.ready
        : state.activation === undefined
          ? state.restored ?? state.ready
          : undefined
    const willRunOf = (state: DirectoryState): StationConfig | undefined =>
      readyToRun(state)?.config ?? state.activation?.config
    const isRemote = (state: DirectoryState): boolean => {
      if (state === reloadTarget?.state) return declaresRemote(reloadTarget.ready.config)
      // Only the explicitly admitted handoff may hide a live local owner.
      // Publishing another station must preserve this owner's entire record.
      if ((state.activation !== undefined || state.restored !== undefined) && state !== remoteHandoff) return false
      // An unprepared transfer has no new remote owner: show the local
      // activation or directory placeholder until source preparation passes.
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
    /* Which ids already have a running claimant — wherever it sorts. A
       colliding placeholder must never shadow the record a running station
       owns: that would replace its title, draw, and sessions with nothing. */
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
            pendingVersion: null,
          })
        }
        continue
      }

      if (willRun === undefined) {
        /* Nothing has ever evaluated here: the directory-titled region — or,
           for a session-owned tree that failed to come back, the owned id
           itself, so the owner keeps the record it will re-activate. */
        if (failedCurrent !== undefined) {
          const id = state.owner === undefined ? `dir:${state.name}` : ownedStationIdOf(state.name)
          if (!seenIds.has(id)) {
            seenIds.add(id)
            desired.push({
              id,
              title: state.owner === undefined ? state.name : id,
              conditions: [
                { kind: "reload-failing", detail: failedCurrent.message },
              ],
              real: false,
              hasLoop: false,
              hasArrival: false,
              view: null,
              pendingVersion: null,
              ...owned,
            })
          }
        }
        continue
      }

      /* The version this record points at: the pair about to run, else the
         one running. Its view and its narration read the same entry. */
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
          kind: "reload-failing",
          detail: failedCurrent.message,
        })
      }
      if (state.unpinnedFrame !== undefined) {
        conditions.push({
          kind: "unpinned-activation",
          detail: state.unpinnedFrame,
        })
      }
      /* A broken view narrates on the same kind — the entry may be healthy
         while the view is not, and only one sentence per kind stands, so
         the entry's failure wins when both are present. */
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
      /* A version about to activate ends the failed try's narration with it. */
      const selfReloadFailure = ready === undefined ? standingSelfReloadFailure(state) : undefined
      if (selfReloadFailure !== undefined && !conditions.some(condition => condition.kind === "reload-failing")) {
        conditions.push({ kind: "reload-failing", detail: selfReloadFailure })
      }
      if (colliding) {
        if (state.activation === undefined) {
          /* Never-running claimants surface the id once, the id for a
             title — and only when nobody runs it: a running claimant owns
             the entry wherever it sorts. */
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
              pendingVersion: null,
              ...owned,
            })
          }
          continue
        }
        /* A collision freezes what runs: the running claimant keeps its
           version, upgrades wait for the collision to end. */
        const running = state.activation.config
        if (!seenIds.has(running.id)) {
          seenIds.add(running.id)
          desired.push({
            id: running.id,
            title: running.title,
            ...(running.icon === undefined ? {} : { icon: running.icon }),
            actions: stationActionFacts(running),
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
            pendingVersion:
              state.ready !== undefined &&
              state.ready.versionFingerprint !==
                state.activation.versionFingerprint
                ? { fingerprint: state.ready.versionFingerprint }
                : null,
            ...owned,
          })
        }
        continue
      }

      if (
        ready !== undefined &&
        state.activation?.versionFingerprint !== ready.versionFingerprint
      ) {
        actions.push({
          state,
          ready,
        })
      }
      if (!seenIds.has(willRun.id)) {
        seenIds.add(willRun.id)
        /* The directory has just earned its declared id: whatever was born
           under its `dir:<name>` gravestone comes home with the name. */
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
          ...publishedAgentOf(state, willRun),
          conditions,
          real: true,
          hasLoop: willRun.loop !== undefined,
          hasArrival: willRun.arrival !== undefined,
          view: viewFor(state, publishedFingerprint, willRun.id),
          pendingVersion:
            state.ready !== undefined &&
            state.ready.versionFingerprint !== publishedFingerprint
              ? { fingerprint: state.ready.versionFingerprint }
              : null,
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

  const publishWorld = async (
    reloadTarget?: ReloadTarget,
    remoteHandoff?: DirectoryState,
    deferredRemoteStates?: ReadonlySet<DirectoryState>,
    beforePersist?: () => void,
    retainedPublication?: { readonly invocationId: string; readonly binding: string; readonly fingerprint: string; readonly receipt?: StationReloadReceipt },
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
    )
    /* Before the world is published, so the emptied gravestone leaves in the
       same write that names the declared id. */
    for (const { from, to } of rehomes) {
      await options.rehomeSessions?.(from, to)
    }
    const reservedStationIds = new Set([...sourceReservations.values()].flatMap(({ claim }) =>
      claim.expectedStationId === undefined || installingReservedSource === claim.directoryName
        ? [] : [claim.expectedStationId, claim.stationId]))
    const prepared: PreparedActivationCommit[] = []
    let committed = false
    try {
      for (const action of actions) prepared.push(prepareActivationCommit(action.state, action.ready))
      const pinActivations = actions.filter(
        ({ state, ready }) => state.restored !== ready,
      )
      const retiring = [...retirements]
      const remoteRetiring =
        remoteHandoff?.activation === undefined
          ? []
          : [{ state: remoteHandoff, activation: remoteHandoff.activation }]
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

      const published = await writer.writeIfChanged(
        (document: StateDocument): StateDocument | undefined => {
          const existing = new Map(
            document.stations.map((station) => [station.id, station]),
          )
          const next: StationRecord[] = desired.map((entry) => {
            /* EVERY entry preserves what the document already holds for its id —
               placeholders included: a duplicate-id standoff over a dormant
               record must not erase its sessions (§11 keeps them), its draw, or
               its title. Display regions (dir:*) never collide with real ids,
               so this is a no-op for them. */
            const record = existing.get(entry.id)
            const preserved = (record?.conditions ?? []).filter(
              (condition) =>
                !RECONCILER_KINDS.includes(condition.kind) &&
                /* A loop-failing narration whose owner no longer exists could
                   never be taken back — the loop-less version has no run to
                   succeed. It ends with the loop that raised it. */
                !(condition.kind === "loop-failing" && !entry.hasLoop) &&
                !(condition.kind === "arrival-failing" && !entry.hasArrival),
            )
            const icon = entry.real ? entry.icon : record?.icon
            const actions = entry.real ? entry.actions : record?.actions
            return {
              id: entry.id,
              title: entry.real ? entry.title : (record?.title ?? entry.title),
              ...(icon === undefined ? {} : { icon }),
              ...(actions === undefined ? {} : { actions }),
              ...declaredAgentFieldsOf(entry.real ? entry : record),
              updatedRevision: record?.updatedRevision ?? 0,
              /* The user's defaults are the record's, not the version's: a
                 reload or a standoff never resets what a station's sessions
                 wear. */
              ...(record?.defaults === undefined
                ? {}
                : { defaults: record.defaults }),
              draw: record?.draw ?? null,
              view: entry.real ? entry.view : null,
              pendingVersion: entry.real ? entry.pendingVersion : null,
              conditions: [...preserved, ...entry.conditions],
              sessions: record?.sessions ?? [],
              ...(entry.ownerSessionId === undefined ? {} : { ownerSessionId: entry.ownerSessionId }),
              /* The station's own boards are the record's, like its draw and
                 its sessions' boards: no pass or reload erases a drawing.
                 Last, where board.patch leaves them, so a pass over a
                 freshly drawn board finds nothing changed. */
              ...(record?.boards === undefined ? {} : { boards: record.boards }),
            }
          })
          /* Records nothing on disk speaks for anymore: sessions keep them
             alive under station-unavailable; empty ones leave with their code. */
          for (const station of document.stations) {
            if (seenIds.has(station.id)) continue
            if (station.sessions.length === 0 && !reservedStationIds.has(station.id)) continue
            /* An owned station outliving its owner is nobody's now. */
            const { ownerSessionId: _retiredOwner, ...retained } = station
            next.push({
              ...retained,
              view: null,
              pendingVersion: null,
              conditions: [
                ...station.conditions.filter(
                  (condition) =>
                    !RECONCILER_KINDS.includes(condition.kind) &&
                    /* The removed station's code is stopped; a loop narration
                       with no loop behind it would stand forever. */
                    condition.kind !== "loop-failing" &&
                    condition.kind !== "arrival-failing",
                ),
                {
                  kind: "station-unavailable",
                  detail: reservedStationIds.has(station.id)
                    ? "The station source is reserved for publication."
                    : `No directory declares "${station.id}" anymore.`,
                },
              ],
            })
          }
          const unchanged =
            JSON.stringify(next) === JSON.stringify(document.stations)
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
            : { ...document, stations: next }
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
          /* This callback runs inside the writer's serialization, before
             persistence. Prepare against the exact document being accepted so a
             session write already ahead of this publication cannot lose its
             historical adapter. */
          registry = options.sessions?.prepareAdapterRegistry(
            registryUpdate,
            nextDocument,
          )
          beforePersist?.()
          return nextDocument
        },
        () => {
          /* Persistence is complete and writer.current() is the new document,
             but stream subscribers have not seen it yet. Switch every action,
             arrival, adapter and loop lookup in this synchronous handoff. */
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
          committed = true
        },
      )
      /* The receipt is written between the pointer committing and the loops
         starting: later would let a loop's first publication race the reload's
         own receipt (pinned by the scheduler-throw reload test). */
      await persistActivatedPins(pinActivations)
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
      throw error
    }
  }

  /** One admission boundary owns discovery, reload and release through their
   * complete side effects. Internal operations never enqueue behind themselves. */
  let admissionTail: Promise<void> = Promise.resolve()
  const admitHosting = <Result>(run: () => Promise<Result>): Promise<Result> => {
    const completion = admissionTail.then(run)
    admissionTail = completion.then(() => undefined, () => undefined)
    return completion
  }
  /** Fresh work is refused by explicit stop and by scope/root closure alike;
   * the two flip at different moments, so both terms stay. Accepted work
   * keeps its own mid-operation `stopped` checks: it must still complete. */
  const admitting = (): boolean => !stopped && hostingScope.accepting
  const closeAdmission = (): void => {
    stopped = true
  }
  hostingScope.own(() => {
    closeAdmission()
    return admissionTail
  })

  /** A successful disk activation leaves its receipt after its pointer is
   * published and before its loop begins; a failed reload keeps the old pin. */
  const persistActivatedPins = async (
    activations: readonly ActivationAction[],
  ): Promise<void> => {
    if (machineId !== "local") return
    /* Receipts touch disjoint directories; a cold boot with many
       activations writes them side by side. */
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

  /** Refresh the complete declaration set without activation, remote sync or
   * retirement, and answer with the discovered directory names (`undefined`
   * once stopped). Reload uses this after waiting for admission, before
   * mutation. A prepared create names its own destination as `excludeName`
   * so ordinary evaluation never runs over a generation it already holds. */
  /** The pair the board should stand ready for this directory: the running
   *  activation when nothing changed, its fresh settings when only the tree
   *  did, or the evaluation's own reading. A settings refusal stands the
   *  pending pair down and lands on the frame like any evaluation failure. */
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
        state.failed = {
          fingerprint: activationFingerprint,
          message: clampDetail(messageOf(error), "The reload failed."),
        }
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

  /** The directory a station's person owns: a native's overlay beside the
   *  user's root, or the written station's own directory. */
  const personDirectoryOf = (state: DirectoryState): string =>
    state.origin === "native" && state.native !== undefined
      ? state.native.overlay
      : state.directory

  /** Where a station's source tree stands: a native's composed directory, or
   *  the written station's own directory under the user's root. */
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
    /* The overlay is laid over the shipped tree by path: an overlay file
       replaces the native's file of the same path, anything else is added. */
    if (standing) {
      await cp(overlay, composed, { recursive: true, dereference: true, force: true })
    }
  }

  /** Rebuild every native's composed directory whose shipped tree or overlay
   *  moved since the last pass — an app update or a settings save — before the
   *  pass fingerprints and evaluates it. */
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

    /* Establish every declaration before any activation/sync side effect.
       Global duplicate arbitration must see local and SSH sources together. */
    for (const entry of found) {
      const state = directories.get(entry.name) ?? {
        name: entry.name,
        directory: entry.directory,
        entryPath: entry.entryPath,
      }
      /* A name can move roots (a written copy shadows a native): the bytes are
         the same or the fingerprint compare below owns the difference, but the
         path must be the entry's before evaluation reads its entry path. */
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
      // Reverting to cached bytes can also revert the selected machine.
      // That declaration must follow the bytes even when no build is needed.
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

  /** A reload's admitted operation refreshes the complete declaration set
   * and durable claims first, then refuses a target whose directory is gone. */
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

  /** The sentence a running version's own code has on its frame — what this
   *  daemon refused of it — or undefined while it runs clean. */
  const runningFailureOf = (stationId: string): string | undefined =>
    writer.current().stations
      .find(station => station.id === stationId)
      ?.conditions.find(condition => RUNNING_CODE_KINDS.includes(condition.kind))
      ?.detail

  /** A running version this daemon refuses does not wait for a press when a
   *  newer passing one stands ready: hosting loads it inside the pass that
   *  sees both, and the station's history says which and why. Each pair is
   *  tried once; a failed try stands on the frame as reload-failing until
   *  either version changes, so nothing retries in a loop. */
  const reloadFailingRunningVersions = async (): Promise<void> => {
    for (const state of [...directories.values()]) {
      if (stopped) return
      const running = state.activation
      const ready = state.ready
      if (running === undefined || ready === undefined || ready.versionFingerprint === running.versionFingerprint) continue
      if (state.owner !== undefined || sourceReservations.has(state.name)) continue
      const stationId = running.config.id
      const failure = runningFailureOf(stationId)
      if (failure === undefined) continue
      if (state.selfReload?.from === running.versionFingerprint && state.selfReload.to === ready.versionFingerprint) continue
      const claims = collectClaims()
      if (contested(claims, stationId) || contested(claims, ready.config.id)) continue
      const tried: NonNullable<DirectoryState["selfReload"]> = { from: running.versionFingerprint, to: ready.versionFingerprint }
      state.selfReload = tried
      try {
        await publishWorld(Object.freeze({ stationId, state, directory: state.directory, ready }))
      } catch (error) {
        tried.failure = clampDetail(`The newer version would not load in place of the failing one: ${messageOf(error)}`, "The reload failed.")
        await publishWorld()
        continue
      }
      await recordReload(ready.config.id, state, {
        author: { kind: "station", id: ready.config.id },
        subject: "Reloaded on its own",
        body: `The running version failed on this Tend: ${asSentence(failure)} A newer version was ready, so it loaded in its place.`,
      })
    }
  }

  const pass = async (mode: "local" | "full" = "full") => {
    const localOnly = mode === "local"
    const deferredRemoteStates = new Set<DirectoryState>()
    const present = await discoverDeclarations()
    if (present === undefined || stopped) return
    /* Discovery skips reserved sources, so they join the present set here:
       kept out of retirement and pin pruning while their evidence is owned. */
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
    /* A session-owned state is hosted by its owner standing, not by a name
       on disk: it joins the kept set once the records are restored, so the
       sweeps below keep it and its machine is declared like any other. */
    for (const state of ownedStates()) kept.add(state.name)

    /* Removal follows a complete declaration scan. Remote custody is retained
       until reconciliation can distinguish a rename from a removal. */
    for (const [name, state] of directories) {
      if (!kept.has(name) && state.delegatedStationId === undefined) {
        directories.delete(name)
        retirements.add(state)
        /* The receipt leaves with its directory, not at the next boot. */
        if (machineId === "local") {
          await removeStationPin({ stateDirectory, directoryName: name })
        }
      }
    }

    /* One inspection per directory per daemon: a remote directory takes its
       local pin with it, a local one restores its receipt. */
    for (const name of present) {
      const state = directories.get(name)!
      if (state.pinInspected === true) continue
      state.pinInspected = true
      if (state.activation === undefined) {
        // Durable remote custody supersedes a local receipt. A newly selected
        // remote destination does not: keep the old pair until preparation.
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
    /* The machine each definition names, gathered in the one pass that reads
       every source. A directory whose entry no longer evaluates declares
       nothing, and simply leaves this map. */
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

    /* An authored station can move one stable id from SSH to local while the
       remote host is down. Retain its remote sessions as history first; do
       not retire, release, or contact that host. This runs in local-only
       reconciliation too, so the local activation is never deferred. */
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
        // A direct full tick has no earlier pre-wire publication to restore
        // the last-good local pair. Publish it before preparing its handoff.
        if (state.activation === undefined && state.restored !== undefined) {
          await publishWorld()
          if (stopped) return
        }
        let retirementPending = false
        const retiresRemote = state.delegatedStationId !== undefined && state.delegatedStationId !== evaluatedConfig.id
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
          }, state.activation === undefined && !retiresRemote ? undefined : async () => {
            // Collection has proved the transfer before this irreversible
            // handoff; remote authority cannot publish before it completes.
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
        state.delegatedStationId = evaluatedConfig.id
        state.ready = undefined
        continue
      }
      /* The view rides the WHOLE fingerprint only beside a valid entry
         graph. A view-only edit rebundles without reevaluating code, then
         stands ready with that code; a failed entry or view build keeps the
         previous active pair whole. */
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
            const source = await buildStationViewModule(viewPath)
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
            /* A first activation with no retained receipt starts the valid
               entry behind the established default-view fallback and
               narration. Once a station is active or restored, a broken
               replacement never becomes ready: the old code/view pair
               remains whole until a passing build. */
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
      /* Config and controller bytes travel as one pair. An active or restored
         generation of this entry graph keeps its own pair through a view-only
         change, so a restored pin's controller survives a later reload
         byte-for-byte; otherwise the ordinary evaluation supplies both. */
      const readyEntry = await readyEntryFor(state, activationFingerprint, fingerprint.whole)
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
      /* A stale activation is retired by publishWorld's prepared handoff;
         a stale id is handled there too — removal and addition in one pass. */
    }

    /* Reconcile the complete discovery snapshot before retiring anything.
       A directory rename can otherwise look like deletion followed by an
       unrelated addition and briefly tombstone the same declared identity. */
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
    await reloadFailingRunningVersions()
    for (const state of directories.values()) {
      if (!sourceReservations.has(state.name)) pruneViewHistory(state)
    }
  }

  /** Single flight by construction: a trigger arriving while a pass runs
   *  receives that pass. A caller still receives the exact rejection. */
  const runPass = (run: () => Promise<void>): Promise<void> => {
    if (!admitting()) return Promise.resolve()
    if (current !== null) return current
    const tracked: Promise<void> = admitHosting(run).finally(() => {
      if (current === tracked) current = null
    })
    current = tracked
    return tracked
  }

  const tick = (): Promise<void> => runPass(() => pass())

  const latch = (error: unknown): void => {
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
        local.resolve()
      } catch (error) {
        local.reject(error)
        throw error
      }
      if (options.remoteStations !== undefined) await pass("full")
    })
    /* The caller owns the local half through `beforeServing`. The background
       half is owned here: its failure is latched for the poll fiber, which
       reports it whether it joins this pass or starts after it settled. */
    void complete.then(() => undefined, (error: unknown) => {
      if (localReconciled) latch(error)
    })
    return beforeServing
  }

  /** The poll fiber's view of a pass: its settlement, with a failure latched
   *  for the report that follows. Interrupting the fiber — the hosting scope
   *  closing — joins the running pass rather than orphaning it. */
  const observe = (running: Promise<void>): Effect.Effect<void> =>
    Effect.async<void>((resume) => {
      const settled = running.then(() => undefined, (error: unknown) => { latch(error) })
      void settled.then(() => resume(Effect.void))
      return Effect.promise(() => settled)
    })

  /* This adapter owns only a foreign timer. The fiber owns the cadence, so
     its interruption is the one place a pending turn is cleared. */
  const wait = (delayMs: number): Effect.Effect<void, unknown> =>
    Effect.async<void, unknown>((resume) => {
      try {
        const timer = timers.setTimeout(() => resume(Effect.void), delayMs)
        return Effect.sync(() => timers.clearTimeout(timer))
      } catch (error) {
        resume(Effect.fail(error))
      }
    })

  /** Polling is one fiber of the hosting scope: shutdown interrupts it there,
   *  and an interrupted turn joins whatever pass it was observing. The latch
   *  is drained once more as the fiber ends, so a pass that fails while
   *  shutdown joins it is reported like any other: the interruptor latches
   *  the failure before the fiber can reach the report that follows a turn. */
  const startPolling = (): void => {
    if (!admitting() || pollingStarted || pollIntervalMs === 0) return
    pollingStarted = true
    hostingScope.runFork(Effect.gen(function*() {
      reportLatchedFailure()
      while (admitting()) {
        /* A pass already running — pre-wire convergence, or a caller's tick —
           is joined; the next turn is measured from its settlement. */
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
    /* Admission may wait behind a poll: validate the values as handed over,
       not whatever the caller's records hold once the turn arrives. */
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
      /* Nothing may stand on disk where the source lands; the parent is
         re-inspected on both sides of the probe. */
      const assertAbsent = async () => {
        inspectParent().close()
        const occupied = await lstat(destination).then(() => true, error => {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
          throw error
        })
        if (occupied) refuse("the destination is already owned")
        inspectParent().close()
      }
      /* Read after each declaration refresh: no hosted directory, remote
         custody or durable claim may hold the name, and the id must stay
         uncontested once this generation claims it. */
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
      /* A fresh create needs an empty landing; a recorded one needs its exact tree there. */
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
      /* Seeded as discovery would otherwise evaluate it: the retained config,
         bytes and view outcome stand ready and are served as this version. */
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
            ...shippedSourceOf(state, actual.whole), ...await shippedHistoryOf(generation.config.id) })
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
        // Published source belongs to the caller's recovery owner, never cleanup here.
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
      if (directories.get(directoryName)?.activation?.config.id !== expectedStationId && remoteOwner?.stationId !== expectedStationId) return { status: "rejected", reason: "expected-station" }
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
  /* One adapter for the owner's readings of its own root; opened on first
     use, closed with the hosting. The sync pass reads through it without
     admission — it already holds the admission tail. */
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
  /** A Reload from the app or `host.reload` is the user's in-place change:
   *  the entry is authored by the user, says so, and carries the file delta
   *  against the tree the log last saw activated. No message is demanded of
   *  a person. A tree the owner cannot read as a source still records the
   *  reload, with the reason in the body and no `to` digest. Only the owner
   *  writes it: a hosting daemon's log is what the owner ships with each
   *  sync, and a local entry there would be rebuilt away by the next. */
  const recordReload = async (
    stationId: string,
    state: DirectoryState,
    entry: { readonly author: StationChangeAuthor; readonly subject: string; readonly body: string },
  ): Promise<void> => {
    if (options.changes === undefined || machineId !== "local") return
    const inspected = readSourceTree(sourceRootOf(state), state.name)
    const to = inspected.status === "ready" ? { sourceDigest: inspected.source.sourceDigest, manifest: inspected.source.manifest } : null
    const unreadable = inspected.status === "ready" ? [] : [`The tree could not be read as a source: ${inspected.reason}.`]
    await options.changes.record({ stationId, requestId: `reload-${randomUUID()}`, author: entry.author,
      subject: entry.subject, body: [entry.body, ...unreadable].filter(part => part.length > 0).join("\n\n"),
      from: await options.changes.reading(stationId), to })
  }
  /** The change log rides beside every sync, so a hosting daemon answers the same history; a replacement's own entry follows with the next sync, since it is written once the generation activates. */
  const shippedHistoryOf = async (stationId: string): Promise<{ history?: readonly StationChange[] }> => {
    if (options.changes === undefined) return {}
    const history = shippableStationHistory(await options.changes.history(stationId))
    return history.length === 0 ? {} : { history }
  }
  /** What a hosting daemon is told about the tree it receives: the reading at this fingerprint, taken once; a tree that would not read is read again next time. */
  const shippedSourceOf = (state: DirectoryState, fingerprint: string): { source?: ShippedSource } => {
    if (state.shippedSource?.fingerprint !== fingerprint) {
      const inspected = readSourceTree(sourceRootOf(state), state.name)
      if (inspected.status !== "ready") return {}
      state.shippedSource = { fingerprint, source: { destinationName: state.name, sourceDigest: inspected.source.sourceDigest, manifest: inspected.source.manifest } }
    }
    return { source: state.shippedSource.source }
  }
  /* Session-owned stations: activated from a directory outside the root for
     one of the caller's sessions, without journal, pin or view. The state
     sits in `directories` like any other, named so no root entry can meet
     it, and lives exactly as long as its owner stands on the document. */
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
  /** Every session standing on the document, read once per document. */
  const sessionsStanding = (document: StateDocument): Set<string> =>
    new Set(document.stations.flatMap(station => station.sessions.map(session => session.id)))
  /** The tree behind a session-owned activation, read as the fence reads
   *  every published source: a canonical directory outside the roots this
   *  daemon owns, holding an entry, with no symlink, dot-name, backup or
   *  node_modules anywhere inside. */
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
  /** Build the owned tree the way `evaluate` builds a discovered one, then
   *  hold it to what a session-owned station may declare. */
  const buildOwned = async (canonical: string, stationId: string, fingerprint: DirectoryFingerprint): Promise<ReadyVersion> => {
    const refuse = (detail: string): never => ownedRefusal(stationId, detail)
    const found = await stationEntryNameInDirectory(canonical)
    const entryName = found === undefined ? refuse("the directory holds no tend.station.ts") : found
    const bundle = await buildStationBundle({
      ...discovery,
      entryPath: join(canonical, entryName),
      directoryName: `owned-${stationId}`,
      stateDirectory,
    })
    const config = bundle.config
    if (config.id !== stationId) refuse(`the tree declares "${config.id}"`)
    if (config.loop !== undefined) refuse("a session-owned station declares no loop")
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
  /** The owned state as discovery would otherwise leave it: evaluated and
   *  ready, its pair recorded with no view, so the next publication runs it. */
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
        /* A standing owned station keeps its record behind the failure,
           wearing reload-failing like a discovered one. */
        if (existing !== undefined) {
          existing.fingerprint = fingerprint
          existing.failed = { fingerprint: fingerprint.activation, message: failureMessage(error, "The reload failed.") }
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
  /** Boot: every recorded owned station whose owner still stands comes back
   *  from its directory — a failed build wears reload-failing with the owner
   *  kept; an owner that is gone takes its record with it. Runs inside the
   *  first pass, before the sweeps, so the predicate keeps what it seeds. */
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
          state.failed = { fingerprint: fingerprint.activation, message: failureMessage(error, "The reload failed.") }
        }
      } catch (error) {
        state.discoveryFailed = { message: failureMessage(error, "Station discovery failed.") }
      }
    }
    if (kept.length !== records.length) await writeOwnedRecords(kept)
  }
  /** An owner leaving the document retires what it owned: the state moves
   *  to retirements, its record leaves the file, and one publication ends
   *  its code. Sessions still standing in the retired station fall under the
   *  ordinary station-unavailable rule — nothing is killed. */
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
  /** `tend.stations.release`: the caller lets go of a station it hosts for
   *  one of its sessions, judged on the current document. The same path an
   *  orphan takes, one publication; an id already released answers quietly. */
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
        const isRunning = standing !== undefined && !standing.conditions.some(condition => condition.kind === "station-unavailable")
        if (isRunning) refuse("it is not session-owned")
        return
      }
      const owner = state.owner.session
      const caller = document.stations.find(station => station.id === callerStationId)
      if (!caller?.sessions.some(session => session.id === owner)) refuse(`its owner "${owner}" is not in "${callerStationId}"`)
      await retireOwned(state)
      await publishWorld()
    })
  }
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
        [...directories].find(([, state]) => state.activation?.config.id === stationId || state.delegatedStationId === stationId)?.[0] ??
        options.remoteStations?.ownershipClaims().find(claim => claim.stationId === stationId)?.sourceName ??
        durableOwnershipClaims.find(claim => claim.stationId === stationId)?.sourceName
      if (directoryName === undefined) return { status: "unavailable", reason: `no running station "${stationId}"` }
      const state = directories.get(directoryName)
      /* A native is hosted from its composed directory, so that is the tree
         the configuration owner reads. */
      return readSourceTree(state === undefined ? stationsRoot : sourceRootOf(state), directoryName)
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
    const schema = state.refusedSettings ?? declared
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
    return state.failed !== undefined && isSettingsRefusal(state.failed.message)
      ? { ...withSettings, needsSetup: state.failed.message }
      : withSettings
  }
  const stations = (): StationRow[] =>
    [...directories.values()]
      .filter((state) => !isOwnedName(state.name))
      .map(stationRow)
      .sort((left, right) => left.name.localeCompare(right.name))
  const currentFailure = (state: DirectoryState): string | undefined => {
    if (state.discoveryFailed !== undefined) return state.discoveryFailed.message
    const failed = state.failed
    return failed !== undefined && failed.fingerprint === state.fingerprint?.activation
      ? failed.message
      : undefined
  }
  const holdsReadme = async (directory: string): Promise<boolean> =>
    stat(join(directory, "README.md")).then(
      (entry) => entry.isFile(),
      () => false,
    )
  /** The station's README where it actually lives: the person's own files
   *  first, then the tree the station is hosted from — for a shipped
   *  station, the composed tree holding the bundle's README. */
  const readmeOf = async (state: DirectoryState): Promise<string | undefined> => {
    for (const directory of new Set([personDirectoryOf(state), state.directory])) {
      if (await holdsReadme(directory)) return join(directory, "README.md")
    }
    return undefined
  }
  const repairBrief = async (name: string): Promise<RepairBrief> => {
    const state = directories.get(name)
    if (state === undefined) throw new Error(`There is no station named "${name}".`)
    /* A shipped station's repair session lands in the person's own directory:
       its code is the daemon's composed tree, read-only. */
    const personDirectory = personDirectoryOf(state)
    if (state.origin === "native") await mkdir(personDirectory, { recursive: true })
    const config = state.activation?.config ?? state.evaluated?.config
    const failure = currentFailure(state)
    const isSettingsFailure = failure !== undefined && isSettingsRefusal(failure)
    const schema = config?.settings ?? state.refusedSettings
    const lines: string[] = []
    if (isSettingsFailure && state.activation !== undefined) {
      lines.push(`The station "${name}" at ${personDirectory} refused its settings.`)
    } else if (failure !== undefined) {
      lines.push(`Tend could not run the station "${name}" at ${personDirectory}.`)
    }
    if (failure !== undefined) lines.push(`The daemon said: ${failure}`)
    if (state.origin === "native") {
      lines.push(
        `The shipped code is at ${state.directory}, read-only; the person's files for it live at ${personDirectory}; settings are ${settingsFileOf(personDirectory)}.`,
      )
    }
    if (isSettingsFailure) {
      const declares = schema === undefined ? "" : ` It declares: ${JSON.stringify(schema, null, 2)}`
      lines.push(`Its settings file is ${settingsFileOf(personDirectory)}.${declares}`)
    } else if (failure !== undefined && state.discoveryFailed === undefined) {
      /* Only a build or evaluation read the entry. A discovery failure (an
         unreadable directory, both entry names at once) never did: its
         entryPath may be a guess, and the daemon's sentence names the path. */
      lines.push(`The file that refused is ${state.entryPath}, or a file it imports.`)
    }
    const readme = await readmeOf(state)
    if (readme !== undefined) lines.push(`Read ${readme} for what the station is.`)
    lines.push(
      `Edit the files under ${personDirectory}; Tend re-reads the directory on every change and the station starts when it evaluates. Say what you changed when you are done.`,
    )
    return {
      stationId:
        state.activation?.config.id ??
        state.evaluated?.config.id ??
        `dir:${name}`,
      directory: personDirectory,
      title: config?.title ?? name,
      brief: lines.join("\n"),
    }
  }
  const copyStationIntoUserRoot = async (source: string, name: string): Promise<void> => {
    const destination = join(stationsRoot, name)
    const temporary = join(stationsRoot, `.customize-${name}-${randomUUID()}`)
    try {
      await cp(source, temporary, { recursive: true, dereference: true })
      const overlay = await lstat(destination).then(() => true, error => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
        throw error
      })
      /* A person's overlay already standing there wins: their files are laid
         over the shipped copy, never the other way around. */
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
    const config =
      state.activation !== undefined
        ? state.activation.config
        : state.evaluated?.config
    const schema = config === undefined ? state.refusedSettings : config.settings
    if (schema === undefined) {
      throw new Error(`"${name}" has no evaluated definition to configure against.`)
    }
    settingsOf(schema, values, name)
    /* A shipped station configures in the person's own directory, never the
       bundle and never the daemon's composed tree. */
    const directory = personDirectoryOf(state)
    await mkdir(directory, { recursive: true })
    const destination = settingsFileOf(directory)
    const temporary = join(directory, `.settings-${randomUUID()}.json.tmp`)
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
    /* The change log entry is written once the activation stands, under the
       id now running; a recovery that answers the retained receipt records
       the same entry, so a log write lost after activation is repaired on
       the retry the pending error asks for. */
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
      if (oldActivation?.config.id !== expectedStationId &&
          oldRemote?.stationId !== expectedStationId &&
          !(recovery?.layout === "exchanged" && oldRemote?.stationId === generation.config.id && oldRemote.fingerprint === generation.fingerprints.whole) &&
          !(recovery !== undefined && retainedReceipt !== undefined && oldActivation?.config.id === generation.config.id &&
            oldActivation.versionFingerprint === generation.fingerprints.whole)) {
        if (recovery === undefined || oldActivation !== undefined) reject("expected-station", "the expected station is not active here")
      }
      if (recovery !== undefined && oldActivation === undefined && oldRemote === undefined && retainedReceipt === undefined) {
        const inspected = await readStationPin({ stateDirectory, directoryName })
        if (!("pin" in inspected)) return refuse("recovery has no prior activated pin or retained witness")
        const config = await loadStationBundle({ bundlePath: inspected.pin.stationPath })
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
      /* The staged tree must still be the recorded one, at its recorded place,
         holding exactly the captured bytes: checked before fingerprinting and
         again immediately before exchange. */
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
            title: generation.config.title, host: machine.host, terminalId: machine.terminal.id, fingerprint: actual.whole, ...await shippedHistoryOf(generation.config.id) }
          let activated: Awaited<ReturnType<NonNullable<RemoteStationDelegate["publicationReceipt"]>>> | undefined
          // The exchanged source and reservation remain held throughout this
          // bounded retry. The remote host retains activation by invocation ID.
          // Retry only a typed transport failure for the same identity on the
          // same declared host; retirement/move disagreements stay fenced.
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
        // No source rollback follows a rejected write: disk may already contain
        // the retained witness. The reservation stays with the recovery owner.
        throw error
      } finally { installingReservedSource = undefined }
    }).catch(error => {
      if (refusal && error === refusal.error) return { status: "rejected" as const, reason: refusal.reason }
      throw error
    })
  }

  return {
    createSourcePublicationOwner,
    reserveSourcePublication,
    releaseSourcePublication,
    installPreparedCreate,
    installPreparedReplacement,
    preflightReplacement,
    inspectSource,
    stations,
    customizeStation,
    configureStation,
    credentials: () => listCredentials(credentialBackend, hostedCredentials()),
    enterCredential: (input) => enterCredential(credentialBackend, hostedCredentials(), input),
    repairBrief,
    hostOwned,
    releaseOwned,
    reconcileReleasedSource,
    reconcileBeforeServing,
    startPolling,
    tick,
    reload: async (stationId, expectedFingerprint, retainedInvocationId) => {
      if (!admitting()) {
        throw new Error(`The station "${stationId}" is not running.`)
      }
      const state = [...directories.values()].find(
        (candidate) => candidate.activation?.config.id === stationId,
      )
      const active = state?.activation
      if (
        state !== undefined &&
        expectedFingerprint !== undefined &&
        active?.versionFingerprint === expectedFingerprint
      ) {
        return admitReload(stationId, state, async () => {
          if (contested(collectClaims(), stationId)) throw new Error(duplicateStationMessage(stationId))
          const running = state.activation
          if (running?.versionFingerprint !== expectedFingerprint) throw reloadRefusal(stationId)
          /* Nothing new to activate, so the running pair IS the reload's
             answer — and this build's receipt for it: no reload leaves
             another Tend's receipt standing under the version it just
             confirmed (ledger 292's (a) for this path; the boot pass
             re-pins the same pair on its own). */
          await persistActivatedPins([
            {
              state,
              ready: {
                versionFingerprint: running.versionFingerprint,
                activationFingerprint: running.activationFingerprint,
                config: running.config,
                stationSource: running.stationSource,
                settings: running.settings,
              },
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
        ready.versionFingerprint === active?.versionFingerprint ||
        (expectedFingerprint !== undefined &&
          ready.versionFingerprint !== expectedFingerprint)
      ) {
        throw reloadRefusal(stationId)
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
    },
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
        /* The delegation the released pin stood on. Discovery re-reads the
           definition from here; `state.remote` already follows the entry's
           own transport, so only the delegation is ours to drop. */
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
        // This invocation must not commit for an activation a reload retired.
        revoked: () => activationOf(stationId) !== activation,
      }).draw(view)
    },
    actionTools,
    declaredFacts,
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
    resolvesAs,
    handoffStrategies,
    sessionCapabilityGeneration,
    runSessionCapabilities,
    runGrantReview,
    catalogGeneration,
    catalogReadScope,
    runArrival,
    declaresSessionLifecycle,
    runSessionRemoval,
    runSessionRestore,
    mailRelations,
    stop: () => {
      if (stopPromise !== undefined) return stopPromise
      closeAdmission()
      const beginRetirement = () =>
        [...hostedStates()].flatMap((state) => {
          const activation = state.activation
          return activation === undefined
            ? []
            : [activation.retire()]
        })
      /* Retirement synchronously closes admission before returning its
         complete drain. No active handle admits managed work after stop(). */
      beginRetirement()
      stopPromise = (async () => {
        const failures: unknown[] = []
        const join = (work: Promise<unknown>): Promise<void> =>
          work.then(() => undefined, (error: unknown) => { failures.push(error) })
        /* The running pass is a link of the admission chain, but the tail
           swallows rejections: only the pass's own handle surfaces its error. */
        await join(current ?? Promise.resolve())
        await admissionTail
        /* An already-admitted publication may have installed a replacement
           while stop drained its queue. Retire that final set before waiting
           for the complete bounded drain. */
        beginRetirement()
        // Scopes retain replaced generations until their actual cleanup ends,
        // including failed drains whose error shutdown must still observe.
        await join(hostingScope.close())
        if (failures.length === 1) throw failures[0]
        if (failures.length > 1) throw new AggregateError(failures, "Station hosting shutdown failed.")
      })()
      return stopPromise
    },
  }
}
