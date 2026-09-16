/**
 * A conversation's state, shaped like pi-protocol on purpose: **snapshots
 * are authoritative, progress events are transient paint**, and a monotonic
 * revision orders both. The future pi-server is then a transport swap — the
 * daemon already thinks in its shapes.
 *
 * The reducer here is pure and folds only what the snapshot owns: completed
 * messages, the queue, pending dialogs, status lines, liveness. Streaming
 * deltas (message_update, tool_execution_update) are NOT folded — they relay
 * to subscribers as progress and are superseded whole by the settle
 * reconcile. The one fold of a tool event is the set of tools RUNNING
 * (start/end), kept so a dialog can be tied to the tool that asked it.
 * That split is the M0 lesson written into types: a snapshot missing a
 * field wipes that field renderer-side, so everything a snapshot carries
 * must be complete, and everything transient must never be in it.
 *
 * pi's message shapes ride through as `unknown` — opaque paint, like draws.
 * Tend transports them to the chat renderer, which reads them tolerantly;
 * an exact-key decode here would break every time pi grows a field, and
 * pi's side of the boundary is somebody else's protocol.
 */

import { GLANCE_LINE_MAX, HAND_STATUS_KEY, secretAskOf, type AskKind, type ConversationAsk, type ConversationStatus } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  CONVERSATION_WIDGET_KEY_MAX_BYTES,
  CONVERSATION_WIDGET_LINE_MAX_BYTES,
  CONVERSATION_WIDGET_MAX_COUNT,
  CONVERSATION_WIDGETS_MAX_BYTES,
  type ConversationWidget,
} from "../../../../packages/protocol/src/conversation-pages"
import type { ConversationSummary } from "../state/state-document"
import type { ConversationForkMessage } from "../../../../packages/tend/src/index"
import type { PiEvent } from "./pi-rpc-client"
import { compactionStatus } from "../../../../packages/protocol/src/compaction-status"
import {
  LAST_REPLY_STATUS_KEY,
  outputRateOf,
  providerReplyOf,
  type ProviderReply,
} from "../../../../packages/protocol/src/provider-output-rate"

/** A dialog pi is blocked on — pi's own request object, carried whole so
 *  the renderer can draw exactly what pi asked. `id` and `method` are the
 *  two fields Tend itself reads. */
export type ConversationPendingRequest = {
  id: string
  method: string
} & Record<string, unknown>

/* pi's status lines are written for its own footer, colours and all
   (`\x1b[38;5;241mLSP Inactive\x1b[39m`). Tend's surfaces are not
   terminals: the words are kept and the control sequences dropped here,
   once, so every projection (glance, chat, CLI) reads plain text. */
const TERMINAL_ESCAPES = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]/g
export const plainStatusText = (text: string): string =>
  text.replace(TERMINAL_ESCAPES, "")

export type ConversationState = {
  /** Which child incarnation this is — bumped at every revive. */
  epoch: number
  /** Monotonic across the session's daemon lifetime, never reset. */
  revision: number
  /** The user's durable unsent composer words. This is snapshot state, not
   *  pi transcript paint, so every connected device converges on it. */
  draft: string
  /** The base liveness: waiting is DERIVED (pending requests exist), so it
   *  cannot drift from the queue that defines it. */
  status: Exclude<ConversationStatus, "waiting"> | "starting"
  /** pi's completed messages, authoritative after every settle reconcile. */
  messages: unknown[]
  /** pi session-entry ids aligned with `messages`; live events carry null
   *  until the settle re-read supplies durable ids. */
  messageEntryIds: Array<string | null>
  /** The user messages pi's `/fork` selector offers, append order. */
  forkMessages: ConversationForkMessage[]
  queue: { steering: unknown[]; followUp: unknown[] }
  pendingRequests: ConversationPendingRequest[]
  /** The tools pi is executing right now, start order. pi may batch a
   *  turn's tool calls, so a dialog is tied to its asker here and ends
   *  with that tool alone (ledger 285 #18). */
  runningTools: Array<{ toolCallId: string; toolName: string }>
  /** Which running tool asked each pending dialog, by request id — absent
   *  when no tool could be tied to it (the dialog then lives until the
   *  last running tool ends). */
  dialogTools: Record<string, string>
  /** `setStatus`-fed lines by key — the agent's hand on its own card. */
  statusLines: Record<string, string>
  /** Pi extension lines around the editor. Keys are opaque and global across
   *  the two placements, matching Pi's own widget maps. */
  widgets: ConversationWidget[]
  /** pi's model/thinking/stats facts, refreshed at spawn and settle. */
  model: unknown
  thinkingLevel: string | null
  stats: unknown
  /** The last finished reply long enough to rate the provider's output
   *  pace by, as the agent program clocked it. A shorter reply leaves the
   *  one before standing. */
  lastReply: ProviderReply | null
  exit: { code: number | null; stderrTail: string } | null
}

export const initialConversationState = (
  epoch: number,
  draft = "",
): ConversationState => ({
  epoch,
  revision: 0,
  draft,
  status: "starting",
  messages: [],
  messageEntryIds: [],
  forkMessages: [],
  queue: { steering: [], followUp: [] },
  pendingRequests: [],
  runningTools: [],
  dialogTools: {},
  statusLines: {},
  widgets: [],
  model: null,
  thinkingLevel: null,
  stats: null,
  lastReply: null,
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

const DIALOG_METHODS = ["select", "confirm", "input", "editor"] as const

/** pi-ask-user's tool, the one that asks dialogs (the renderer reads the
 *  same name). */
const isAskerTool = (toolName: string): boolean => /ask/i.test(toolName)

/** The running tool a fresh dialog is asked from: the asker by name (the
 *  latest, if several), else the only tool running, else unknown. */
const askerOf = (
  running: ConversationState["runningTools"],
): string | undefined => {
  const asker = [...running].reverse().find((tool) => isAskerTool(tool.toolName))
  if (asker !== undefined) return asker.toolCallId
  return running.length === 1 ? running[0]!.toolCallId : undefined
}

/**
 * What one event does to the snapshot. `coarse` marks the transitions the
 * board summary is written on — agent start/settled, a dialog asked,
 * exit — and nothing per-delta ever is.
 */
export type Reduction = {
  state: ConversationState
  coarse: boolean
  /** A bounded refusal fact for the host's diagnostic sink. It never contains
   *  extension-controlled text. */
  diagnostic?: string
}

const WIDGET_DIAGNOSTICS = {
  shape: "Pi setWidget was ignored because its key or lines were malformed.",
  key: "Pi setWidget was ignored because its key exceeded 128 UTF-8 bytes.",
  line: "Pi setWidget was ignored because a line exceeded 64 KiB.",
  count: "Pi setWidget was ignored because the conversation already has 64 widgets.",
  bytes: "Pi setWidget was ignored because widget state exceeded 1 MiB.",
} as const

const sameWidget = (a: ConversationWidget, b: ConversationWidget): boolean =>
  a.key === b.key && a.placement === b.placement &&
  a.lines.length === b.lines.length && a.lines.every((line, index) => line === b.lines[index])

const reduceWidget = (state: ConversationState, event: PiEvent): Reduction | undefined => {
  if (event.type !== "extension_ui_request" || event.method !== "setWidget") return undefined
  if (typeof event.widgetKey !== "string") return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.shape }
  if (Buffer.byteLength(event.widgetKey) > CONVERSATION_WIDGET_KEY_MAX_BYTES) {
    return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.key }
  }
  const index = state.widgets.findIndex(widget => widget.key === event.widgetKey)
  const without = index < 0 ? state.widgets : state.widgets.filter((_, at) => at !== index)
  if (event.widgetLines === undefined) {
    return index < 0 ? { state, coarse: false } : {
      state: { ...state, revision: state.revision + 1, widgets: without }, coarse: true,
    }
  }
  if (!Array.isArray(event.widgetLines) || !event.widgetLines.every(line => typeof line === "string")) {
    return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.shape }
  }
  const lines = event.widgetLines.map(line => plainStatusText(line as string))
  if (lines.some(line => Buffer.byteLength(line) > CONVERSATION_WIDGET_LINE_MAX_BYTES)) {
    return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.line }
  }
  if (index < 0 && without.length >= CONVERSATION_WIDGET_MAX_COUNT) {
    return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.count }
  }
  const replacement: ConversationWidget = {
    key: event.widgetKey,
    placement: event.widgetPlacement === "belowEditor" ? "belowEditor" : "aboveEditor",
    lines,
  }
  const widgets = [...without]
  widgets.splice(index < 0 ? widgets.length : index, 0, replacement)
  if (Buffer.byteLength(JSON.stringify(widgets)) > CONVERSATION_WIDGETS_MAX_BYTES) {
    return { state, coarse: false, diagnostic: WIDGET_DIAGNOSTICS.bytes }
  }
  if (index >= 0 && sameWidget(state.widgets[index]!, replacement)) return { state, coarse: false }
  return { state: { ...state, revision: state.revision + 1, widgets }, coarse: true }
}

const parsedJson = (text: unknown): unknown => {
  if (typeof text !== "string") return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const queueList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : []

export const reduceConversationEvent = (
  state: ConversationState,
  event: PiEvent,
): Reduction => {
  const widget = reduceWidget(state, event)
  if (widget !== undefined) return widget
  const compacting = compactionStatus(event)
  if (compacting !== undefined) {
    return { state: { ...state, revision: state.revision + 1, status: compacting }, coarse: true }
  }
  switch (event.type) {
    case "agent_start":
      return {
        state: {
          ...state,
          revision: state.revision + 1,
          status: state.status === "compacting" ? "compacting" : "running",
        },
        coarse: true,
      }
    case "agent_settled":
      /* The host follows this with the authoritative re-read; the status
         flip is still snapshot truth on its own. Pending dialogs clear: a
         blocking dialog holds its turn open, so a settle means every
         mid-turn dialog was answered or timed out by pi — one it asked
         after settling arrives after this and stands. */
      return {
        state: {
          ...state,
          revision: state.revision + 1,
          status: state.status === "compacting" ? "compacting" : "idle",
          pendingRequests: [],
          runningTools: [],
          dialogTools: {},
        },
        coarse: true,
      }
    case "message_end": {
      if (!Object.hasOwn(event, "message")) break
      return {
        state: {
          ...state,
          revision: state.revision + 1,
          messages: [...state.messages, event.message],
          messageEntryIds: [...state.messageEntryIds, null],
        },
        coarse: false,
      }
    }
    case "queue_update":
      /* Coarse: the queue is snapshot-owned (the composer's chips read it)
         and it moves at user pace — a steer or follow-up per gesture, never
         per delta. */
      return {
        state: {
          ...state,
          revision: state.revision + 1,
          queue: {
            /* pi's agent-session names the lists `steering`/`followUp`;
               older builds said `steeringMessages`/`followUpMessages`. */
            steering: queueList(event.steering ?? event.steeringMessages),
            followUp: queueList(event.followUp ?? event.followUpMessages),
          },
        },
        coarse: true,
      }
    case "tool_execution_start": {
      const toolCallId = typeof event.toolCallId === "string" ? event.toolCallId : ""
      if (toolCallId === "" || state.runningTools.some((tool) => tool.toolCallId === toolCallId)) break
      const toolName = typeof event.toolName === "string" ? event.toolName : ""
      return {
        state: {
          ...state,
          revision: state.revision + 1,
          runningTools: [...state.runningTools, { toolCallId, toolName }],
        },
        coarse: false,
      }
    }
    case "tool_execution_end": {
      /* A dialog is asked from inside a tool's execution (pi-ask-user's
         select / input): the tool ending — answered, timed out or ABORTED
         (Esc, then re-asked in the same turn) — ends the dialog it held
         open. Without this a stale request outlived its abort until the
         agent settled, and the cards answered a question pi had already
         closed (ledger 269). pi may batch a turn's tool calls, so only the
         ASKING tool's end ends its dialog — a sibling's end leaves a live
         ask standing (ledger 285 #18); a dialog tied to no tool ends with
         the last running one. */
      const toolCallId = typeof event.toolCallId === "string" ? event.toolCallId : ""
      const runningTools = state.runningTools.filter((tool) => tool.toolCallId !== toolCallId)
      const pendingRequests = state.pendingRequests.filter((request) => {
        const asker = state.dialogTools[request.id]
        return asker === undefined ? runningTools.length > 0 : asker !== toolCallId
      })
      const ended = pendingRequests.length !== state.pendingRequests.length
      const dialogTools = ended
        ? Object.fromEntries(Object.entries(state.dialogTools).filter(([id]) => pendingRequests.some((request) => request.id === id)))
        : state.dialogTools
      return {
        state: { ...state, revision: state.revision + 1, runningTools, pendingRequests, dialogTools },
        coarse: ended,
      }
    }
    case "extension_ui_request": {
      const method = typeof event.method === "string" ? event.method : ""
      const id = typeof event.id === "string" ? event.id : undefined
      if (
        id !== undefined &&
        (DIALOG_METHODS as readonly string[]).includes(method)
      ) {
        /* A blocking dialog stands alone: a new one supersedes whatever an
           earlier ask left standing (the same guard as above, from the
           other side). */
        const asker = askerOf(state.runningTools)
        return {
          state: {
            ...state,
            revision: state.revision + 1,
            pendingRequests: [{ ...event, id, method } as ConversationPendingRequest],
            dialogTools: asker === undefined ? {} : { [id]: asker },
          },
          coarse: true,
        }
      }
      if (method === "setStatus" && event.statusKey === LAST_REPLY_STATUS_KEY) {
        const reply = providerReplyOf(parsedJson(event.statusText))
        if (reply === null) break
        return { state: withFinishedReply(state, reply), coarse: false }
      }
      if (method === "setStatus") {
        const key = typeof event.statusKey === "string" ? event.statusKey : ""
        const statusLines = { ...state.statusLines }
        if (typeof event.statusText === "string") {
          statusLines[key] = plainStatusText(event.statusText)
        } else {
          delete statusLines[key]
        }
        /* Coarse: the agent's hand-line rides the card glance (S9) — and
           it moves at the extension's narration pace, not per delta. */
        return {
          state: { ...state, revision: state.revision + 1, statusLines },
          coarse: true,
        }
      }
      if (method === "set_editor_text" && typeof event.text === "string") {
        /* RPC extensions use this fire-and-forget event for the same handoff
           as TUI setEditorText — notably, to return a prompt after a
           cancelled preflight. It is composer snapshot state, not transient
           paint, so every connected surface sees the restored words. */
        return {
          state: withConversationDraft(state, event.text),
          coarse: true,
        }
      }
      break
    }
    default:
      break
  }
  /* Everything else — deltas, tool executions, retries, strangers — is
     transient paint: the revision moves so progress lines are ordered, and
     the snapshot stays untouched. */
  return { state: { ...state, revision: state.revision + 1 }, coarse: false }
}

/** A finished reply, clocked by whichever program ran it: it becomes the
 *  last reply only when it is long enough to rate. */
export const withFinishedReply = (
  state: ConversationState,
  reply: ProviderReply,
): ConversationState =>
  outputRateOf(reply) === null
    ? { ...state, revision: state.revision + 1 }
    : { ...state, revision: state.revision + 1, lastReply: reply }

/** A dialog answered: the request leaves the queue. Coarse — the card's
 *  needs-you stamp rides on this count. */
export const withRequestAnswered = (
  state: ConversationState,
  requestId: string,
): ConversationState => ({
  ...state,
  revision: state.revision + 1,
  pendingRequests: state.pendingRequests.filter(
    (request) => request.id !== requestId,
  ),
  dialogTools: Object.fromEntries(
    Object.entries(state.dialogTools).filter(([id]) => id !== requestId),
  ),
})

/** Manual compaction is neither an idle child nor an agent turn. It owns a
 * coarse snapshot state so every renderer blocks prompts while pi rewrites
 * the context. Host admission keeps prompts out while this overlay stands;
 * finishing clears only the state this operation owns. */
export const withCompactionStarted = (
  state: ConversationState,
): ConversationState => ({
  ...state,
  revision: state.revision + 1,
  status: "compacting",
})

export const withCompactionFinished = (
  state: ConversationState,
): ConversationState =>
  state.status === "compacting"
    ? { ...state, revision: state.revision + 1, status: "idle" }
    : state

/** The settle reconcile, applied: pi's whole message list and fresh facts
 *  replace the streamed approximation. */
export const withReconciled = (
  state: ConversationState,
  facts: {
    messages?: unknown[]
    messageEntryIds?: Array<string | null>
    forkMessages?: ConversationForkMessage[]
    model?: unknown
    thinkingLevel?: string | null
    stats?: unknown
  },
): ConversationState => ({
  ...state,
  revision: state.revision + 1,
  ...(facts.messages === undefined ? {} : { messages: facts.messages }),
  ...(facts.messageEntryIds === undefined
    ? {}
    : { messageEntryIds: facts.messageEntryIds }),
  ...(facts.forkMessages === undefined
    ? {}
    : { forkMessages: facts.forkMessages }),
  ...(facts.model === undefined ? {} : { model: facts.model }),
  ...(facts.thinkingLevel === undefined
    ? {}
    : { thinkingLevel: facts.thinkingLevel }),
  ...(facts.stats === undefined ? {} : { stats: facts.stats }),
})

export const withExit = (
  state: ConversationState,
  exit: { code: number | null; stderrTail: string },
): ConversationState => ({
  ...state,
  revision: state.revision + 1,
  status: "exited",
  /* The asker is gone: a dialog no child is waiting on is not pending. */
  pendingRequests: [],
  runningTools: [],
  dialogTools: {},
  exit,
})

// ---------------------------------------------------------------------------
// The board's glance
// ---------------------------------------------------------------------------

const wireStatus = (state: ConversationState): ConversationStatus => {
  if (state.status === "exited") return "exited"
  if (state.pendingRequests.length > 0) return "waiting"
  if (state.status === "compacting") return "compacting"
  if (state.status === "running") return "running"
  return "idle"
}

const modelNameOf = (model: unknown): string | undefined => {
  if (typeof model !== "object" || model === null) return undefined
  const record = model as Record<string, unknown>
  if (typeof record.name === "string") return record.name
  if (typeof record.id === "string") return record.id
  return undefined
}

const contextPercentOf = (stats: unknown): number | undefined => {
  if (typeof stats !== "object" || stats === null) return undefined
  const usage = (stats as Record<string, unknown>).contextUsage
  if (typeof usage !== "object" || usage === null) return undefined
  const percent = (usage as Record<string, unknown>).percent
  if (typeof percent !== "number" || !Number.isFinite(percent)) return undefined
  return Math.max(0, Math.min(100, Math.round(percent)))
}

/** The child's own question, for a glance that cannot open the dialog: the
 *  ask's title, else the first line of its message — pi's words, clipped,
 *  never Tend's (h3). A wordless ask (a bare `confirm`) answers nothing:
 *  the card then prints the state word alone. */
const clipped = (line: string): string =>
  line.length > GLANCE_LINE_MAX ? `${line.slice(0, GLANCE_LINE_MAX - 1)}…` : line

const questionOf = (
  pending: readonly ConversationPendingRequest[],
): string | undefined => {
  /* A blocking dialog stands alone: the newest is the one being waited on. */
  const asked = pending[pending.length - 1]
  if (asked === undefined) return undefined
  const title = typeof asked.title === "string" ? asked.title : ""
  const message = typeof asked.message === "string" ? asked.message : ""
  const line = (title.trim() === "" ? message.split(/\r?\n/, 1)[0] ?? "" : title).trim()
  if (line === "") return undefined
  return clipped(line)
}

/** Tend's answer shape for each of pi's dialog methods (R10): a select is
 *  answered by an option, a confirm by yes or no, an input or an editor by
 *  words. Anything else is a dialog the row cannot answer. */
const ASK_KIND_OF_METHOD: Readonly<Record<string, AskKind>> = {
  select: "select",
  confirm: "permission",
  input: "text",
  editor: "text",
}

/** The shape of the ask beside its words (R10), so a row answers the very
 *  request the desk would: pi's request id, the kind, and a select's
 *  options — pi's strings, clipped like the question, never Tend's. */
const askOf = (
  pending: readonly ConversationPendingRequest[],
): ConversationAsk | undefined => {
  const asked = pending[pending.length - 1]
  if (asked === undefined) return undefined
  const kind = ASK_KIND_OF_METHOD[asked.method]
  if (kind === undefined) return undefined
  /* An input wearing the secret envelope as its placeholder is a secret:
     answered masked, and its address opened by the device answering. */
  const secret = asked.method === "input" ? secretAskOf(asked.placeholder) : undefined
  if (secret !== undefined) return { requestId: asked.id, kind: "secret", ...secret }
  if (kind !== "select") return { requestId: asked.id, kind }
  const options = Array.isArray(asked.options)
    ? asked.options.filter((option): option is string => typeof option === "string").map(clipped)
    : []
  return { requestId: asked.id, kind, options }
}

/** The facts-only summary the state writer persists on coarse transitions.
 *  Waiting is derived from the pending queue, so the S1 decoder invariant
 *  (waiting ⇔ pendingRequests > 0) holds by construction. */
export const summarizeConversation = (
  state: ConversationState,
): ConversationSummary => {
  const model = modelNameOf(state.model)
  const contextPercent = contextPercentOf(state.stats)
  /* The one sanctioned sentence on the glance (decision D3): the agent's
     own `setStatus` hand-line, first line standing, clamped — and silent
     once the agent is gone: a dead hand narrates nothing. */
  const status = wireStatus(state)
  /* Only the agent's own key is the hand: an extension's status ('LSP
     Active: …', 'MCP: 0/3 servers') is a fact for the print line's ⋯ and
     never the Caveat line (notes 3). */
  const hand = state.statusLines[HAND_STATUS_KEY]
  const statusLine =
    status === "exited" || hand === undefined || hand.trim() === ""
      ? undefined
      : hand.slice(0, GLANCE_LINE_MAX)
  /* What the child is asking, so a card and an inbox row can print the
     question itself instead of whatever else was on the glance (ledger
     127). Only while it is waiting: a gone child asks nothing. */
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
    ...(state.thinkingLevel === null ? {} : { thinkingLevel: state.thinkingLevel }),
    ...(contextPercent === undefined ? {} : { contextPercent }),
    ...(statusLine === undefined ? {} : { statusLine }),
    ...(question === undefined ? {} : { question }),
    ...(ask === undefined ? {} : { ask }),
  }
}
