import type { SessionRevealed } from "./session-reveal"
import { modelValueOf, type AgentModel } from "../../tend/src/agent-model"
import type { BoardsRecord } from "../../boards/src/board-geometry"
import type { BoardViewersRecord } from "../../boards/src/board-hands"
import { isRecord, type AgentWait, type MemoryHold, type MovedFor, type TurnEnd, type ConversationAsk, type ConversationInterruption, type ConversationStatus, type FrameKind, type WireRequestCounts, type WireSessionRef } from "./wire-vocabulary"
import type { ConnectionFailureReason } from "./connection-state"
import type { AskCounts } from "./session-ask"

export type FrameCondition = { kind: FrameKind; detail: string; reason?: ConnectionFailureReason }

export type ConversationSummary = {
  status: ConversationStatus
  revision: number
  epoch: number
  pendingRequests: number
  model?: string
  thinkingLevel?: string
  contextPercent?: number
  statusLine?: string
  question?: string
  ask?: ConversationAsk
  waitingForAgent?: AgentWait
  waitingForMemory?: MemoryHold
  movedFor?: MovedFor
  turnEnd?: TurnEnd
}

export type WireStationDefaults = {
  model?: AgentModel
}

export type StationActionFacts = {
  name: string
  title: string
  primary?: true
  offers?: "station-failure"
  takesInput: boolean
}

export type ComposerRecord = {
  recents: AgentModel[]
}

export type WireConversationSummary = ConversationSummary & {
  program: string
  asks: AskCounts
  interruptedTurn?: ConversationInterruption
  released?: true
  pinned?: { ladder: string }
  programLabel?: string
  programIcon?: string
  boards?: BoardsRecord
  boardViewers?: BoardViewersRecord
}

export type WireSession = {
  id: string
  callsign: string
  inputRevision?: number
  identityRevision: number
  displayName: string
  subtitle?: string
  refs?: WireSessionRef[]
  alive: boolean
  machine: string
  terminal: string
  mail: { revision: number; count: number }
  card: { station: unknown; agent: unknown }
  conversation?: WireConversationSummary
  createdAt?: string
  lastActiveAt?: string
  lastPromptAt?: string
  parentId?: string
  desk?: string
  reveal?: SessionRevealed
  unlisted?: true
}

export type WireStation = {
  id: string
  title: string
  updatedRevision: number
  defaults?: WireStationDefaults
  icon?: string
  actions?: StationActionFacts[]
  actionsFingerprint?: string
  agent?: string
  agentLabel?: string
  agentIcon?: string
  launchPreview?: import("./agents-wire").AgentLaunchPreview
  draw: unknown
  view: { href: string; fingerprint: string } | null
  sessions: WireSession[]
  frame: FrameCondition | null
  boards?: BoardsRecord
  ownerSessionId?: string
  requests?: WireRequestCounts
}

export type WireMachinePin = {
  stationId: string
  machineId: string
  isThisMachine: boolean
  pinned: string
  declared: string | null
}

export type WireMachineUpdate = {
  readonly machineId: string
  readonly label: string
  readonly from: string
  readonly to: string
  readonly phase: MachineUpdatePhase
}

export const MACHINE_UPDATE_PHASES = ["updating", "settling"] as const
export type MachineUpdatePhase = (typeof MACHINE_UPDATE_PHASES)[number]

export type WireSnapshot = {
  revision: number
  stations: WireStation[]
  machinePins?: WireMachinePin[]
  machineUpdates?: WireMachineUpdate[]
  composer?: ComposerRecord
}

export const cloneStationDefaults = (
  defaults: WireStationDefaults,
): WireStationDefaults => ({
  ...(defaults.model === undefined ? {} : { model: { ...defaults.model } }),
})

const canonicalJsonValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalJsonValue)
  if (!isRecord(value)) return value
  const sorted: Record<string, unknown> = Object.create(null)
  for (const key of Object.keys(value).sort()) {
    sorted[key] = canonicalJsonValue(value[key])
  }
  return sorted
}

const serializedVisibleStation = (station: WireStation): string => {
  const { updatedRevision: _, ...visible } = station
  const json = JSON.stringify(visible)
  return JSON.stringify(canonicalJsonValue(JSON.parse(json)))
}

export const sameVisibleStation = (
  left: WireStation,
  right: WireStation,
): boolean =>
  serializedVisibleStation(left) === serializedVisibleStation(right)

export const cloneComposer = (composer: ComposerRecord): ComposerRecord => ({
  recents: composer.recents.map((model) => ({ ...model })),
})

export const sameComposer = (
  left: ComposerRecord | undefined,
  right: ComposerRecord | undefined,
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.recents.length === right.recents.length &&
    left.recents.every((entry, index) => modelValueOf(entry) === modelValueOf(right.recents[index]!)))

export const duplicateStationMessage = (stationId: string): string =>
  `The station "${stationId}" has duplicate declarations.`

export const duplicateSessionMessage = (sessionId: string): string =>
  `More than one machine claims the session "${sessionId}".`
