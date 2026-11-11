
import { CONVERSATION_SENT_MAX, GLANCE_LINE_MAX, type ConversationAsk, type ConversationQuestion, type ConversationStatus, type TurnEnd, type TurnStopper } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  CONVERSATION_WIDGET_KEY_MAX_BYTES,
  CONVERSATION_WIDGET_LINE_MAX_BYTES,
  CONVERSATION_WIDGET_MAX_COUNT,
  CONVERSATION_WIDGETS_MAX_BYTES,
  readHeld,
  readMail,
  recordedTurnKey,
  spokenBy,
  spokenTurnKey,
  type ConversationWidget,
  type KeptTurn,
  type Said,
  type SentTurn,
  type StationTitles,
  type TurnSpeaker,
} from "../../../../packages/protocol/src/conversation-pages"
import type { ConversationHandoffRecord, ConversationSummary, StateDocument } from "../state/state-document"
import { settingOf, textOfItem } from "../../../../packages/protocol/src/conversation-wire"
export { textOfItem }
import {
  RESERVED_CHIPS,
  type ConversationAskRequest,
  type ConversationEvent,
  type ConversationItem,
  type MessageDelivery,
  type ProgramDescription,
  type ProgramEffort,
  type ProgramSetting,
  type UsageLimit,
} from "../../../../packages/tend/src/index"

export type ConversationRow = {
  readonly item: ConversationItem
  readonly cursor?: string
  readonly turn?: SentTurn
  readonly said?: Said
}

export type HeardEvent = Exclude<ConversationEvent, { kind: "item" }> | ({ readonly kind: "item" } & ConversationRow)

/** What Tend kept of the turns it sent, by key. */
export type KeptTurns = ReadonlyMap<string, KeptTurn>

/** How Tend reads who said the rows of one conversation: the turns it kept,
 *  the carried history its program's rows follow, and each station's title. */
export type SaidReading = {
  readonly turns: KeptTurns
  readonly history: string
  readonly titles: StationTitles
}

/** The reading of one conversation whose program's rows follow `handoff`'s
 *  carried history. */
export const saidReadingIn = (turns: KeptTurns, handoff: ConversationHandoffRecord | undefined, titles: StationTitles): SaidReading =>
  ({ turns, history: handoff?.nonce ?? "", titles })

/** Each station's title, and its actions', as the state names them now; a
 *  station or action it no longer names, or an untitled action, reads as
 *  its id. */
export const stationTitlesOf = (current: () => StateDocument): StationTitles => {
  const stationOf = (stationId: string) => current().stations.find((station) => station.id === stationId)
  return {
    station: (stationId) => stationOf(stationId)?.title ?? stationId,
    action: (stationId, action) => stationOf(stationId)?.actions?.find((entry) => entry.name === action)?.title ?? action,
  }
}

/** Who spoke the `occurrence`-th turn of these words, as kept by the turn;
 *  a record by the words alone was written before turns were kept. */
export const speakerAt = (reading: SaidReading, text: string, occurrence: number): TurnSpeaker | undefined => {
  const kept = reading.turns.get(spokenTurnKey(reading.history, text, occurrence)) ?? reading.turns.get(recordedTurnKey(text))
  return kept !== undefined && "by" in kept ? kept.by : undefined
}

/** Who said a text Tend put into the conversation as the `occurrence`-th
 *  turn of its words: mail it framed, or a prompt a station or Tend spoke;
 *  undefined for the person's own words. */
export const saidOf = (reading: SaidReading, text: string, occurrence: number): Said | undefined => {
  const mail = readHeld(text, reading.titles) ?? readMail(text, reading.titles)
  if (mail !== undefined) return mail
  const by = speakerAt(reading, text, occurrence)
  return by === undefined || by.kind === "person" ? undefined : spokenBy(by, text, reading.titles)
}

const isUserRow = (row: ConversationRow): boolean => row.item.role === "user"

/** Counts each turn's words as they come: `next` answers which occurrence of
 *  its words a text is, from 0, and counts it. */
export type Occurrences = { readonly next: (text: string) => number }

/** The occurrences that follow `rows`' user rows. */
export const occurrencesAfter = (rows: readonly ConversationRow[]): Occurrences => {
  const counted = new Map<string, number>()
  const next = (text: string): number => {
    const key = recordedTurnKey(text)
    const occurrence = counted.get(key) ?? 0
    counted.set(key, occurrence + 1)
    return occurrence
  }
  for (const row of rows.filter(isUserRow)) next(textOfItem(row.item))
  return { next }
}

const occurrenceOf = (occurrences: Occurrences, row: ConversationRow): number =>
  isUserRow(row) ? occurrences.next(textOfItem(row.item)) : 0

const keepsCarried = (row: ConversationRow): boolean => row.said !== undefined || row.turn !== undefined

const stamped = (reading: SaidReading, row: ConversationRow, occurrence: number): ConversationRow => {
  const { said: _claimed, ...unstamped } = row
  if (!isUserRow(row)) return unstamped
  const text = textOfItem(row.item)
  const said = saidOf(reading, text, occurrence)
  if (said !== undefined) {
    const { turn: _turn, ...words } = unstamped
    return { ...words, said }
  }
  const kept = reading.turns.get(recordedTurnKey(text))
  return kept === undefined || "by" in kept ? unstamped : { ...unstamped, turn: kept }
}

/** Who spoke each user row, as Tend knows it: a turn somebody else said
 *  carries its letters and is never the person's turn; the person's own turn
 *  carries the parts Tend kept when it was sent. A program never stamps
 *  either; the first `carried` rows are Tend's carried history and keep what
 *  they carry. */
export const withSaidRows = (reading: SaidReading, rows: readonly ConversationRow[], carried: number): ConversationRow[] => {
  const occurrences = occurrencesAfter([])
  return rows.map((row, index) => {
    const occurrence = occurrenceOf(occurrences, row)
    return index < carried && keepsCarried(row) ? row : stamped(reading, row, occurrence)
  })
}

/** One row heard after `earlier`, stamped as the turn it is among them. */
export const withSaidAfter = (reading: SaidReading, earlier: readonly ConversationRow[], row: ConversationRow): ConversationRow =>
  stamped(reading, row, occurrenceOf(occurrencesAfter(earlier), row))

export type ConversationChip = { readonly id?: string; readonly label: string; readonly value: string }

export type ConversationQueued = { readonly delivery: MessageDelivery; readonly message: string; readonly said?: Said }

/** Messages waiting for their program, each read as the turn it will be once
 *  heard: after every row, in the order they wait. */
export const withQueuedSaid = (reading: SaidReading, rows: readonly ConversationRow[], queued: readonly ConversationQueued[]): ConversationQueued[] => {
  const occurrences = occurrencesAfter(rows)
  return queued.map(({ delivery, message }) => {
    const said = saidOf(reading, message, occurrences.next(message))
    return said === undefined ? { delivery, message } : { delivery, message, said }
  })
}

export const RESERVED_SETTINGS = Object.freeze({
  model: "model",
  effort: "effort",
  permissionMode: "permissionMode",
  compact: "compact",
  fork: "fork",
  continue: "continue",
} as const)

export const EMPTY_PROGRAM_DESCRIPTION: ProgramDescription = Object.freeze({ settings: [], commands: [], chips: [] })

export type ConversationState = {
  epoch: number
  revision: number
  draft: string
  sent: readonly string[]
  status: Exclude<ConversationStatus, "waiting" | "compacting" | "stopping" | "failed"> | "starting"
  hasTurnFailed: boolean
  busy: string | null
  backgroundTasks: number
  items: readonly ConversationRow[]
  pendingRequests: readonly ConversationAskRequest[]
  statusLine: string | null
  chips: readonly ConversationChip[]
  widgets: ConversationWidget[]
  queue: readonly ConversationQueued[]
  deliveries: readonly MessageDelivery[]
  program: ProgramDescription
  exit: { code: number | null; reason?: string } | null
  turnEnd: TurnEnd | null
  limit?: UsageLimit
  isLimitNew?: true
}

export const initialConversationState = (
  epoch: number,
  draft = "",
  deliveries: readonly MessageDelivery[] = [],
  sent: readonly string[] = [],
): ConversationState => ({
  epoch,
  revision: 0,
  draft,
  sent,
  status: "starting",
  busy: null,
  backgroundTasks: 0,
  hasTurnFailed: false,
  items: [],
  pendingRequests: [],
  statusLine: null,
  chips: [],
  widgets: [],
  queue: [],
  deliveries,
  program: EMPTY_PROGRAM_DESCRIPTION,
  exit: null,
  turnEnd: null,
})

export const withConversationDraft = (
  state: ConversationState,
  draft: string,
): ConversationState =>
  state.draft === draft
    ? state
    : { ...state, revision: state.revision + 1, draft }

export const withContinueAction = (state: ConversationState, available: boolean): ConversationState => {
  const current = settingOf(state.program, RESERVED_SETTINGS.continue)
  if (available ? current?.kind === "action" : current === undefined) return state
  const settings = state.program.settings.filter(setting => setting.id !== RESERVED_SETTINGS.continue)
  if (available) settings.push({ id: RESERVED_SETTINGS.continue, label: "Continue", kind: "action" })
  return { ...state, revision: state.revision + 1, program: { ...state.program, settings } }
}

const sameChoiceSetting = (
  current: ProgramSetting | undefined,
  next: Extract<ProgramSetting, { kind: "choice" }>,
): boolean =>
  current !== undefined && current.kind === "choice" && current.id === next.id && current.label === next.label &&
  current.value === next.value && current.options.length === next.options.length &&
  current.options.every((option, index) => {
    const other = next.options[index]!
    return option.value === other.value && option.label === other.label &&
      option.description === other.description && option.resolves === other.resolves
  })

export const withEffortSetting = (
  state: ConversationState,
  effort: ProgramEffort,
  worn: string | undefined,
): ConversationState => {
  if (!hasDescribed(state.program)) return state
  const current = settingOf(state.program, RESERVED_SETTINGS.effort)
  if (effort.kind === "none") {
    if (current === undefined) return state
    const settings = state.program.settings.filter(setting => setting.id !== RESERVED_SETTINGS.effort)
    return { ...state, revision: state.revision + 1, program: { ...state.program, settings } }
  }
  const described = current?.kind === "choice" ? current : undefined
  const options = described !== undefined && described.options.length > 0
    ? described.options
    : effort.levels.map(level => ({ value: level, label: level }))
  const value = described?.value ?? worn
  const next: Extract<ProgramSetting, { kind: "choice" }> = {
    id: RESERVED_SETTINGS.effort,
    label: described?.label ?? "Effort",
    kind: "choice",
    options,
    ...(value === undefined ? {} : { value }),
  }
  if (sameChoiceSetting(current, next)) return state
  const settings = [...state.program.settings.filter(setting => setting.id !== RESERVED_SETTINGS.effort), next]
  return { ...state, revision: state.revision + 1, program: { ...state.program, settings } }
}

export const sentAfter = (sent: readonly string[], words: string): readonly string[] => {
  const kept = words.trim()
  if (kept === "" || sent[sent.length - 1] === kept) return sent
  return [...sent, kept].slice(-CONVERSATION_SENT_MAX)
}

export type Reduction = {
  state: ConversationState
  coarse: boolean
  diagnostic?: string
}

const WIDGET_DIAGNOSTICS = {
  key: "A program widget was ignored because its key exceeded 128 UTF-8 bytes.",
  line: "A program widget was ignored because a line exceeded 64 KiB.",
  count: "A program widget was ignored because the conversation already has 64 widgets.",
  bytes: "A program widget was ignored because widget state exceeded 1 MiB.",
} as const

const sameWidget = (a: ConversationWidget, b: ConversationWidget): boolean =>
  a.key === b.key && a.placement === b.placement &&
  a.lines.length === b.lines.length && a.lines.every((line, index) => line === b.lines[index])

const reduceWidget = (state: ConversationState, event: Extract<ConversationEvent, { kind: "widget" }>): Reduction => {
  if (Buffer.byteLength(event.key) > CONVERSATION_WIDGET_KEY_MAX_BYTES) {
    return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.key }
  }
  const index = state.widgets.findIndex(widget => widget.key === event.key)
  const without = index < 0 ? state.widgets : state.widgets.filter((_, at) => at !== index)
  if (event.lines === null) {
    return index < 0 ? { state, coarse: false } : {
      state: { ...state, revision: state.revision + 1, widgets: without }, coarse: true,
    }
  }
  if (event.lines.some(line => Buffer.byteLength(line) > CONVERSATION_WIDGET_LINE_MAX_BYTES)) {
    return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.line }
  }
  if (index < 0 && without.length >= CONVERSATION_WIDGET_MAX_COUNT) {
    return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.count }
  }
  const replacement: ConversationWidget = { key: event.key, placement: event.placement, lines: [...event.lines] }
  const widgets = [...without]
  widgets.splice(index < 0 ? widgets.length : index, 0, replacement)
  if (Buffer.byteLength(JSON.stringify(widgets)) > CONVERSATION_WIDGETS_MAX_BYTES) {
    return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.bytes }
  }
  if (index >= 0 && sameWidget(state.widgets[index]!, replacement)) return { state, coarse: false }
  return { state: { ...state, revision: state.revision + 1, widgets }, coarse: true }
}

const mergeDescription = (standing: ProgramDescription, partial: Partial<ProgramDescription>): ProgramDescription => ({
  ...standing,
  ...(partial.label === undefined ? {} : { label: partial.label }),
  ...(partial.settings === undefined ? {} : { settings: partial.settings }),
  ...(partial.commands === undefined ? {} : { commands: partial.commands }),
  ...(partial.chips === undefined ? {} : { chips: partial.chips }),
  ...(partial.detail === undefined ? {} : { detail: partial.detail }),
})

const bumped = (state: ConversationState): ConversationState => ({ ...state, revision: state.revision + 1 })

const endsInError = (item: ConversationItem): boolean => {
  const last = item.parts[item.parts.length - 1]
  return last?.kind === "note" && last.note === "error"
}

const reduceSettled = (state: ConversationState): Reduction => {
  if (state.isLimitNew === true) {
    const { isLimitNew: _reported, ...kept } = state
    return { state: bumped(kept), coarse: false }
  }
  const { limit, ...settled } = state
  return { state: bumped(settled), coarse: limit !== undefined }
}

export const reduceConversationEvent = (
  state: ConversationState,
  event: HeardEvent,
): Reduction => {
  switch (event.kind) {
    case "status": {
      const busy = event.busy ?? null
      if (state.status === event.status && state.busy === busy) return { state: bumped(state), coarse: false }
      const hasTurnFailed = event.status === "running" ? false : state.hasTurnFailed
      return { state: { ...bumped(state), status: event.status, busy, hasTurnFailed }, coarse: true }
    }
    case "item": {
      const { kind: _kind, ...row } = event
      return {
        state: {
          ...bumped(state),
          items: [...state.items, row],
          hasTurnFailed: endsInError(event.item),
        },
        coarse: false,
      }
    }
    case "request": {
      const pendingRequests = [...state.pendingRequests.filter(ask => ask.requestId !== event.ask.requestId), event.ask]
      return { state: { ...bumped(state), pendingRequests }, coarse: true }
    }
    case "answered": {
      const pendingRequests = state.pendingRequests.filter(ask => ask.requestId !== event.requestId)
      const ended = pendingRequests.length !== state.pendingRequests.length
      return { state: ended ? { ...bumped(state), pendingRequests } : bumped(state), coarse: ended }
    }
    case "statusLine":
      return state.statusLine === event.text
        ? { state: bumped(state), coarse: false }
        : { state: { ...bumped(state), statusLine: event.text }, coarse: true }
    case "chips":
      return { state: { ...bumped(state), chips: event.chips }, coarse: true }
    case "widget":
      return reduceWidget(state, event)
    case "draft":
      return { state: withConversationDraft(state, event.text), coarse: true }
    case "queue":
      return { state: { ...bumped(state), queue: event.queued }, coarse: true }
    case "described":
      return { state: { ...bumped(state), program: mergeDescription(state.program, event.program) }, coarse: true }
    case "exited":
      return { state: withExit(state, { code: event.code, ...(event.reason === undefined ? {} : { reason: event.reason }) }), coarse: true }
    case "limit":
      return { state: { ...bumped(state), limit: event.limit, isLimitNew: true }, coarse: true }
    case "settled":
      return reduceSettled(state)
    case "background":
      return state.backgroundTasks === event.tasks
        ? { state: bumped(state), coarse: false }
        : { state: { ...bumped(state), backgroundTasks: event.tasks }, coarse: true }
    case "delta":
    case "history":
    case "resume":
    case "accepted":
    case "refused":
    case "withdrawn":
    case "refusal":
      return { state: bumped(state), coarse: false }
  }
}

export const withRequestAnswered = (
  state: ConversationState,
  requestId: string,
): ConversationState => ({
  ...state,
  revision: state.revision + 1,
  pendingRequests: state.pendingRequests.filter(ask => ask.requestId !== requestId),
})

/** The spent limit a conversation shows, with the account it spent and what Tend did about it; a limit not spent stays as heard. */
export const withLimitStanding = (state: ConversationState, standing: Pick<UsageLimit, "account" | "meanwhile">): ConversationState =>
  state.limit?.exhausted === true ? { ...state, revision: state.revision + 1, limit: { ...state.limit, ...standing } } : state

export const withItems = (
  state: ConversationState,
  items: readonly ConversationRow[],
): ConversationState => ({ ...state, revision: state.revision + 1, items })

export const withExit = (
  state: ConversationState,
  exit: { code: number | null; reason?: string },
): ConversationState => ({
  ...state,
  revision: state.revision + 1,
  status: "exited",
  busy: null,
  pendingRequests: [],
  exit,
})

export const withRest = (state: ConversationState): ConversationState => ({
  ...state,
  revision: state.revision + 1,
  status: "exited",
  busy: null,
  pendingRequests: [],
})


export { settingOf }

export const settingLabelOf = (program: ProgramDescription, id: string): string | undefined => {
  const setting = settingOf(program, id)
  if (setting === undefined || setting.kind === "action" || setting.value === undefined) return undefined
  if (setting.kind === "text") return setting.value
  return setting.options.find(option => option.value === setting.value)?.label ?? setting.value
}


export const wireStatus = (state: ConversationState): ConversationStatus => {
  if (state.status === "exited") return "exited"
  if (state.pendingRequests.length > 0) return "waiting"
  if (state.busy !== null) return "compacting"
  if (state.status === "running") return "running"
  if (state.hasTurnFailed) return "failed"
  return "idle"
}

export const baseStatusOf = (status: ConversationStatus): ConversationState["status"] => {
  if (status === "waiting" || status === "compacting" || status === "stopping" || status === "failed") return "idle"
  return status
}

export type ConversationStop =
  | { readonly kind: "none" }
  | { readonly kind: "turn"; readonly by: TurnStopper }
  | { readonly kind: "child"; readonly by: TurnStopper }

export const NO_STOP: ConversationStop = { kind: "none" }

export const withStop = (summary: ConversationSummary, stop: ConversationStop): ConversationSummary => {
  if (stop.kind === "none" || summary.status === "exited") return summary
  if (stop.kind === "turn" && (summary.status === "idle" || summary.status === "failed")) return summary
  return { ...summary, status: "stopping" }
}

export const contextPercentOf = (chips: readonly ConversationChip[]): number | undefined => {
  const chip = chips.find(candidate => candidate.id === RESERVED_CHIPS.context)
  const match = chip === undefined ? null : /(?:^|[^\d.])(\d{1,3})\s*%/.exec(chip.value)
  if (match === null) return undefined
  return Math.max(0, Math.min(100, Number(match[1])))
}

export const clipGlanceLine = (line: string): string =>
  line.length > GLANCE_LINE_MAX ? `${line.slice(0, GLANCE_LINE_MAX - 1)}…` : line
const clipped = clipGlanceLine

const questionOf = (
  pending: readonly ConversationAskRequest[],
): string | undefined => {
  const asked = pending[pending.length - 1]
  if (asked === undefined) return undefined
  const first = asked.kind === "questions" ? asked.questions?.[0] : undefined
  const title = asked.title ?? first?.title ?? ""
  const message = asked.message ?? first?.message ?? ""
  const line = (title.trim() === "" ? message.split(/\r?\n/, 1)[0] ?? "" : title).trim()
  if (line === "") return undefined
  return clipped(line)
}

const questionGlanceOf = (question: ConversationQuestion): ConversationQuestion => {
  const display = {
    ...(question.title === undefined ? {} : { title: clipped(question.title) }),
    ...(question.message === undefined ? {} : { message: clipped(question.message) }),
    ...(question.placeholder === undefined ? {} : { placeholder: question.placeholder }),
  }
  if (question.kind === "secret") return { id: question.id, kind: "secret", ...display, ...(question.open === undefined ? {} : { open: question.open }) }
  if (question.kind === "text") return { id: question.id, kind: "text", ...display }
  return {
    id: question.id,
    kind: "select",
    ...display,
    options: (question.options ?? []).map(option => ({
      value: option.value,
      label: clipped(option.label),
      ...(option.description === undefined ? {} : { description: clipped(option.description) }),
    })),
    ...(question.allowFreeform === true ? { allowFreeform: true } : {}),
    ...(question.multiple === true ? { multiple: true } : {}),
  }
}

const askOf = (
  pending: readonly ConversationAskRequest[],
): ConversationAsk | undefined => {
  const asked = pending[pending.length - 1]
  if (asked === undefined) return undefined
  if (asked.kind === "questions") {
    return { requestId: asked.requestId, kind: "questions", questions: (asked.questions ?? []).map(questionGlanceOf) }
  }
  if (asked.kind === "secret") return { requestId: asked.requestId, kind: "secret", ...(asked.open === undefined ? {} : { open: asked.open }) }
  if (asked.kind === "text") return { requestId: asked.requestId, kind: "text" }
  return {
    requestId: asked.requestId,
    kind: asked.kind,
    options: (asked.options ?? []).map(option => ({ value: option.value, label: clipped(option.label) })),
    ...(asked.kind === "select" && asked.allowFreeform === true ? { allowFreeform: true } : {}),
    ...(asked.kind === "select" && asked.multiple === true ? { multiple: true } : {}),
  }
}

export type ConversationKeptFacts = Pick<ConversationSummary, "model" | "thinkingLevel">

const hasDescribed = (program: ProgramDescription): boolean => program !== EMPTY_PROGRAM_DESCRIPTION

const glanceFactOf = (program: ProgramDescription, id: string, kept: string | undefined): string | undefined =>
  settingLabelOf(program, id) ?? (hasDescribed(program) ? undefined : kept)

export const summarizeConversation = (
  state: ConversationState,
  kept: ConversationKeptFacts = {},
): ConversationSummary => {
  const model = glanceFactOf(state.program, RESERVED_SETTINGS.model, kept.model)
  const thinkingLevel = glanceFactOf(state.program, RESERVED_SETTINGS.effort, kept.thinkingLevel)
  const contextPercent = contextPercentOf(state.chips)
  const status = wireStatus(state)
  const hand = state.statusLine
  const statusLine =
    status === "exited" || hand === null || hand.trim() === ""
      ? undefined
      : hand.slice(0, GLANCE_LINE_MAX)
  const question =
    status === "exited" ? undefined : questionOf(state.pendingRequests)
  const ask = status === "exited" ? undefined : askOf(state.pendingRequests)
  return {
    status,
    revision: state.revision,
    epoch: state.epoch,
    pendingRequests: state.pendingRequests.length,
    ...(model === undefined ? {} : { model }),
    ...(thinkingLevel === undefined ? {} : { thinkingLevel }),
    ...(contextPercent === undefined ? {} : { contextPercent }),
    ...(state.backgroundTasks === 0 ? {} : { backgroundTasks: state.backgroundTasks }),
    ...(statusLine === undefined ? {} : { statusLine }),
    ...(question === undefined ? {} : { question }),
    ...(ask === undefined ? {} : { ask }),
    ...(state.turnEnd === null ? {} : { turnEnd: state.turnEnd }),
  }
}
