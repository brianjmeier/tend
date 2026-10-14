
import { CONVERSATION_SENT_MAX, GLANCE_LINE_MAX, type ConversationAsk, type ConversationQuestion, type ConversationStatus } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  CONVERSATION_WIDGET_KEY_MAX_BYTES,
  CONVERSATION_WIDGET_LINE_MAX_BYTES,
  CONVERSATION_WIDGET_MAX_COUNT,
  CONVERSATION_WIDGETS_MAX_BYTES,
  readMail,
  recordedTurnKey,
  spokenBy,
  type ConversationWidget,
  type KeptTurn,
  type Said,
  type SentTurn,
} from "../../../../packages/protocol/src/conversation-pages"
import type { ConversationSummary } from "../state/state-document"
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

/** What Tend kept of each turn it sent, by the turn's fingerprint. */
export type KeptTurns = ReadonlyMap<string, KeptTurn>

/** Who said a text Tend put into the conversation: mail it framed, or a
 *  prompt a station or Tend spoke; undefined for the person's own words. */
export const saidOf = (turns: KeptTurns, text: string): Said | undefined => {
  const mail = readMail(text)
  if (mail !== undefined) return mail
  const kept = turns.get(recordedTurnKey(text))
  return kept !== undefined && "by" in kept ? spokenBy(kept.by, text) : undefined
}

/** Who spoke a user row, as Tend knows it: a turn somebody else said carries
 *  its letters and is never the person's turn; the person's own turn carries
 *  the parts Tend kept when it was sent. A program never stamps either. */
export const withSaid = (turns: KeptTurns, row: ConversationRow): ConversationRow => {
  const { said: _claimed, ...unstamped } = row
  if (row.item.role !== "user") return unstamped
  const text = textOfItem(row.item)
  const said = saidOf(turns, text)
  if (said !== undefined) {
    const { turn: _turn, ...words } = unstamped
    return { ...words, said }
  }
  const kept = turns.get(recordedTurnKey(text))
  return kept === undefined || "by" in kept ? unstamped : { ...unstamped, turn: kept }
}

export const withSaidRows = (turns: KeptTurns, rows: readonly ConversationRow[]): ConversationRow[] =>
  rows.map((row) => withSaid(turns, row))

export type ConversationChip = { readonly id?: string; readonly label: string; readonly value: string }

export type ConversationQueued = { readonly delivery: MessageDelivery; readonly message: string; readonly said?: Said }

export const withQueuedSaid = (turns: KeptTurns, { delivery, message }: ConversationQueued): ConversationQueued => {
  const said = saidOf(turns, message)
  return said === undefined ? { delivery, message } : { delivery, message, said }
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


const wireStatus = (state: ConversationState): ConversationStatus => {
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

export type ConversationStop = "none" | "turn" | "child"

export const withStop = (summary: ConversationSummary, stop: ConversationStop): ConversationSummary => {
  if (stop === "none" || summary.status === "exited") return summary
  if (stop === "turn" && (summary.status === "idle" || summary.status === "failed")) return summary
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
    ...(statusLine === undefined ? {} : { statusLine }),
    ...(question === undefined ? {} : { question }),
    ...(ask === undefined ? {} : { ask }),
  }
}
