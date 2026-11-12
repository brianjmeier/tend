import type { SessionRevealed } from "./session-reveal"
import { modelValueOf, type AgentModel } from "../../tend/src/agent-model"
import type { BoardsRecord } from "../../boards/src/board-geometry"
import type { BoardViewersRecord } from "../../boards/src/board-hands"
import { type AgentWait, type MemoryHold, type MovedFor, type TurnEnd, type ConversationAsk, type ConversationInterruption, type ConversationStatus, type FrameKind, type WireChecker, type WireRequestCounts, type WireSessionRef } from "./wire-vocabulary"
import type { ConnectionFailureReason } from "./connection-state"
import type { AskCounts } from "./session-ask"
import type { WireMachineOutOfReach } from "./machine-reach"
import type { WireGarden, WireHomeGarden } from "./garden-tree"
import type { GardenBoard } from "./garden-board"

export type FrameCondition = { kind: FrameKind; detail: string; reason?: ConnectionFailureReason }

export type ConversationSummary = {
  status: ConversationStatus
  revision: number
  epoch: number
  pendingRequests: number
  model?: string
  thinkingLevel?: string
  contextPercent?: number
  /** How many of the program's own background tasks are open; absent when none are. */
  backgroundTasks?: number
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
  board: GardenBoard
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
  checker?: WireChecker
  childRoles: string[]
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
  homeGarden: WireHomeGarden
  gardens: WireGarden[]
  stations: WireStation[]
  machinePins?: WireMachinePin[]
  machineUpdates?: WireMachineUpdate[]
  machinesOutOfReach?: WireMachineOutOfReach[]
  composer?: ComposerRecord
}

export const cloneStationDefaults = (
  defaults: WireStationDefaults,
): WireStationDefaults => ({
  ...(defaults.model === undefined ? {} : { model: { ...defaults.model } }),
})

const OMITTED = Symbol("omitted")

const jsonValueOf = (value: unknown, key: string | number): unknown => {
  let resolved = value
  if (
    typeof resolved === "object" &&
    resolved !== null &&
    typeof (resolved as { toJSON?: unknown }).toJSON === "function"
  ) {
    resolved = (resolved as { toJSON: (key: string) => unknown }).toJSON(String(key))
  }
  if (resolved instanceof Number) return jsonNumberOf(Number(resolved))
  if (resolved instanceof String) return String(resolved)
  if (resolved instanceof Boolean) return resolved.valueOf()
  if (typeof resolved === "number") return jsonNumberOf(resolved)
  if (resolved === undefined || typeof resolved === "function" || typeof resolved === "symbol") {
    return OMITTED
  }
  return resolved
}

const jsonNumberOf = (value: number): number | null =>
  Number.isFinite(value) ? value : null

const isListedKey = (record: object, key: string): boolean =>
  Object.prototype.propertyIsEnumerable.call(record, key)

const sameJsonValue = (left: unknown, right: unknown): boolean => {
  if (left === right) return true
  if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) {
    return false
  }
  const leftIsArray = Array.isArray(left)
  if (leftIsArray !== Array.isArray(right)) return false
  if (leftIsArray) return sameJsonArray(left, right as unknown[])
  return sameJsonObject(left, right, null)
}

const sameJsonArray = (left: readonly unknown[], right: readonly unknown[]): boolean => {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    const leftEntry = jsonValueOf(left[index], index)
    const rightEntry = jsonValueOf(right[index], index)
    if (!sameJsonValue(leftEntry === OMITTED ? null : leftEntry, rightEntry === OMITTED ? null : rightEntry)) {
      return false
    }
  }
  return true
}

const sameJsonObject = (left: object, right: object, skippedKey: string | null): boolean => {
  const leftRecord = left as Record<string, unknown>
  const rightRecord = right as Record<string, unknown>
  let leftCount = 0
  for (const key in leftRecord) {
    if (key === skippedKey || !isListedKey(leftRecord, key)) continue
    const leftEntry = jsonValueOf(leftRecord[key], key)
    if (leftEntry === OMITTED) continue
    leftCount += 1
    if (!isListedKey(rightRecord, key)) return false
    const rightEntry = jsonValueOf(rightRecord[key], key)
    if (rightEntry === OMITTED || !sameJsonValue(leftEntry, rightEntry)) return false
  }
  let rightCount = 0
  for (const key in rightRecord) {
    if (key === skippedKey || !isListedKey(rightRecord, key)) continue
    if (jsonValueOf(rightRecord[key], key) === OMITTED) continue
    rightCount += 1
  }
  return leftCount === rightCount
}

export const sameJson = (left: unknown, right: unknown): boolean => sameJsonValue(left, right)

export const sameVisibleStation = (
  left: WireStation,
  right: WireStation,
): boolean => left === right || sameJsonObject(left, right, "updatedRevision")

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
