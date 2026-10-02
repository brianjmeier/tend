/**
 * A conversation's state, folded from `ConversationEvent` alone (SDK-03):
 * **snapshots are authoritative, progress is transient paint**, and a
 * monotonic revision orders both. The reducer is pure and knows no
 * program's vocabulary — what it folds is Tend's reading vocabulary: the
 * run pill, the items a person reads, the asks a person answers, the hand
 * line, the chips, the widgets, the queue, the program's own description.
 *
 * The fold is deliberately shallow. Streaming deltas are NOT folded — they
 * relay to subscribers as progress and are superseded whole by the settle
 * reconcile, which the host runs on `settled`. Items append as the program
 * completes them; the reconcile replaces the list with the durable record.
 * Pending asks live HERE, durably, each carrying the program's opaque
 * `detail`, so an ask answered after a daemon restart or from a phone
 * encodes exactly as one answered live; how a dialog ends is the
 * transport's fold (`answered`), never a tool-name heuristic of the
 * daemon's.
 *
 * Everything a snapshot carries must be complete, and everything transient
 * must never be in it (M0's lesson, written into types): a snapshot missing
 * a field wipes that field renderer-side.
 */

import { CONVERSATION_SENT_MAX, GLANCE_LINE_MAX, type ConversationAsk, type ConversationQuestion, type ConversationStatus } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  CONVERSATION_WIDGET_KEY_MAX_BYTES,
  CONVERSATION_WIDGET_LINE_MAX_BYTES,
  CONVERSATION_WIDGET_MAX_COUNT,
  CONVERSATION_WIDGETS_MAX_BYTES,
  type ConversationWidget,
} from "../../../../packages/protocol/src/conversation-pages"
import type { ConversationSummary } from "../state/state-document"
import { settingOf, textOfItem } from "../../../../packages/protocol/src/conversation-wire"
export { textOfItem }
import {
  RESERVED_CHIPS,
  type ConversationAskRequest,
  type ConversationEvent,
  type ConversationItem,
  type ProgramDescription,
  type ProgramSetting,
  type UsageLimit,
} from "../../../../packages/tend/src/index"

/** One transcript row: the item and, once the durable record named it, the
 *  program's cursor for it. Live paint arrives without one; the reconcile
 *  supplies it. */
export type ConversationRow = {
  readonly item: ConversationItem
  readonly cursor?: string
}

export type ConversationChip = { readonly id?: string; readonly label: string; readonly value: string }

export type ConversationQueued = { readonly mode?: string; readonly message: string }

/** The setting ids the SDK reserves (`ProgramDescription`): the board sorts
 *  on the three choices and a lane wears them across revives; the two
 *  actions are how Tend's own gestures — compact, branch — reach every
 *  program alike. */
export const RESERVED_SETTINGS = Object.freeze({
  model: "model",
  effort: "effort",
  permissionMode: "permissionMode",
  compact: "compact",
  fork: "fork",
} as const)

/** One delivery mode the program's transport declared, as the state
 *  carries it: the wire sorts the queue by `queued`, never by a mode's id. */
export type ConversationMode = { readonly id: string; readonly label: string; readonly queued?: true }

export const EMPTY_PROGRAM_DESCRIPTION: ProgramDescription = Object.freeze({ settings: [], commands: [], chips: [] })

export type ConversationState = {
  /** Which child incarnation this is — bumped at every revive. */
  epoch: number
  /** Monotonic across the session's daemon lifetime, never reset. */
  revision: number
  /** The user's durable unsent composer words. Snapshot state, not paint,
   *  so every connected device converges on it. */
  draft: string
  /** The person's sent words, oldest first — the composer's ↑ / ↓. Kept on
   *  the record, bounded by `sentAfter`. */
  sent: readonly string[]
  /** The base liveness: waiting is DERIVED (pending asks exist), so it
   *  cannot drift from the queue that defines it. */
  status: Exclude<ConversationStatus, "waiting" | "compacting" | "stopping" | "failed"> | "starting"
  /** Whether the last item the program completed was the error that ended
   *  its turn: the glance reads failed while the child stands idle on it. */
  hasTurnFailed: boolean
  /** The program's own word for an operation that refuses new words
   *  ("compacting"): printed, never matched on. */
  busy: string | null
  /** The transcript, authoritative after every settle reconcile. */
  items: readonly ConversationRow[]
  /** The asks the program is blocked on, oldest first, each whole — the
   *  program's `detail` rides with it, handed back verbatim on `respond`. */
  pendingRequests: readonly ConversationAskRequest[]
  /** The agent's hand line — the one sanctioned sentence on its card. */
  statusLine: string | null
  /** The program's chips, replace-whole: a model, an effort, a station
   *  percentage, an extension's status — whatever it chose to show. */
  chips: readonly ConversationChip[]
  /** Program lines around the editor. Keys are opaque and global across
   *  the two placements. */
  widgets: ConversationWidget[]
  /** What the program holds for after the running turn, in its own modes. */
  queue: readonly ConversationQueued[]
  /** The delivery modes the program's transport declared — the fact that
   *  sorts the queue: a mode marked `queued` lands after the running turn,
   *  any other steers it. Set once per incarnation; the reducer never
   *  touches it. */
  modes: readonly ConversationMode[]
  /** What the program says about itself, merged by top-level key from
   *  every `described` it spoke. */
  program: ProgramDescription
  exit: { code: number | null; reason?: string } | null
  /** The usage limit the program last reported, replace-whole. A settle
   *  keeps the limit its own turn reported and clears one no turn since
   *  has reported again. */
  limit?: UsageLimit
  /** Whether `limit` was reported after the last settle. */
  isLimitNew?: true
}

export const initialConversationState = (
  epoch: number,
  draft = "",
  modes: readonly ConversationMode[] = [],
  sent: readonly string[] = [],
): ConversationState => ({
  epoch,
  revision: 0,
  draft,
  sent,
  status: "starting",
  busy: null,
  hasTurnFailed: false,
  items: [],
  pendingRequests: [],
  statusLine: null,
  chips: [],
  widgets: [],
  queue: [],
  modes,
  program: EMPTY_PROGRAM_DESCRIPTION,
  exit: null,
})

/** One accepted draft replacement. It is a coarse snapshot transition:
 * every renderer needs the whole newest value, never a delta backlog. */
export const withConversationDraft = (
  state: ConversationState,
  draft: string,
): ConversationState =>
  state.draft === draft
    ? state
    : { ...state, revision: state.revision + 1, draft }

/** The sent list after one more send: blank words and a repeat of the
 *  newest are not new entries, and the oldest fall off past the count. */
export const sentAfter = (sent: readonly string[], words: string): readonly string[] => {
  const kept = words.trim()
  if (kept === "" || sent[sent.length - 1] === kept) return sent
  return [...sent, kept].slice(-CONVERSATION_SENT_MAX)
}

/**
 * What one event does to the snapshot. `coarse` marks the transitions the
 * board summary is written on — the run pill moving, an ask raised or
 * answered, the hand line, the program's facts — and nothing per-delta
 * ever is.
 */
export type Reduction = {
  state: ConversationState
  coarse: boolean
  /** A bounded refusal fact for the host's diagnostic sink. It never contains
   *  program-controlled text. */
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

/** `described` merges by top-level key, last writer wins: a program that
 *  needs five reads to describe itself is as legible as one that answers
 *  in a single frame. */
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
  event: ConversationEvent,
): Reduction => {
  switch (event.kind) {
    case "status": {
      const busy = event.busy ?? null
      if (state.status === event.status && state.busy === busy) return { state: bumped(state), coarse: false }
      const hasTurnFailed = event.status === "running" ? false : state.hasTurnFailed
      return { state: { ...bumped(state), status: event.status, busy, hasTurnFailed }, coarse: true }
    }
    case "item":
      return {
        state: {
          ...bumped(state),
          items: [...state.items, { item: event.item, ...(event.cursor === undefined ? {} : { cursor: event.cursor }) }],
          hasTurnFailed: endsInError(event.item),
        },
        coarse: false,
      }
    case "request": {
      /* A re-asked id replaces its earlier self; several programs' asks may
         stand at once (a Codex question outlives its turn). */
      const pendingRequests = [...state.pendingRequests.filter(ask => ask.requestId !== event.ask.requestId), event.ask]
      return { state: { ...bumped(state), pendingRequests }, coarse: true }
    }
    case "answered": {
      const pendingRequests = state.pendingRequests.filter(ask => ask.requestId !== event.requestId)
      const ended = pendingRequests.length !== state.pendingRequests.length
      return { state: ended ? { ...bumped(state), pendingRequests } : bumped(state), coarse: ended }
    }
    case "statusLine":
      /* Coarse: the hand line rides the card glance — and it moves at the
         program's narration pace, not per delta. */
      return state.statusLine === event.text
        ? { state: bumped(state), coarse: false }
        : { state: { ...bumped(state), statusLine: event.text }, coarse: true }
    case "chips":
      return { state: { ...bumped(state), chips: event.chips }, coarse: true }
    case "widget":
      return reduceWidget(state, event)
    case "draft":
      /* A program returning words to the composer (a cancelled preflight):
         composer snapshot state, so every connected surface sees them. */
      return { state: withConversationDraft(state, event.text), coarse: true }
    case "queue":
      /* Coarse: the queue is snapshot-owned (the composer's chips read it)
         and it moves at user pace — a message per gesture, never per delta. */
      return { state: { ...bumped(state), queue: event.queued }, coarse: true }
    case "described":
      return { state: { ...bumped(state), program: mergeDescription(state.program, event.program) }, coarse: true }
    case "exited":
      return { state: withExit(state, { code: event.code, ...(event.reason === undefined ? {} : { reason: event.reason }) }), coarse: true }
    case "limit":
      return { state: { ...bumped(state), limit: event.limit, isLimitNew: true }, coarse: true }
    case "settled":
      return reduceSettled(state)
    case "delta":
    case "history":
    case "resume":
    case "accepted":
    case "refused":
      /* Paint, a page the host correlates itself, a cursor the host
         persists, an outcome the driver already took: the revision moves so
         progress lines are ordered, and the snapshot stays untouched. */
      return { state: bumped(state), coarse: false }
  }
}

/** An ask Tend answered and the program accepted: it leaves the queue at
 *  once, without waiting for the program's own `answered` (which is then a
 *  no-op). Coarse — the card's needs-you stamp rides on this count. */
export const withRequestAnswered = (
  state: ConversationState,
  requestId: string,
): ConversationState => ({
  ...state,
  revision: state.revision + 1,
  pendingRequests: state.pendingRequests.filter(ask => ask.requestId !== requestId),
})

/** The settle reconcile, applied: the durable record's rows replace the
 *  streamed approximation. */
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
  /* The asker is gone: an ask no child is waiting on is not pending. */
  pendingRequests: [],
  exit,
})

// ---------------------------------------------------------------------------
// The program's reserved settings, read by id
// ---------------------------------------------------------------------------

export { settingOf }

/** A choice's current value as the program labels it — the option's label
 *  when the value names one, else the value itself. */
export const settingLabelOf = (program: ProgramDescription, id: string): string | undefined => {
  const setting = settingOf(program, id)
  if (setting === undefined || setting.kind === "action" || setting.value === undefined) return undefined
  if (setting.kind === "text") return setting.value
  return setting.options.find(option => option.value === setting.value)?.label ?? setting.value
}

// ---------------------------------------------------------------------------
// The board's glance
// ---------------------------------------------------------------------------

const wireStatus = (state: ConversationState): ConversationStatus => {
  if (state.status === "exited") return "exited"
  if (state.pendingRequests.length > 0) return "waiting"
  /* The wire's status list still carries "compacting" for a program that
     refuses new words (SDK-03 design §4.2, §9.5): every busy word maps
     onto it until the list is four words long. */
  if (state.busy !== null) return "compacting"
  if (state.status === "running") return "running"
  if (state.hasTurnFailed) return "failed"
  return "idle"
}

/** A glance status as the base liveness it stands on: an ask, a busy word,
 *  an asked-for stop and a failed turn are all a child that is up and
 *  settled underneath. */
export const baseStatusOf = (status: ConversationStatus): ConversationState["status"] => {
  if (status === "waiting" || status === "compacting" || status === "stopping" || status === "failed") return "idle"
  return status
}

/** What the person asked to end and has not ended yet: nothing, the running
 *  turn, or the child itself. */
export type ConversationStop = "none" | "turn" | "child"

/** The glance while an asked-for stop has not landed: stopping, until the
 *  turn settles or the child is gone. A settled conversation has no turn
 *  to stop, so a turn stop leaves its idle glance alone. */
export const withStop = (summary: ConversationSummary, stop: ConversationStop): ConversationSummary => {
  if (stop === "none" || summary.status === "exited") return summary
  if (stop === "turn" && (summary.status === "idle" || summary.status === "failed")) return summary
  return { ...summary, status: "stopping" }
}

/** The station chip, as the glance's percentage. A chip's label is the
 *  program's own words and is never matched on; this reads the chip the
 *  program gave the reserved id `context` (`RESERVED_CHIPS`), taking the
 *  percentage from anywhere in its value ("4%", "41.2k / 1m (4%)"), until
 *  the glance carries chips itself (SDK-02). */
export const contextPercentOf = (chips: readonly ConversationChip[]): number | undefined => {
  const chip = chips.find(candidate => candidate.id === RESERVED_CHIPS.context)
  const match = chip === undefined ? null : /(?:^|[^\d.])(\d{1,3})\s*%/.exec(chip.value)
  if (match === null) return undefined
  return Math.max(0, Math.min(100, Number(match[1])))
}

/** The child's own question, for a glance that cannot open the dialog: the
 *  ask's title, else the first line of its message — the program's words,
 *  clipped, never Tend's (h3). A wordless ask answers nothing: the card
 *  then prints the state word alone. */
export const clipGlanceLine = (line: string): string =>
  line.length > GLANCE_LINE_MAX ? `${line.slice(0, GLANCE_LINE_MAX - 1)}…` : line
const clipped = clipGlanceLine

/** The one-line question the glance prints for a pending ask: a single
 *  ask's own title or first message line, else the first question of a
 *  `questions` ask — never the collapsed words of every question. */
const questionOf = (
  pending: readonly ConversationAskRequest[],
): string | undefined => {
  /* The newest is the one being waited on. */
  const asked = pending[pending.length - 1]
  if (asked === undefined) return undefined
  const first = asked.kind === "questions" ? asked.questions?.[0] : undefined
  const title = asked.title ?? first?.title ?? ""
  const message = asked.message ?? first?.message ?? ""
  const line = (title.trim() === "" ? message.split(/\r?\n/, 1)[0] ?? "" : title).trim()
  if (line === "") return undefined
  return clipped(line)
}

/** One question of a `questions` ask, on the glance: every id and exact
 *  option value kept whole, each display string clipped to a glance line.
 *  Nothing is dropped or collapsed. */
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

/** The shape of the ask beside its words (R10), so a row answers the very
 *  request the desk would: the program's request id, the kind, and a
 *  select's or a permission's options — the program's exact value beside
 *  its label, clipped like the question (an answer names the value) — and
 *  whether a select takes the person's own words or several. A `questions`
 *  ask keeps every question, each with its own id and options. */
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

/** The model and effort labels a record kept from an earlier incarnation
 *  — its glance's last facts — standing in on the glance until the program
 *  describes itself (Brian, 2026-09-23: the line reads them from first
 *  paint). From the first describe on, the glance reads the program's own
 *  word alone. */
export type ConversationKeptFacts = Pick<ConversationSummary, "model" | "thinkingLevel">

/** Whether the program has described itself at all this incarnation: the
 *  state opens on the one empty description and every `described` merges
 *  into a fresh one. */
const hasDescribed = (program: ProgramDescription): boolean => program !== EMPTY_PROGRAM_DESCRIPTION

/** One reserved fact on the glance: what the program names, else — only
 *  while the program has not described itself yet — what the record kept.
 *  Once it has, a kept label is never read over its word, not even for a
 *  setting it lists without naming: Claude Code launched without `--model`
 *  lists its models and names none until its next turn's init, and what
 *  the last incarnation ran is no word on what this one does (a launch
 *  that names a model names it at that first describe). The same for a
 *  setting it does not list: a child launched without an effort has none.
 *  Nothing is guessed, not even what the last incarnation was launched
 *  with — a wrong model on the line is worse than none. */
const glanceFactOf = (program: ProgramDescription, id: string, kept: string | undefined): string | undefined =>
  settingLabelOf(program, id) ?? (hasDescribed(program) ? undefined : kept)

/** The facts-only summary the state writer persists on coarse transitions.
 *  Waiting is derived from the pending queue, so the S1 decoder invariant
 *  (waiting ⇔ pendingRequests > 0) holds by construction. */
export const summarizeConversation = (
  state: ConversationState,
  kept: ConversationKeptFacts = {},
): ConversationSummary => {
  const model = glanceFactOf(state.program, RESERVED_SETTINGS.model, kept.model)
  const thinkingLevel = glanceFactOf(state.program, RESERVED_SETTINGS.effort, kept.thinkingLevel)
  const contextPercent = contextPercentOf(state.chips)
  /* The one sanctioned sentence on the glance (decision D3): the agent's
     own hand line, first line standing, clamped — and silent once the agent
     is gone: a dead hand narrates nothing. */
  const status = wireStatus(state)
  const hand = state.statusLine
  const statusLine =
    status === "exited" || hand === null || hand.trim() === ""
      ? undefined
      : hand.slice(0, GLANCE_LINE_MAX)
  /* What the child is asking, so a card can print the question itself
     instead of whatever else was on the glance (ledger 127). Only while it
     is waiting: a gone child asks nothing. */
  const question =
    status === "exited" ? undefined : questionOf(state.pendingRequests)
  const ask = status === "exited" ? undefined : askOf(state.pendingRequests)
  return {
    status,
    revision: state.revision,
    epoch: state.epoch,
    pendingRequests: state.pendingRequests.length,
    ...(model === undefined ? {} : { model }),
    /* The effort the child is thinking at, beside its model (ledger 223). */
    ...(thinkingLevel === undefined ? {} : { thinkingLevel }),
    ...(contextPercent === undefined ? {} : { contextPercent }),
    ...(statusLine === undefined ? {} : { statusLine }),
    ...(question === undefined ? {} : { question }),
    ...(ask === undefined ? {} : { ask }),
  }
}
