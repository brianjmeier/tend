import { decodeSessionRevealed } from "../../../protocol/src/session-reveal"
import type { Timers } from "../../../protocol/src/timers"
import { CONNECTION_FAILURE_REASONS } from "../../../protocol/src/connection-state"

import { createStreamObjectConsumer, STREAM_BOARD_MAX_BYTES, STREAM_RECORD_MAX_BYTES } from "../../../protocol/src/stream-objects"
import { BOARDS_MAX_PER_STATION, BOARDS_MAX_PER_SESSION, decodeBoards } from "../../../boards/src/board-geometry"
import { decodeBoardViewers } from "../../../boards/src/board-hands"
import {
  STATION_AGENT_FACE_KEYS,
  CONVERSATION_PROGRAM_FACE_KEYS,
  CONVERSATION_SUMMARY_OPTIONAL_KEYS,
  CONVERSATION_SUMMARY_REQUIRED_KEYS,
  decodeArtifactGeneration,
  GLANCE_LINE_MAX,
  isBuildIdentity,
  isConversationStatus,
  isSummaryStatusConsistent,
  isFrameKind,
  isRecord,
  TEND_BUILD_ID,
} from "../../../protocol/src/wire-vocabulary"
import { decodeAskCounts } from "../../../protocol/src/session-ask"
import { decoderWith, decodeAgentModel, decodeAgentWait, decodeMemoryHold, decodeMovedFor, decodeTurnEnd, decodeDeclaredAgent, decodeLaunchPreview, decodeConversationAsk, decodeProgramFace, decodeRequestCounts, decodeChecker, decodeSessionRefs, expectTrue as expectTrueWith } from "../../../protocol/src/decode"
import { decodeGardens, decodeHomeGarden, decodeRoles } from "../../../protocol/src/garden-tree"
import { decodeGardenBoard } from "../../../protocol/src/garden-board"
import type {
  TendBoardStation,
  TendBoardConversation,
  TendBoardMachinePin,
  TendBoardSession,
  TendBoardSnapshot,
  TendStationAction,
} from "../../../protocol/src/client"
import type { BuildRule } from "../../../protocol/src/build-version"
import { MACHINE_UPDATE_PHASES, type WireMachineUpdate } from "../../../protocol/src/board-snapshot"
import { decodeMachinesOutOfReach } from "../../../protocol/src/machine-reach"

const PROTOCOL_VERSION = 1

export interface BoardStreamHandlers {
  readonly buildRule: BuildRule
  readonly onSnapshot: (snapshot: TendBoardSnapshot) => void
  readonly onProtocolFailure: (detail: string, kind?: "invalid-data" | "truncated") => void
  readonly onBuildSkew: (buildId: string) => void
  readonly onClosed: () => void
}

export interface BoardStreamConsumer {
  readonly receive: (event: unknown) => void
  readonly closed: () => void
}

class Refusal extends Error {}

const refuse: (detail: string) => never = (detail) => {
  throw new Refusal(detail)
}

const expectKeys = (
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  where: string,
): void => {
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) {
      refuse(`${where} carries an unknown key "${key}"`)
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) refuse(`${where} is missing "${key}"`)
  }
}

const expectExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
  where: string,
): void => expectKeys(value, keys, [], where)

const expectString = (value: unknown, where: string): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`)
  return value
}

const expectBoolean = (value: unknown, where: string): boolean => {
  if (typeof value !== "boolean") refuse(`${where} must be a boolean`)
  return value
}

const expectRevision = (value: unknown, where: string): number => {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    refuse(`${where} must be a non-negative integer`)
  }
  return value
}

const decodeConversation = (
  value: unknown,
  where: string,
): TendBoardConversation => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    ["program", "asks", ...CONVERSATION_SUMMARY_REQUIRED_KEYS],
    [...CONVERSATION_SUMMARY_OPTIONAL_KEYS, ...CONVERSATION_PROGRAM_FACE_KEYS, "boards", "boardViewers", "interruptedTurn", "released", "pinned"],
    where,
  )
  const status = expectString(record.status, `${where}.status`)
  if (!isConversationStatus(status)) {
    refuse(`${where}.status "${status}" is not a conversation status`)
  }
  const summary: {
    -readonly [Key in keyof TendBoardConversation]: TendBoardConversation[Key]
  } = {
    program: expectString(record.program, `${where}.program`),
    ...decodeProgramFace(record, where, refuse),
    status,
    revision: expectRevision(record.revision, `${where}.revision`),
    epoch: expectRevision(record.epoch, `${where}.epoch`),
    pendingRequests: expectRevision(
      record.pendingRequests,
      `${where}.pendingRequests`,
    ),
    asks: decodeAskCounts(record.asks, `${where}.asks`, refuse),
  }
  if (Object.hasOwn(record, "model")) {
    summary.model = expectString(record.model, `${where}.model`)
  }
  if (Object.hasOwn(record, "released")) {
    if (record.released !== true) refuse(`${where}.released must be true`)
    summary.released = true
  }
  if (Object.hasOwn(record, "pinned")) {
    if (!isRecord(record.pinned)) refuse(`${where}.pinned must be an object`)
    expectKeys(record.pinned, ["ladder"], [], `${where}.pinned`)
    const ladder = expectString(record.pinned.ladder, `${where}.pinned.ladder`)
    if (ladder === "") refuse(`${where}.pinned.ladder must not be empty`)
    summary.pinned = { ladder }
  }
  if (Object.hasOwn(record, "interruptedTurn")) {
    if (!isRecord(record.interruptedTurn)) refuse(`${where}.interruptedTurn must be an object`)
    const interruption = record.interruptedTurn
    expectKeys(interruption, ["kind", "epoch", "observedAt"], [], `${where}.interruptedTurn`)
    if (interruption.kind !== "shutdown" && interruption.kind !== "lost-host") refuse(`${where}.interruptedTurn.kind is invalid`)
    summary.interruptedTurn = {
      kind: interruption.kind,
      epoch: expectRevision(interruption.epoch, `${where}.interruptedTurn.epoch`),
      observedAt: expectStamp(interruption.observedAt, `${where}.interruptedTurn.observedAt`),
    }
  }
  if (Object.hasOwn(record, "thinkingLevel")) {
    summary.thinkingLevel = expectString(
      record.thinkingLevel,
      `${where}.thinkingLevel`,
    )
  }
  if (Object.hasOwn(record, "contextPercent")) {
    const percent = expectRevision(
      record.contextPercent,
      `${where}.contextPercent`,
    )
    if (percent > 100) refuse(`${where}.contextPercent must be at most 100`)
    summary.contextPercent = percent
  }
  if (Object.hasOwn(record, "backgroundTasks")) {
    summary.backgroundTasks = expectRevision(record.backgroundTasks, `${where}.backgroundTasks`)
  }
  if (Object.hasOwn(record, "statusLine")) {
    const statusLine = expectString(record.statusLine, `${where}.statusLine`)
    if (statusLine.length > GLANCE_LINE_MAX) {
      refuse(`${where}.statusLine must be at most ${GLANCE_LINE_MAX} characters`)
    }
    summary.statusLine = statusLine
  }
  if (Object.hasOwn(record, "question")) {
    const question = expectString(record.question, `${where}.question`)
    if (question.length > GLANCE_LINE_MAX) {
      refuse(`${where}.question must be at most ${GLANCE_LINE_MAX} characters`)
    }
    summary.question = question
  }
  if (Object.hasOwn(record, "ask")) {
    summary.ask = decodeConversationAsk(record.ask, `${where}.ask`, refuse)
  }
  if (Object.hasOwn(record, "waitingForAgent")) {
    summary.waitingForAgent = decodeAgentWait(record.waitingForAgent, `${where}.waitingForAgent`, refuse)
  }
  if (Object.hasOwn(record, "waitingForMemory")) {
    summary.waitingForMemory = decodeMemoryHold(record.waitingForMemory, `${where}.waitingForMemory`, refuse)
  }
  if (Object.hasOwn(record, "movedFor")) {
    summary.movedFor = decodeMovedFor(record.movedFor, `${where}.movedFor`, refuse)
  }
  if (Object.hasOwn(record, "turnEnd")) {
    summary.turnEnd = decodeTurnEnd(record.turnEnd, `${where}.turnEnd`, refuse)
  }
  if (!isSummaryStatusConsistent(summary.status, summary.pendingRequests)) {
    refuse(
      `${where} says "${summary.status}" with ${summary.pendingRequests} pending requests`,
    )
  }
  if (Object.hasOwn(record, "boards")) {
    summary.boards = decodeBoards(record.boards, `${where}.boards`, refuse, BOARDS_MAX_PER_SESSION)
  }
  if (Object.hasOwn(record, "boardViewers")) {
    summary.boardViewers = decodeBoardViewers(
      record.boardViewers,
      `${where}.boardViewers`,
      refuse,
    )
  }
  return summary
}

const decodeSession = (value: unknown, where: string): TendBoardSession => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    ["id", "callsign", "identityRevision", "displayName", "alive", "machine", "terminal", "mail", "card", "board"],
    ["conversation", "createdAt", "lastActiveAt", "lastPromptAt", "inputRevision", "parentId", "desk", "reveal", "subtitle", "refs", "unlisted"],
    where,
  )
  if (!isRecord(record.card)) refuse(`${where}.card must be an object`)
  const card = record.card
  expectExactKeys(card, ["station", "agent"], `${where}.card`)
  if (!isRecord(record.mail)) refuse(`${where}.mail must be an object`)
  const mail = record.mail
  expectExactKeys(mail, ["revision", "count"], `${where}.mail`)
  return {
    id: expectString(record.id, `${where}.id`),
    callsign: expectString(record.callsign, `${where}.callsign`),
    ...(Object.hasOwn(record, "inputRevision") ? { inputRevision: expectRevision(record.inputRevision, `${where}.inputRevision`) } : {}),
    identityRevision: expectRevision(record.identityRevision, `${where}.identityRevision`),
    displayName: expectString(record.displayName, `${where}.displayName`),
    ...(Object.hasOwn(record, "subtitle") ? { subtitle: expectString(record.subtitle, `${where}.subtitle`) } : {}),
    ...(Object.hasOwn(record, "refs") ? { refs: decodeSessionRefs(record.refs, `${where}.refs`, refuse) } : {}),
    alive: expectBoolean(record.alive, `${where}.alive`),
    machine: expectString(record.machine, `${where}.machine`),
    terminal: expectString(record.terminal, `${where}.terminal`),
    mail: {
      revision: expectRevision(mail.revision, `${where}.mail.revision`),
      count: expectRevision(mail.count, `${where}.mail.count`),
    },
    card: { station: card.station, agent: card.agent },
    ...(Object.hasOwn(record, "conversation")
      ? {
          conversation: decodeConversation(
            record.conversation,
            `${where}.conversation`,
          ),
        }
      : {}),
    ...(Object.hasOwn(record, "createdAt") ? { createdAt: expectStamp(record.createdAt, `${where}.createdAt`) } : {}),
    ...(Object.hasOwn(record, "lastActiveAt") ? { lastActiveAt: expectStamp(record.lastActiveAt, `${where}.lastActiveAt`) } : {}),
    ...(Object.hasOwn(record, "lastPromptAt") ? { lastPromptAt: expectStamp(record.lastPromptAt, `${where}.lastPromptAt`) } : {}),
    ...(Object.hasOwn(record, "parentId") ? { parentId: expectString(record.parentId, `${where}.parentId`) } : {}),
    ...(Object.hasOwn(record, "desk") ? { desk: expectString(record.desk, `${where}.desk`) } : {}),
    ...(Object.hasOwn(record, "reveal") ? { reveal: decodeSessionRevealed(record.reveal, `${where}.reveal`, refuse) } : {}),
    ...(Object.hasOwn(record, "unlisted") ? { unlisted: expectTrueWith(record.unlisted, `${where}.unlisted`, refuse) } : {}),
    board: decodeGardenBoard(record.board, `${where}.board`, refuse),
  }
}

const expectStamp = (value: unknown, where: string): string => {
  const stamp = expectString(value, where)
  if (Number.isNaN(Date.parse(stamp))) refuse(`${where} must be a date`)
  return stamp
}

const decodeStationActions = (value: unknown, where: string): readonly TendStationAction[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((entry: unknown, index: number): TendStationAction => {
    const at = `${where}[${index}]`
    if (!isRecord(entry)) refuse(`${at} must be an object`)
    expectKeys(entry, ["name", "title", "takesInput"], ["primary", "offers"], at)
    if (Object.hasOwn(entry, "primary") && entry.primary !== true) refuse(`${at}.primary must be true when present`)
    if (Object.hasOwn(entry, "offers") && entry.offers !== "station-failure") refuse(`${at}.offers must be "station-failure" when present`)
    return {
      name: expectString(entry.name, `${at}.name`),
      title: expectString(entry.title, `${at}.title`),
      takesInput: expectBoolean(entry.takesInput, `${at}.takesInput`),
      ...(entry.primary === true ? { primary: true as const } : {}),
      ...(entry.offers === "station-failure" ? { offers: "station-failure" as const } : {}),
    }
  })
}

const decodeStation = (value: unknown, where: string): TendBoardStation => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectKeys(
    record,
    [
      "id",
      "title",
      "updatedRevision",
      "draw",
      "view",
      "sessions",
      "frame",
      "childRoles",
    ],
    ["defaults", "boards", "icon", "actions", "actionsFingerprint", "agent", ...STATION_AGENT_FACE_KEYS, "launchPreview", "ownerSessionId", "requests", "checker"],
    where,
  )
  let defaults: TendBoardStation["defaults"]
  if (Object.hasOwn(record, "defaults")) {
    if (!isRecord(record.defaults)) refuse(`${where}.defaults must be an object`)
    expectKeys(record.defaults, [], ["model"], `${where}.defaults`)
    defaults = {}
    if (Object.hasOwn(record.defaults, "model")) {
      defaults = { model: decodeAgentModel(record.defaults.model, `${where}.defaults.model`, refuse) }
    }
  }
  let view: TendBoardStation["view"] = null
  if (record.view !== null) {
    if (!isRecord(record.view)) refuse(`${where}.view must be null or an object`)
    const viewRecord = record.view
    expectExactKeys(viewRecord, ["href", "fingerprint"], `${where}.view`)
    view = {
      href: expectString(viewRecord.href, `${where}.view.href`),
      fingerprint: expectString(
        viewRecord.fingerprint,
        `${where}.view.fingerprint`,
      ),
    }
  }
  let frame: TendBoardStation["frame"] = null
  if (record.frame !== null) {
    if (!isRecord(record.frame)) {
      refuse(`${where}.frame must be null or an object`)
    }
    const frameRecord = record.frame
    expectKeys(frameRecord, ["kind", "detail"], ["reason"], `${where}.frame`)
    const kind = expectString(frameRecord.kind, `${where}.frame.kind`)
    if (!isFrameKind(kind)) {
      refuse(`${where}.frame.kind "${kind}" is not a frame kind`)
    }
    frame = {
      kind,
      detail: expectString(frameRecord.detail, `${where}.frame.detail`),
      ...(frameRecord.reason === undefined ? {} : { reason: decoderWith(refuse).expectOneOf(frameRecord.reason, CONNECTION_FAILURE_REASONS, `${where}.frame.reason`) }),
    }
  }
  if (!Array.isArray(record.sessions)) {
    refuse(`${where}.sessions must be an array`)
  }
  return {
    ...(defaults === undefined ? {} : { defaults }),
    ...(Object.hasOwn(record, "boards")
      ? { boards: decodeBoards(record.boards, `${where}.boards`, refuse, BOARDS_MAX_PER_STATION) }
      : {}),
    id: expectString(record.id, `${where}.id`),
    title: expectString(record.title, `${where}.title`),
    updatedRevision: expectRevision(
      record.updatedRevision,
      `${where}.updatedRevision`,
    ),
    draw: record.draw,
    view,
    childRoles: decodeRoles(record.childRoles, `${where}.childRoles`, refuse),
    sessions: record.sessions.map((session: unknown, index: number) =>
      decodeSession(session, `${where}.sessions[${index}]`),
    ),
    frame,
    ...(Object.hasOwn(record, "icon") ? { icon: expectString(record.icon, `${where}.icon`) } : {}),
    ...(Object.hasOwn(record, "ownerSessionId") ? { ownerSessionId: expectString(record.ownerSessionId, `${where}.ownerSessionId`) } : {}),
    ...(Object.hasOwn(record, "requests") ? { requests: decodeRequestCounts(record.requests, `${where}.requests`, refuse) } : {}),
    ...(Object.hasOwn(record, "checker") ? { checker: decodeChecker(record.checker, `${where}.checker`, refuse) } : {}),
    ...(Object.hasOwn(record, "actions") ? { actions: decodeStationActions(record.actions, `${where}.actions`) } : {}),
    ...(Object.hasOwn(record, "actionsFingerprint") ? { actionsFingerprint: expectString(record.actionsFingerprint, `${where}.actionsFingerprint`) } : {}),
    ...decodeDeclaredAgent(record, where, refuse),
    ...(Object.hasOwn(record, "launchPreview") ? { launchPreview: decodeLaunchPreview(record.launchPreview, `${where}.launchPreview`, refuse) } : {}),
  }
}

const decodeMachinePin = (
  value: unknown,
  where: string,
): TendBoardMachinePin => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const record = value
  expectExactKeys(record, ["stationId", "machineId", "isThisMachine", "pinned", "declared"], where)
  if (typeof record.isThisMachine !== "boolean") refuse(`${where}.isThisMachine must be a boolean`)
  return {
    stationId: expectString(record.stationId, `${where}.stationId`),
    machineId: expectString(record.machineId, `${where}.machineId`),
    isThisMachine: record.isThisMachine,
    pinned: expectString(record.pinned, `${where}.pinned`),
    declared:
      record.declared === null
        ? null
        : expectString(record.declared, `${where}.declared`),
  }
}

const decodeMachineUpdate = (value: unknown, where: string): WireMachineUpdate => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["machineId", "label", "from", "to", "phase"], where)
  return {
    machineId: expectString(value.machineId, `${where}.machineId`),
    label: expectString(value.label, `${where}.label`),
    from: expectString(value.from, `${where}.from`),
    to: expectString(value.to, `${where}.to`),
    phase: decoderWith(refuse).expectOneOf(value.phase, MACHINE_UPDATE_PHASES, `${where}.phase`),
  }
}

const decodeBoardSnapshot = (value: unknown): TendBoardSnapshot => {
  if (!isRecord(value)) refuse("the snapshot must be an object")
  const { inbox: _retiredInbox, ...record } = value
  expectKeys(record, ["revision", "homeGarden", "gardens", "stations"], ["machinePins", "machineUpdates", "machinesOutOfReach", "composer"], "the snapshot")
  if (
    typeof record.revision !== "number" ||
    !Number.isSafeInteger(record.revision) ||
    record.revision < 0
  ) {
    refuse("the snapshot revision must be a non-negative integer")
  }
  if (!Array.isArray(record.stations)) {
    refuse("the snapshot stations must be an array")
  }
  if (
    record.machinePins !== undefined &&
    !Array.isArray(record.machinePins)
  ) {
    refuse("the snapshot machinePins must be an array")
  }
  if (record.machineUpdates !== undefined && !Array.isArray(record.machineUpdates)) {
    refuse("the snapshot machineUpdates must be an array")
  }
  return {
    revision: record.revision,
    homeGarden: decodeHomeGarden(record.homeGarden, "homeGarden", refuse),
    gardens: decodeGardens(record.gardens, "gardens", refuse),
    stations: record.stations.map((station: unknown, index: number) =>
      decodeStation(station, `stations[${index}]`),
    ),
    machinePins: (record.machinePins ?? []).map(
      (pin: unknown, index: number) =>
        decodeMachinePin(pin, `machinePins[${index}]`),
    ),
    ...(record.machineUpdates === undefined ? {} : { machineUpdates: record.machineUpdates.map(
      (update: unknown, index: number) => decodeMachineUpdate(update, `machineUpdates[${index}]`),
    ) }),
    ...(record.machinesOutOfReach === undefined ? {} : { machinesOutOfReach: decodeMachinesOutOfReach(record.machinesOutOfReach, "machinesOutOfReach", refuse) }),
    ...(record.composer === undefined ? {} : { composer: decodeComposer(record.composer, "composer") }),
  }
}

const decodeComposer = (value: unknown, where: string): NonNullable<TendBoardSnapshot["composer"]> => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectExactKeys(value, ["recents"], where)
  if (!Array.isArray(value.recents)) refuse(`${where}.recents must be an array`)
  return {
    recents: value.recents.map((entry: unknown, index: number) => decodeAgentModel(entry, `${where}.recents[${index}]`, refuse)),
  }
}

export const createBoardStreamConsumer = (
  handlers: BoardStreamHandlers,
): BoardStreamConsumer => {
  let streamId: string | null = null
  let expectedSequence = 0
  let daemonInstanceId: string | null = null
  let opened = false
  let latestRevision = -1

  const receiveLine = (event: unknown): void => {
    if (!isRecord(event)) refuse("a stream line must be an object")
    const record = event
    if (record.protocolVersion !== PROTOCOL_VERSION) {
      refuse(
        `the stream speaks protocol ${String(record.protocolVersion)}, this renderer speaks ${PROTOCOL_VERSION}`,
      )
    }
    const lineStreamId = expectString(record.streamId, "streamId")
    const lineDaemon = expectString(record.daemonInstanceId, "daemonInstanceId")
    if (streamId === null) {
      streamId = lineStreamId
      daemonInstanceId = lineDaemon
    } else if (streamId !== lineStreamId || daemonInstanceId !== lineDaemon) {
      refuse("the stream changed identity mid-connection")
    }
    if (record.sequence !== expectedSequence) {
      refuse(
        `the stream skipped from ${expectedSequence} to ${String(record.sequence)}`,
      )
    }
    expectedSequence += 1

    const type = expectString(record.type, "type")
    if (type === "keepalive") {
      expectExactKeys(
        record,
        ["protocolVersion", "daemonInstanceId", "streamId", "sequence", "type"],
        "keepalive",
      )
      return
    }
    if (type === "hello") {
      expectKeys(
        record,
        ["protocolVersion", "daemonInstanceId", "streamId", "sequence", "type", "buildId"],
        ["artifactGeneration"],
        "hello",
      )
      const buildId = record.buildId
      if (!isBuildIdentity(buildId)) refuse("hello carries a malformed buildId")
      if (
        Object.hasOwn(record, "artifactGeneration") &&
        decodeArtifactGeneration(record.artifactGeneration) === undefined
      ) {
        refuse("hello carries a malformed artifactGeneration")
      }
      if (!handlers.buildRule(TEND_BUILD_ID, buildId)) {
        handlers.onBuildSkew(buildId)
      }
      return
    }
    if (type === "status") {
      expectExactKeys(
        record,
        ["protocolVersion", "daemonInstanceId", "streamId", "sequence", "type", "status"],
        "status",
      )
      if (record.status !== "ready") {
        refuse(`status "${String(record.status)}" is not in the v1 vocabulary`)
      }
      opened = true
      return
    }
    if (type === "snapshot") {
      expectExactKeys(
        record,
        ["protocolVersion", "daemonInstanceId", "streamId", "sequence", "type", "snapshot"],
        "snapshot",
      )
      if (!opened) refuse("a snapshot arrived before the stream opened")
      const snapshot = decodeBoardSnapshot(record.snapshot)
      if (snapshot.revision <= latestRevision) return
      latestRevision = snapshot.revision
      handlers.onSnapshot(snapshot)
      return
    }
    refuse(`the stream line type "${type}" is not in the v1 vocabulary`)
  }

  return {
    receive: (event) => {
      try {
        receiveLine(event)
      } catch (error) {
        if (error instanceof Refusal) {
          handlers.onProtocolFailure(error.message)
          return
        }
        throw error
      }
    },
    closed: () => {
      handlers.onClosed()
    },
  }
}



export interface BoardStreamByteConsumer {
  readonly receive: (bytes: Uint8Array) => void | Promise<void>
  readonly closed: () => void | Promise<void>
  readonly refuse: (detail: string) => void
  readonly cancel: () => void
}

export const createBoardStreamByteConsumer = (
  handlers: BoardStreamHandlers & { readonly timers: Timers },
  transport = "the board stream",
): BoardStreamByteConsumer => {
  let terminal = false
  const fail = (detail: string) => {
    if (terminal) return
    terminal = true
    consumer.cancel()
    handlers.onProtocolFailure(`${transport} ${detail}`)
  }
  const wireConsumer = createBoardStreamConsumer({
    ...handlers,
    onProtocolFailure: fail,
    onBuildSkew: (buildId) => {
      if (terminal) return
      terminal = true
      consumer.cancel()
      handlers.onBuildSkew(buildId)
    },
  })
  const consumer = createStreamObjectConsumer({
    timers: handlers.timers,
    allowTruncatedClose: true,
    maxObjectBytes: STREAM_BOARD_MAX_BYTES,
    onObject: (event) => { if (!terminal) wireConsumer.receive(event) },
    onFailure: (error) => fail(`${error.code}: ${error.message}`),
    onClosed: () => { if (!terminal) { terminal = true; wireConsumer.closed() } },
  })
  return {
    receive: (bytes) => { if (!terminal) return consumer.receive(bytes) },
    closed: () => { if (!terminal) return consumer.closed() },
    refuse: fail,
    cancel: () => { terminal = true; consumer.cancel() },
  }
}
