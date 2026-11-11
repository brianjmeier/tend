
import type { ConversationRead } from "../../protocol/src/conversation-pages"
import { CONVERSATION_DRAFT_MAX_BYTES } from "../../protocol/src/wire-vocabulary"
import { ASK_OPTIONS_MAX, ASK_QUESTIONS_MAX, ASK_RELIES_ON_MAX } from "../../protocol/src/session-ask"
import {
  BOARD_COMMENT_MAX_CHARS,
  BOARD_COMMENT_MAX_ID_CHARS,
  BOARD_COMMENT_MAX_QUOTE_CHARS,
  BOARD_COMMENT_MAX_REPLIES,
  BOARD_COMMENT_MAX_SELECTOR_CHARS,
  BOARD_COMMENTS_MAX_PER_SEND,
} from "../../boards/src/board-comments"
import { decodeToolInput, type ToolJsonSchema } from "./action-schema"
import type { MessageDelivery, SendDelivery, SendWhen, StationChangeMessage, Tend } from "./handle"
import { CARRY_SLOT, wellFormedName } from "./refusals"
import { SAVED_CODE_KINDS, SAVED_CODE_NAME_MAX, SAVED_CODE_NAME_PATTERN } from "./saved-code"

type MethodName<Value, Prefix extends string = ""> = {
  [Key in keyof Value & string]: Value[Key] extends (
    ...args: never[]
  ) => Promise<unknown>
    ? `${Prefix}${Key}`
    : Value[Key] extends object
      ? MethodName<Value[Key], `${Prefix}${Key}.`>
      : never
}[keyof Value & string]

type TendNonToolKey = "manage" | "contexts"
type TendHandleOnlyPath =
  | "stations.host"
  | "stations.release"
  | "stations.actions"
  | "stations.calls"
  | "memory.ask"
  | "memory.ahead"
  | "memory.settle"
  | "memory.withdraw"
  | "actions.invoke"
  | "actions.check"
  | "credentials.read"
  | "credentials.write"
  | "sessions.relay"
  | "sessions.withdrawMail"
  | "sessions.askForStation"
  | "code.held"
  | "code.heldList"
  | "isolate.run"

/** Verbs the person and agents reach over the wire that station code does
 *  not hold: the garden tree is the person's and the agents', not a role's. */
type TendWireOnlyPath =
  | "gardens.plant"
  | "gardens.rename"
  | "gardens.remove"
  | "gardens.roles.set"
  | "gardens.board.read"
  | "gardens.board.propose"
  | "gardens.board.drop"
  | "gardens.board.discard"
  | "gardens.board.lock"
  | "sessions.transplant"

/** Every catalogue entry's path — the verbs and the reads —
 *  derived from the whole interface rather than copied. */
export type TendToolName<Handle = Tend> =
  | Exclude<MethodName<Omit<Handle, TendNonToolKey>>, TendHandleOnlyPath>
  | TendWireOnlyPath

/** The reads (§4): they change nothing and are projected with the same
 *  one-list discipline as the verbs. */
export type TendReadName =
  | "sessions.messages"
  | "sessions.await"
  | "sessions.transcript"
  | "sessions.peers"
  | "sessions.mailAmong"
  | "sessions.identity"
  | "sessions.agentInfo"
  | "sessions.programs"
  | "sessions.landing"
  | "board.read"
  | "board.comments.list"
  | "stations.source"
  | "stations.models"
  | "stations.ladder"
  | "stations.history"
  | "stations.health"
  | "stations.types"
  | "requests.list"
  | "grants.calls"
  | "permissions.checks"
  | "updates.status"
  | "reports.list"
  | "code.list"
  | "code.get"
  | "logs.groups"
  | "memory.machines"
  | "gardens.board.read"

/** The public verb paths: every call path that is not a read. */
export type TendVerbName<Handle = Tend> = Exclude<
  TendToolName<Handle>,
  TendReadName
>

export type TendToolDefinition = {
  readonly name: TendToolName
  /** Which half of the catalogue this entry is (§4): a write, or a read
   *  that changes nothing. One list, read twice. */
  readonly kind: "verb" | "read"
  readonly description: string
  readonly input: ToolJsonSchema & {
    readonly type: "object"
    readonly additionalProperties: false
  }
  /** A session credential implies its own id. Only entries carrying this
   *  projection are in an agent's direct reach. */
  readonly agent?: { readonly omit: readonly string[] }
  /** Never a direct user tool: station code reaches it, and an agent when projected. */
  readonly user?: false
}

/** Exact resource for an agent SDK call. `@tool` is the documented resource
 * for operations without a target field; the operation label still separates
 * such calls. Target-bearing operations use the decoded target verbatim. */
export const AGENT_TOOL_RESOURCE = "@tool"

/** The resource a grant names to reach every session of this installation,
 *  on every machine, through sessions.send and sessions.transcript. */
export const INSTALLATION_SESSIONS_RESOURCE = "@sessions"

/** Ordered input paths that select a grant resource. The first supplied path
 *  wins, so discovery and invocation use the same target precedence. */
export const agentToolResourcePaths = (name: TendToolName): readonly (readonly string[])[] => {
  if (name === "requests.open") return [["to"]]
  if (name === "requests.list") return [["id"], ["stationId"]]
  if (name === "sessions.await") return [["session", "id"]]
  if (name.startsWith("board.")) return [["session"], ["station"]]
  if (name.startsWith("gardens.")) return []
  const definition = TEND_TOOL_DEFINITIONS.find((candidate) => candidate.name === name)
  const properties = definition?.input.properties as Readonly<Record<string, ToolJsonSchema>> | undefined
  return properties?.id === undefined ? [] : [["id"]]
}

/** Schema-only targets for base capabilities whose own station/session id is
 *  checked by the procedure, rather than used as a grant resource. */
export const agentToolOwnTargetPaths = (name: TendToolName): readonly (readonly string[])[] =>
  name === "stations.models" || name === "stations.ladder" ? [["stationId"]]
    : name === "sessions.messages" ? [["id"]]
    : name === "sessions.await" ? [["session", "id"]]
    : []

export const agentToolResource = (name: TendToolName, input: Record<string, unknown>): string => {
  for (const path of agentToolResourcePaths(name)) {
    let value: unknown = input
    for (const segment of path) {
      value = typeof value === "object" && value !== null
        ? (value as Record<string, unknown>)[segment]
        : undefined
    }
    if (typeof value === "string") return value
  }
  return AGENT_TOOL_RESOURCE
}

/** What every agent reaches without a grant: its own card, its own archive,
 *  its own mailbox, waiting, its own station's model catalogue and ladder, mail to
 *  any session on its daemon, Tend's update line, and the sessions that
 *  share a ref with it — their list, their transcripts and the mail among
 *  them. */
export const AGENT_BASE_TOOLS: readonly TendToolName[] = Object.freeze([
  "sessions.draw", "sessions.reveal", "sessions.ask", "sessions.withdrawAsk", "sessions.archive", "sessions.compact", "sessions.send", "sessions.messages", "sessions.await", "sessions.peers", "sessions.mailAmong", "sessions.transcript", "stations.models", "stations.ladder", "stations.types", "updates.status", "reports.file", "files.give",
  "code.save", "code.list", "code.get", "code.remove", "code.run",
  "gardens.plant", "gardens.rename", "gardens.remove", "gardens.board.read", "gardens.board.propose", "gardens.board.drop",
])

export const isAgentBaseCall = (name: TendToolName, input: Record<string, unknown>, sessionId: string): boolean =>
  (AGENT_BASE_TOOLS.includes(name) && name !== "sessions.messages" && name !== "sessions.await" && name !== "sessions.compact") ||
  (name === "sessions.compact" && (input.id === undefined || input.id === sessionId)) ||
  (name === "sessions.messages" && (input.id === undefined || input.id === sessionId)) ||
  (name === "sessions.await" && (input.session === undefined ||
    (input.session !== null && typeof input.session === "object" && (input.session as { id?: unknown }).id === sessionId)))

const nonEmptyStringToolSchema = {
  type: "string",
  minLength: 1,
} as const satisfies ToolJsonSchema

const savedCodeNameToolSchema = {
  type: "string",
  minLength: 1,
  maxLength: SAVED_CODE_NAME_MAX,
  pattern: SAVED_CODE_NAME_PATTERN,
} as const satisfies ToolJsonSchema

const pointToolSchema = {
  type: "object",
  additionalProperties: false,
  required: ["x", "y"],
  properties: { x: { type: "number" }, y: { type: "number" } },
} as const satisfies ToolJsonSchema

const boxToolSchema = {
  type: "object",
  additionalProperties: false,
  required: ["x", "y", "w", "h"],
  properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } },
} as const satisfies ToolJsonSchema

const stringMapToolSchema = {
  type: "object",
  additionalProperties: { type: "string" },
} as const satisfies ToolJsonSchema

const conversationSpawnProperties = {
  program: { type: "string" },
  cwd: { type: "string" },
  env: stringMapToolSchema,
  skills: stringMapToolSchema,
  model: {
    type: "object",
    additionalProperties: false,
    required: ["modelId"],
    properties: {
      provider: { type: "string" },
      modelId: { type: "string" },
    },
  },
  thinkingLevel: { type: "string" },
  account: { type: "string" },
  seat: nonEmptyStringToolSchema,
  keepAlive: { type: "boolean" },
} as const

const stationIdToolSchema = {
  type: "string",
  minLength: 1,
  maxLength: 80,
  pattern: wellFormedName.source,
} as const satisfies ToolJsonSchema

const sha256ToolSchema = {
  type: "string",
  pattern: "^[0-9a-f]{64}$",
} as const satisfies ToolJsonSchema

const pathToolSchema = {
  type: "string",
  minLength: 1,
  maxLength: 4096,
} as const satisfies ToolJsonSchema

const launchToolSchema = {
  type: "object",
  additionalProperties: false,
  required: ["executable"],
  properties: {
    executable: nonEmptyStringToolSchema,
    args: { type: "array", items: { type: "string" } },
    cwd: { type: "string" },
    env: stringMapToolSchema,
  },
} as const satisfies ToolJsonSchema

const displayNameToolSchema = {
  type: "string",
  minLength: 1,
  maxLength: 80,
  pattern:
    "^(?![\\s\\S]*[\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029])\\S(?:[\\s\\S]*\\S)?$",
} as const satisfies ToolJsonSchema

const sessionRefToolSchema = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "id"],
  properties: {
    kind: {
      type: "string",
      pattern: "^[a-z][a-z0-9-]{0,39}$",
      description: "One lowercase word of letters, digits and dashes, at most 40 characters.",
    },
    id: {
      type: "string",
      minLength: 1,
      maxLength: 200,
      pattern: "^[^\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029]+$",
      description: "One line of at most 200 characters.",
    },
    url: {
      type: "string",
      maxLength: 2048,
      pattern: "^https?://\\S+$",
      description: "An http(s) address of at most 2048 characters.",
    },
    target: {
      type: "object",
      additionalProperties: false,
      required: ["station", "desk"],
      properties: {
        station: { ...stationIdToolSchema, description: "A station id." },
        desk: {
          type: "string",
          minLength: 1,
          maxLength: 200,
          description: "A desk key of at most 200 characters.",
        },
      },
    },
  },
} as const satisfies ToolJsonSchema

const SESSION_REFS_AT_MOST = 8

const sessionRefsToolSchema = {
  type: "array",
  items: sessionRefToolSchema,
  maxItems: SESSION_REFS_AT_MOST,
} as const satisfies ToolJsonSchema

const sessionIdInputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: { id: nonEmptyStringToolSchema },
} as const satisfies TendToolDefinition["input"]

/** A request's id: the caller's own key, or the one the daemon mints. */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/
export const isRequestId = (value: unknown): value is string => typeof value === "string" && REQUEST_ID_PATTERN.test(value)
/** A request's kind: a label the sender and receiver agree on, never read. */
export const REQUEST_KIND_PATTERN = /^[a-z][a-z0-9-]{0,63}$/
/** A refusal is one line of at most this many characters. */
export const REQUEST_REFUSAL_MAX_LENGTH = 1000
/** A pending request's progress note is one line of at most this many characters. */
export const REQUEST_PROGRESS_MAX_LENGTH = 1000
/** What breaks a one-line text: a refusal or a progress note holds none. */
export const LINE_BREAK = /[\r\n\u0085\u2028\u2029]/
/** A request's progress note: the line its receiver set while it is pending, or null. */
export const progressOf = (outcome: { readonly state: string; readonly progress?: string }): string | null =>
  outcome.state === "pending" ? outcome.progress ?? null : null
export const isRequestProgressNote = (note: unknown): note is string =>
  typeof note === "string" && note.trim().length > 0 && [...note].length <= REQUEST_PROGRESS_MAX_LENGTH && !LINE_BREAK.test(note)

/** The most messages one page of mail answers. */
export const MAIL_MAX_PAGE = 32

export const MESSAGE_DELIVERIES = ["queue", "steer"] as const satisfies readonly MessageDelivery[]

export const SEND_DELIVERIES = ["queue", "one-by-one", "steer"] as const satisfies readonly SendDelivery[]

export const SEND_WHENS = ["now", "running"] as const satisfies readonly SendWhen[]

const requestIdToolSchema = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  pattern: REQUEST_ID_PATTERN.source,
  description: "Letters, digits, dot, dash and underscore, at most 128 characters.",
} as const satisfies ToolJsonSchema

const grantLabelToolSchema = {
  type: "string",
  minLength: 1,
  maxLength: 128,
  description: "A nonempty exact identifier of at most 128 characters.",
} as const satisfies ToolJsonSchema

const grantLabelsToolSchema = {
  type: "array",
  items: grantLabelToolSchema,
} as const satisfies ToolJsonSchema

type TranscriptRead = NonNullable<ConversationRead["read"]>
const TRANSCRIPT_READS = ["recent", "older", "newer", "content"] as const satisfies readonly TranscriptRead[]

/**
 * The SDK's schemas, written once beside its interface (§5) — the verbs
 * and reads each wear their `kind`. The procedure table and the
 * `tools` read both consume this one list; agent scope only filters it and
 * removes targets already implied by the credential.
 */
export const TEND_TOOL_DEFINITIONS = [
  {
    name: "draw",
    kind: "verb",
    description: "Draw to a station's region.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["stationId", "view"],
      properties: { stationId: nonEmptyStringToolSchema, view: {} },
    },
  },
  {
    name: "sessions.spawn",
    kind: "verb",
    description:
      "Spawn a session in a station: a terminal launch, a conversation on the station's agent program, or a conversation recorded resting, whose program is not started until it is revived.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["stationId", "displayName"],
      properties: {
        stationId: nonEmptyStringToolSchema,
        displayName: displayNameToolSchema,
        subtitle: { type: "string" },
        refs: sessionRefsToolSchema,
        launch: launchToolSchema,
        conversation: {
          type: "object",
          additionalProperties: false,
          required: ["keepAlive"],
          properties: { prompt: { type: "string" }, ...conversationSpawnProperties },
        },
        resting: {
          type: "object",
          additionalProperties: false,
          required: ["keepAlive"],
          properties: conversationSpawnProperties,
        },
        link: {
          type: "object",
          additionalProperties: false,
          required: ["board", "shape"],
          properties: {
            session: nonEmptyStringToolSchema,
            board: nonEmptyStringToolSchema,
            shape: nonEmptyStringToolSchema,
          },
        },
        parent: nonEmptyStringToolSchema,
        garden: { ...nonEmptyStringToolSchema, description: "The garden the session lives in: \"home\" or a planted garden's id. Home when absent; a session with a parent lives in its parent's garden." },
        unlisted: { type: "boolean" },
      },
    },
  },
  {
    name: "sessions.revive",
    kind: "verb",
    description:
      "Revive a dead session from its recorded launch. then names what follows: continue picks up a turn the daemon interrupted with \"Continue the interrupted work.\"; words leaves the turn to the prompt you send next, so the person's words are the next turn. A conversation's revive advances inputRevision; expectedInputRevision checks that counter in the same write, so a revive is refused once anyone else has written to or revived the session. To restart the program of a live idle conversation while keeping its session, history, and pinned instructions, set refresh: true and provide the transcript's expectedInputRevision. Refresh refuses busy, queued, or pending-request conversations.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "then"],
      properties: {
        id: nonEmptyStringToolSchema,
        then: { type: "string", enum: ["continue", "words"] },
        expectedInputRevision: { type: "number" },
        refresh: { type: "boolean" },
      },
    },
  },
  {
    name: "sessions.move",
    kind: "verb",
    description: "Move a session to another station.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "stationId"],
      properties: {
        id: nonEmptyStringToolSchema,
        stationId: nonEmptyStringToolSchema,
      },
    },
  },
  {
    name: "sessions.transplant",
    kind: "verb",
    description: "Move a session to another garden. Its station, and so its role, stays. The person's alone.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "gardenId"],
      properties: {
        id: nonEmptyStringToolSchema,
        gardenId: nonEmptyStringToolSchema,
      },
    },
  },
  {
    name: "gardens.plant",
    kind: "verb",
    description: "Plant a garden inside another: `parent` is \"home\" or a planted garden's id, `starter` the board it begins from (\"garden\", \"home\" or \"blank\"), `roles` the station ids its Tendies may take. An agent plants only inside its own garden, offering only roles its garden offers. Answers {id}.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["name", "parent", "starter", "roles"],
      properties: {
        name: nonEmptyStringToolSchema,
        parent: nonEmptyStringToolSchema,
        starter: nonEmptyStringToolSchema,
        roles: { type: "array", items: nonEmptyStringToolSchema },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "gardens.rename",
    kind: "verb",
    description: "Rename a planted garden. Home keeps its name. An agent renames its own garden and the gardens inside it.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "name"],
      properties: {
        id: nonEmptyStringToolSchema,
        name: nonEmptyStringToolSchema,
      },
    },
    agent: { omit: [] },
  },
  {
    name: "gardens.remove",
    kind: "verb",
    description: "Remove an empty garden. Refused for Home and while the garden holds a garden or a session; a session archived in it is kept in Home. An agent removes only gardens inside its own.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
    agent: { omit: [] },
  },
  {
    name: "gardens.roles.set",
    kind: "verb",
    description: "Set the roles (station ids) a planted garden's Tendies may take. Home offers every role. Refused while a Tendy in the garden holds a role it would no longer offer. The person's alone.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "roles"],
      properties: {
        id: nonEmptyStringToolSchema,
        roles: { type: "array", items: nonEmptyStringToolSchema },
      },
    },
  },
  {
    name: "gardens.board.read",
    kind: "read",
    description: "Read a garden's board: its locked template and the proposals waiting on it, in the order they apply. `garden` is \"home\" or a planted garden's id.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["garden"],
      properties: { garden: nonEmptyStringToolSchema },
    },
    agent: { omit: [] },
  },
  {
    name: "gardens.board.propose",
    kind: "verb",
    description: "Propose one change to a garden's board: `{ kind: \"add\", region }`, `{ kind: \"move\", region, area }` or `{ kind: \"remove\", region }`. It must apply after the proposals already waiting; a refusal names the regions and the valid components or sources. An agent proposes for its own garden and the gardens inside it. Answers {id}.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["garden", "edit"],
      properties: {
        garden: nonEmptyStringToolSchema,
        edit: { type: "object" },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "gardens.board.drop",
    kind: "verb",
    description: "Drop one proposal from a garden's board. The person drops any; an agent drops only its own.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["garden", "proposal"],
      properties: {
        garden: nonEmptyStringToolSchema,
        proposal: nonEmptyStringToolSchema,
      },
    },
    agent: { omit: [] },
  },
  {
    name: "gardens.board.discard",
    kind: "verb",
    description: "Drop every proposal on a garden's board; the locked template stays as it was. The person's alone.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["garden"],
      properties: { garden: nonEmptyStringToolSchema },
    },
  },
  {
    name: "gardens.board.lock",
    kind: "verb",
    description: "Apply a garden's proposals in order and lock the result as its template. Refused, naming them, while a proposal no longer applies. The person's press alone.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["garden"],
      properties: { garden: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.draw",
    kind: "verb",
    description: "Draw to a session's card.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "card"],
      properties: { id: nonEmptyStringToolSchema, card: {} },
    },
    agent: { omit: ["id"] },
  },
  {
    name: "sessions.reveal",
    kind: "verb",
    description:
      "Show the person something on this session's Desk instead of describing where it is: a file in the session's working folder, {file: \"src/app.ts\", line?: 12} (path relative to the working folder, line counting from 1), or one of this session's boards, {board: \"<board id>\", shape?: \"<shape id>\", element?: \"<element id>\"}: a board shape, a whole doc, or an element inside a doc (a section, widget or diagram region with an id, without #). Tend opens the board, makes room for it, and frames it with space around it. Their Desk opens it at once when they are looking, and the next time they open this session when they are not. A file that is not in the working folder, or a board, shape or doc element this session does not have, refuses.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: nonEmptyStringToolSchema,
        file: nonEmptyStringToolSchema,
        line: { type: "number", description: "1-based line in the file." },
        board: nonEmptyStringToolSchema,
        shape: nonEmptyStringToolSchema,
        element: nonEmptyStringToolSchema,
      },
    },
    agent: { omit: ["id"] },
  },
  {
    name: "sessions.ask",
    kind: "verb",
    description:
      "Ask the person one or more questions without stopping your work. Set waits to true only when you cannot go on without the answer: then finish what does not depend on it and end your turn. Otherwise set waits to false and give the assumption you go ahead with. Put the recommended option first; the person can always answer in their own words. context says what you were doing, what you have already done and why you ask, so you can pick the work up again from the ask alone. reliesOn names the work you build on the assumption; keep asking with it current. The answer arrives later as a message from the person listing what to recheck; elapsed time is never an answer.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "context", "questions", "waits"],
      properties: {
        id: nonEmptyStringToolSchema,
        context: { type: "string", description: "What you were doing, what you have already done, and why you ask: enough to resume from the ask alone. Long text is kept whole and attached." },
        questions: {
          type: "array",
          minItems: 1,
          maxItems: ASK_QUESTIONS_MAX,
          description: "One to five questions.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["question", "options"],
            properties: {
              question: { type: "string" },
              options: {
                type: "array",
                maxItems: ASK_OPTIONS_MAX,
                description: "The answers you suggest, the recommended one first; [] when only words answer it.",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["label", "consequence"],
                  properties: {
                    label: { type: "string" },
                    consequence: { type: "string", description: "What choosing it would change and why, in full; line breaks are fine. Long text is kept whole and attached." },
                  },
                },
              },
            },
          },
        },
        waits: { type: "boolean", description: "True only when you cannot go on without the answer." },
        assumption: { type: "string", description: "What you go ahead with; required when waits is false, refused when it is true." },
        reliesOn: {
          type: "array",
          maxItems: ASK_RELIES_ON_MAX,
          description: "The work that relies on the assumption, one short entry each: files, PRs, slices, spec ids. The answer lists them to recheck.",
          items: { type: "string" },
        },
      },
    },
    agent: { omit: ["id"] },
  },
  {
    name: "sessions.withdrawAsk",
    kind: "verb",
    description: "Close an open question that no longer needs the person: yours, or another session's that was answered another way or went stale. It leaves their Questions, and who closed it and why stay in its history. Pass answeredElsewhere when the person already answered in chat or elsewhere: the asker receives it as the answer.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "ask", "why"],
      properties: {
        id: nonEmptyStringToolSchema,
        ask: nonEmptyStringToolSchema,
        why: { type: "string", minLength: 1, description: "Why it no longer needs an answer, in plain words: \"no longer needed: the PR moved on\"." },
        answeredElsewhere: { type: "string", minLength: 1, description: "The person's answer, when they gave it in chat, a comment or by doing the thing: \"Postgres\"." },
      },
    },
    agent: { omit: ["id"] },
  },
  {
    name: "sessions.answerAsk",
    kind: "verb",
    description: "Answer a session's ask: one value per question, an option's label or the person's own words. The asking agent hears the answer as a message from the person.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "ask", "values", "source"],
      properties: {
        id: nonEmptyStringToolSchema,
        ask: nonEmptyStringToolSchema,
        values: { type: "array", items: { type: "string" } },
        source: {
          type: "object",
          additionalProperties: false,
          required: ["kind"],
          description: "{kind: \"verb\"} to answer in words; {kind: \"widget\", board, revision} when the answer came from the questions page on the board.",
          properties: {
            kind: { type: "string", enum: ["verb", "widget"] },
            board: nonEmptyStringToolSchema,
            revision: { type: "number" },
          },
        },
      },
    },
  },
  {
    name: "sessions.askOpen",
    kind: "verb",
    description: "Give the person what an open control on a session's question opens: with no field, the address of the sign-in Tend started for a sign-in question; with a field, the file on the session's machine holding that field's full text.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "ask"],
      properties: {
        id: nonEmptyStringToolSchema,
        ask: nonEmptyStringToolSchema,
        field: { type: "string", minLength: 1, description: "The long field to open, as the question's files name it: context, assumption, q1.question, q1.o2.consequence, answer.1." },
      },
    },
  },
  {
    name: "sessions.archive",
    kind: "verb",
    description:
      "Archive this session off the board while preserving its record and mail. Its own id is implied; call with {} only after reporting your result.",
    input: sessionIdInputSchema,
    agent: { omit: ["id"] },
  },
  {
    name: "sessions.compact",
    kind: "verb",
    description:
      "Compact your own conversation at a natural break, such as after a ticket's commit. It runs once your turn ends and the conversation rests, even if mail is waiting, with keep as what the summary must hold; Tend then tells you to carry on with that note, before any waiting mail. End your turn after calling it. A second call before it runs replaces the note. Refused when your program cannot compact or a compaction is running.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "keep"],
      properties: {
        id: nonEmptyStringToolSchema,
        keep: { type: "string", minLength: 1, maxLength: 4096, description: "What the compacted conversation must keep, in plain words: \"THE-6683 is committed; next is THE-6690, then open the PR\"." },
      },
    },
    agent: { omit: ["id"] },
  },
  {
    name: "sessions.restore",
    kind: "verb",
    description: "Restore an archived session to the board.",
    input: sessionIdInputSchema,
  },
  {
    name: "sessions.delete",
    kind: "verb",
    description: "Permanently delete a session, live or archived: a running one stops first.",
    input: sessionIdInputSchema,
  },
  {
    name: "sessions.deleteArchived",
    kind: "verb",
    description: "Permanently delete every archived session you may delete.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {},
    },
  },
  {
    name: "sessions.rename",
    kind: "verb",
    description:
      "Rename a session: its displayName, subtitle and refs. An omitted subtitle or refs is kept; null clears it. Every rename that lands advances the session's identityRevision. expectedIdentityRevision is required: the identityRevision you read beside the identity you are changing. When another rename landed first it is refused, naming the current revision; read the session again, apply your change to what stands now, and rename from that revision.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "displayName", "expectedIdentityRevision"],
      properties: {
        id: nonEmptyStringToolSchema,
        expectedIdentityRevision: { type: "number", description: "Nonnegative safe integer: the identityRevision the caller read." },
        displayName: displayNameToolSchema,
        subtitle: { type: ["string", "null"] },
        refs: { ...sessionRefsToolSchema, type: ["array", "null"] },
      },
    },
  },
  {
    name: "sessions.rest",
    kind: "verb",
    description: "Rest a conversation: its program stops; the session stays on its board with its record and words, revivable — not an ending.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.show",
    kind: "verb",
    description: "List a session spawned unlisted: it joins the sidebar and palette.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.keepAlive",
    kind: "verb",
    description: "Keep a conversation's program running while it sits idle (true: the daemon's idle release never stops it), or let the idle release stop it after the agents policy's idle minutes (false).",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "keepAlive"],
      properties: { id: nonEmptyStringToolSchema, keepAlive: { type: "boolean" } },
    },
  },
  {
    name: "sessions.pin",
    kind: "verb",
    description: "Pin a conversation to a named ladder its station's fence allows: it walks only that ladder's rungs, moving to the best free one at its next idle, until it is unpinned. Model or effort changes and sessions.configure never pin or unpin. A ladder the fence forbids is refused, naming the fence.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "ladder"],
      properties: { id: nonEmptyStringToolSchema, ladder: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.unpin",
    kind: "verb",
    description: "Give a pinned conversation back to its station's ladder: it moves to that ladder's best free rung at its next idle. An unpinned conversation is left as it is.",
    input: sessionIdInputSchema,
  },
  {
    name: "sessions.send",
    kind: "verb",
    description:
      "Send a durable coordination message to any session on this daemon, named by its id or its callsign. Pick one of four pairs. when \"now\" + delivery \"queue\": the mail waits for a running turn to end, then lands folded with everything else pending into one turn; an idle recipient takes it as its next turn, and a resting recipient is revived. when \"now\" + delivery \"one-by-one\": the same, except it lands as its own turn, the next one only after that turn ends, so the recipient does one thing at a time; it still folds when queue or steer mail is pending beside it. when \"now\" + delivery \"steer\": it speaks into a running turn now, through its program's steering mode; an idle recipient takes it as its next turn. when \"running\" + delivery \"steer\": only into a turn already running. Mail sent when \"running\" never starts a turn nor revives a session: it is refused, writing nothing, when the recipient is not in a turn (turn-not-running) or its program cannot be steered (running-needs-steer). Use delivery \"steer\" unless the words must wait for the turn to end. when, delivery and requestId are required, with no default. requestId is your own idempotency key, a fresh one per message: the same requestId with the same words is the same send, a no-op that answers as the first did, so retry an uncertain send under its key. ANSWERS {delivery}: the delivery the mail takes, \"queue\" when a steer was asked of a program that cannot be steered. Once committed, the daemon delivers the message itself, stamped with who you are and, through a station action, which station and its tags: never write headers or labels into the body. Every committed session-directed message advances inputRevision (mail to the user does not); expectedInputRevision checks it at commit. Ordinary human conversation uses sessions.prompt.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "body", "delivery", "when", "requestId"],
      properties: {
        id: nonEmptyStringToolSchema,
        body: nonEmptyStringToolSchema,
        to: { type: "string", enum: ["user"], description: "Only \"user\": mail the person. To mail a session, put its id or callsign in id." },
        requestId: requestIdToolSchema,
        expectedInputRevision: { type: "number" },
        advanceInputRevision: { type: "boolean" },
        delivery: { type: "string", enum: [...SEND_DELIVERIES] },
        when: { type: "string", enum: [...SEND_WHENS] },
        tags: { type: "array", items: { type: "string" } },
      },
    },
    agent: { omit: ["advanceInputRevision", "tags"] },
  },
  {
    name: "sessions.prompt",
    kind: "verb",
    description:
      "Speak into a conversation session. delivery says how the words meet a running turn: steer speaks in it now and is the delivery to use unless the words must wait; queue lands them after it; an idle session takes either as its next turn, and whatever the session's program cannot take mid-turn waits until the turn ends. It reads to the session exactly as the person's own prompt. Every admitted prompt advances inputRevision; expectedInputRevision checks that counter in the same write, and the same requestId with the same prompt is a no-op rather than a second prompt.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "message", "delivery", "recall"],
      properties: {
        id: nonEmptyStringToolSchema,
        message: { type: "string" },
        attachments: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["type", "machine", "id", "name", "mimeType", "sizeBytes"],
            properties: {
              type: { type: "string", enum: ["file"] },
              machine: nonEmptyStringToolSchema,
              id: nonEmptyStringToolSchema,
              name: nonEmptyStringToolSchema,
              mimeType: nonEmptyStringToolSchema,
              sizeBytes: { type: "number" },
            },
          },
        },
        delivery: { type: "string", enum: [...MESSAGE_DELIVERIES] },
        recall: { type: ["string", "null"] },
        requestId: requestIdToolSchema,
        expectedInputRevision: { type: "number" },
      },
    },
  },
  {
    name: "sessions.draft",
    kind: "verb",
    description:
      "Replace a conversation's durable unsent composer text. Empty text clears it.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "draft"],
      properties: {
        id: nonEmptyStringToolSchema,
        draft: { type: "string", maxLength: CONVERSATION_DRAFT_MAX_BYTES },
      },
    },
  },
  {
    name: "sessions.restart",
    kind: "verb",
    description:
      "Start a conversation over: a fresh conversation on its own program with nothing carried into it, inside the same session — the same id, card, callsign, boards and their comments, working folder, station and grants. The earlier transcript stays readable above a \"Started over\" note. A running turn is stopped first; a resting conversation stands again.",
    input: sessionIdInputSchema,
  },
  {
    name: "sessions.fork",
    kind: "verb",
    description:
      "Fork a conversation before a previous user message and restore that message for editing.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "entryId"],
      properties: {
        id: nonEmptyStringToolSchema,
        entryId: nonEmptyStringToolSchema,
      },
    },
  },
  {
    name: "sessions.abort",
    kind: "verb",
    description: "Abort a conversation's streaming turn.",
    input: sessionIdInputSchema,
  },
  {
    name: "sessions.withdraw",
    kind: "verb",
    description:
      "Take queued messages back before they are delivered: the one whose words are `message`, or every one when `message` is null. ANSWERS {withdrawn: [{message, recall, attachments}]} in the order they would have gone.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "message"],
      properties: {
        id: nonEmptyStringToolSchema,
        message: { type: ["string", "null"] },
      },
    },
  },
  {
    name: "sessions.recall",
    kind: "verb",
    description:
      "Stop a conversation's turn at once, and take back the person's words the program has not answered. It answers as soon as the interrupt is sent, with whether a turn is being stopped and the person's queued messages Tend still held. What the program itself had queued, and the message that started the turn while no text or tool call has followed it (which then leaves the conversation), come back afterwards into the person's draft. Once an answer has begun it is a plain stop. A stop pressed while words are still being delivered stops the turn they start. ANSWERS {stopping, withdrawn: [{message, recall, attachments}]}.",
    input: sessionIdInputSchema,
  },
  {
    name: "sessions.steer",
    kind: "verb",
    description:
      "Speak a waiting message into the running turn now instead of at its end: the one whose words are `message` as the queue shows them, whoever sent it. Refused when no turn is running, when the program cannot take a message mid-turn, or when the message is no longer waiting.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "message"],
      properties: {
        id: nonEmptyStringToolSchema,
        message: nonEmptyStringToolSchema,
      },
    },
  },
  {
    name: "sessions.respond",
    kind: "verb",
    description: "Answer a conversation's pending dialog.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "requestId", "answer"],
      properties: {
        id: nonEmptyStringToolSchema,
        requestId: nonEmptyStringToolSchema,
        answer: { type: "object" },
      },
    },
  },
  {
    name: "sessions.configure",
    kind: "verb",
    description:
      "One setting change on a conversation, by the id the program described: model, effort, permissionMode, compact (value null) or fork (value: a user item's cursor), or a setting of the program's own. A program change may include targetModel.value so the target program admits that exact model before one durable switch.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "setting"],
      properties: {
        id: nonEmptyStringToolSchema,
        setting: nonEmptyStringToolSchema,
        value: { type: ["string", "null"], maxLength: 4096 },
        targetModel: { type: "object", additionalProperties: false, required: ["value"], properties: {
          value: nonEmptyStringToolSchema,
        } },
      },
    },
  },
  {
    name: "board.patch",
    kind: "verb",
    description:
      "Draw on a conversation's board: shapes at positions, applied in order. Tend draws the questions you ask with sessions.ask as the tend-asks page; leave it to Tend. Optional `expectedRevision` (a nonnegative safe integer) commits only when the live board has exactly that revision; zero guards creation before a board exists, and a mismatch refuses the whole patch. New shapes carry kind: rect|ellipse|diamond|text|arrow|line|path|file|html (the key is `kind`, not `type`) and a unique `id`. To put a shape beside, below or right of another shape or a page, call your station's boardPlace (the MCP catalogue lists it as actions.<station>.boardPlace) instead of working out x and y; give x and y here for the first shape on an empty area and for shapes anchored in a page's figure. HTML: {id, kind: html, x, y, w, h, html} embeds a page: a scriptless HTML document with inline CSS and data images (no scripts, external resources, or navigation); positive dimensions, source at most 131072 characters. Tend draws a page as tall as its content at the width you give; h is only its first frame until the person's app stores the drawn height back as h, so never measure pixels and read h as the page's height. A board holds 1 MiB and 2000 shapes and a page 131072 characters; a conversation holds 64 boards whose open boards share 2 MiB, and a station's boards share 16 MiB. At a cap, put the work on one board as pages behind an index page, as the refusal says. A <pre class=\"mermaid\"> holding Mermaid source is drawn as a diagram in place and keeps its id. Every page carries Tend's stylesheet, in the person's light or dark colours, with classes: tend-callout, tend-grid, tend-pair (side by side; a child's data-label, such as Before or After, heads it), tend-figure (with figcaption), tend-chip, tend-table, tend-diagram, tend-meta (quiet metadata) and tend-board (a native drawing region); tend-table is-fixed keeps columns fixed: each cell stays one line ending in an ellipsis, a th or col sizes its column with data-width=\"xs|s|m|l\" (unsized columns share the rest), and a cell's <div class=\"tend-clamp\"> runs to two lines; tend-flow holds tend-lane lanes (an ol with data-label, such as Now or Later, side by side on a wide page) of numbered, joined tend-step items whose children carry data-field=action|why|say|unblocks; a centred 680 px reading column and heading scale are the default, and the column is the page's body, so body{max-width:none} fills a wide page; tend-callout and tend-chip take is-good, is-warn or is-bad. Your own CSS overrides them. HTML participates in moves, resizing and arrow connections. Any drawing shape may carry anchor: {page, element}, naming an HTML shape and an element id without #; coordinates and path points are offsets from that element’s top-left. Arrow point endpoints may each carry their own anchor. Keep stable ids; moves keep their anchor until dropped outside its element, then become free. A <figure class=\"tend-board\" id=\"flow\"><figcaption>…</figcaption></figure> hosts shapes anchored to {page, element: \"flow\"}. Its height is the drawing bounds plus 24 units of margin; leave height unset. It keeps the column width and scrolls sideways on desktop, handing sideways swipe or shift-wheel to board pan at its edge. On a phone the drawing shrinks to fit the column until its smallest label would drop below 10.5 pixels at full size, then scrolls; the person's board zoom still scales it like everything else. Coordinates stay in native page units; leave display scaling to Tend. Tend stores measured placement metadata; authors leave it out. Person-only edit {id: page, element: leaf id, before, after} replaces one leaf label in the page source and requires expectedRevision; it refuses a missing, duplicate, nested or changed label. Person-only mark {id: shape, part: shape|from|to, quote: {selector, text, box?}} adds its anchored selector and quoted text to the same comment batch as edits. The batch carries edited: {selector,before,after} and marked: {shape,selector,text}; drafts wait for the person to Send. Person-only measure {id, part: shape|from|to, anchor, placement: {x,y,scale}, gone} reports guarded bridge measurements, and measure {id, part: height, h} stores a page's drawn height. Keep stable element structure so the person's comments can identify elements by selector and quoted text. The person's comments reach you in Messages as one batch naming each comment's id; read them with board.comments.list, reply with board.comments.reply and close them with board.comments.resolve. Shapes: rect/ellipse/diamond {id, kind, x, y, w, h, text?}, and a rect may carry corners: \"square\" (absent is rounded; a set back to \"round\" removes it) so boxes sharing edges read as one grid, and fill: \"wash\" (absent is no fill; a set back to \"none\" removes it), which washes the box in its colour behind words in that colour while its outline stays ink; text {id, kind, x, y, text, size?, bold?}; arrow {id, kind, from, to, points?, route?, fromHead?, toHead?, dash?, text?}, where optional points are intermediate {x, y} route points for a smooth curved arrow; line {id, kind, from, to, fromHead?, toHead?, dash?, text?}; from/to is a point {x, y} or another shape's id (a line is an arrow without a head); fromHead and toHead are each none|arrow|triangle|diamond|filled-diamond (triangle and diamond hollow) and dash: true dashes the stroke — absent is today's drawing (an arrow's open head at `to`, nothing at `from`, a line bare, the stroke solid), and a set of one back to its default (none, an arrow's arrow, dash: false) removes it; path {id, kind, points: [{x, y}, …]}; file {id, kind, x, y, w, h, source: {machine, root, path}, range?: {from, to}, revision?} names a file as a card — with a `range` (1-based inclusive lines) it points at those lines, without one at the whole file. `revision` is the sha256 the file read as when those lines were taken, so a reader can be told the file has moved on since; give it only beside a range. A card carries no text, no bytes and no link. Existing mermaid blocks remain readable and editable under their current ids, but add, kind-changing replace, and duplicate refuse new opaque Mermaid blocks. Use a station's boardMermaid action for supported native conversion, or draw native shapes directly. Every other shape may carry color: ink|accent|green|amber|brick|muted (a name, never a hex; absent is ink). Any shape may carry group: an id shared by shapes that move, duplicate and delete together under the person's hand (flat, nameless); group in one patch with a set {id, fields: {group}} per member, and ungroup with group: null. Any shape may carry drawnBy: an id naming who drew it, set by a station tool that draws on your board for you so it can find its drawing again. It is a record of who drew a shape, never a lock: the board stays yours, and you may move, edit or remove such a shape like any other — the tool that drew it may draw it back from what it keeps, so change its drawing through that tool. Text size is s|m|l (12/16/24 px; absent is s) and bold is true|false. A box grows to fit its text, so write what you mean and let the box size itself. An arrow between two shapes with no points is routed around the other shapes for you and re-routed whenever they move — give `points` (or `route: \"hand\"`) to route it yourself, `route: \"auto\"` to hand it back. Ops: add {shape, at?} (at = index in the stack, default on top), set {id, fields} (color, size, bold included), replace {shape} (rewrite a shape whole under its id; its link must ride through unchanged), remove {id}, select {ids} (the board records whose hand selected — yours, when you send it), link {id, session} or link {id, to}, unlink {id}, clear, rename {name}, drop (close into history), restore (bring the named board back; it must be the only op). A box (rect, ellipse or diamond) goes to another board with link {id, to: {session, board, shape?}} or {station, board, shape?}: any live board of this person, yours or another conversation's or station's, optionally one shape on it; the person follows it from the box's corner arrow, it grants no one any reach, and a target that is not live refuses, listing the boards there you may read. A page element goes to a board the same way when it carries data-board-link=\"<board>\" and exactly one of data-board-session or data-board-station, optionally data-board-shape; Tend draws the arrow beside it, and the daemon does not check it. A page element carrying data-board-session=\"<session>\" alone opens that session, as a box's link {id, session} does. `board` is the board's id (the `b-…` in the delta's `board <id> \"<name>\"` line), never its name: a patch naming a board the holder does not have refuses, listing the live boards as id (\"name\"). To start a new board, send `create: true` with an id of your choosing; a create naming a board that already exists refuses. A box, page, card or diagram may carry place: {below: id} or {right: id} with gap 0–400 (default 40), naming another such shape: Tend sets its y (below) or x (right) from that shape and keeps it there whenever that shape grows, shrinks or moves, a page's drawn height included; a self, missing or circular place refuses, set {place: null} removes it, and the person dragging the shape ends it. Example: {\"board\": \"plan\", \"create\": true, \"ops\": [{\"op\": \"add\", \"shape\": {\"id\": \"parse\", \"kind\": \"rect\", \"x\": 40, \"y\": 40, \"w\": 160, \"h\": 56, \"text\": \"parse the feed\"}}]}. A board may belong to a station instead of a conversation: {\"station\": \"workspace\", \"board\": \"notes\"} draws the workspace station's own notes board — any session hosted in that station may draw there, and a station board keeps no history (drop deletes it; restore is refused). ANSWERS {anchors?: [{id, element, gone}], cards?: [{id, machine, onThisMachine}], pages?: [{id, removed}], overlaps?: [{id, covers: [{id, w, h}]}]}: overlaps names each shape this patch added or changed that covers others by stored sizes (a page's h is its last measured height or first frame), and when the person's app later stores a page taller so it covers new shapes, Tend mails this conversation once naming them; move what it covers or the page. anchors reports current anchors and anchors freed when their element disappeared; their marks keep the last measured position. pages names each page this patch wrote whose source holds parts the person will not see (scripts, event handlers, links, remote images or fonts, @import), each with what to do instead; fix them in the same page. cards: one entry per file card this patch added or replaced, saying whether it names the machine this conversation is on. A card that does not CANNOT be opened by the person reading the board, whatever is on disk over there — a station may only read its own machine. This reports; it never refuses, and a card naming somewhere else is allowed: a file on another branch or another box is often exactly what a conversation is about. Tend cannot tell you whether a PATH is on disk — check it on the named machine before you point. A station board is not on one machine and answers nothing.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["board", "ops"],
      properties: {
        session: nonEmptyStringToolSchema,
        station: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        create: { type: "boolean" },
        expectedRevision: { type: "number", description: "Nonnegative safe integer; zero means no live board yet." },
        ops: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["op"],
            properties: {
              element: nonEmptyStringToolSchema,
              quote: { type: "object", additionalProperties: false, required: ["selector", "text"], properties: { selector: nonEmptyStringToolSchema, text: { type: "string", maxLength: 300 }, box: { type: "object", additionalProperties: false, required: ["x", "y", "w", "h"], properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } } } },
              before: { type: "string", maxLength: 4000 },
              after: { type: "string", maxLength: 4000 },
              part: { type: "string", enum: ["shape", "from", "to", "height"] },
              h: { type: "number" },
              anchor: { type: "object", additionalProperties: false, required: ["page", "element"], properties: { page: nonEmptyStringToolSchema, element: nonEmptyStringToolSchema } },
              placement: { type: "object", additionalProperties: false, required: ["x", "y", "scale"], properties: { x: { type: "number" }, y: { type: "number" }, scale: { type: "number" } } },
              gone: { type: "boolean" },
              op: {
                type: "string",
                enum: [
                  "edit",
                  "mark",
                  "measure",
                  "add",
                  "set",
                  "replace",
                  "remove",
                  "select",
                  "link",
                  "unlink",
                  "clear",
                  "rename",
                  "drop",
                  "restore",
                ],
              },
              id: nonEmptyStringToolSchema,
              ids: { type: "array", items: nonEmptyStringToolSchema },
              at: { type: "number" },
              shape: {},
              fields: {},
              session: nonEmptyStringToolSchema,
              to: {},
              name: { type: "string", maxLength: 80 },
            },
          },
        },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "board.read",
    kind: "read",
    description:
      "Read a conversation's boards as geometry: {boards: {<id>: {name?, revision, selection?, selectedBy?, shapes}}} — selectedBy is \"user\" or {session}, the hand that made the selection. `board` names one; `since` (a revision) answers a board that has not moved as {revision, unchanged: true} without shapes — the daemon keeps no history, so a moved board comes back whole. `as: \"image\"` with `board` answers {board, revision, width, height, mimeType: \"image/png\", data, pages, standIns?}: a base64 PNG of the drawing, including text, for when the geometry alone is not clear enough. An HTML page that an open Tend app shows whole is drawn as that app captures it; any other page is drawn as its own headings, paragraphs and tables, and a page with no such text as its title and headings. A stamp over each page says which, and `pages` names it too ({<id>: \"captured\" | \"text\" | \"empty\"}). A text page is drawn at its stored w and h and cut with an ellipsis where its text runs past, and the shapes anchored into it stand at their stored placement; when any page is text, `standIns` says so: its content is not the app's rendering, its box and the shapes around it are. A session credential reads its own boards and the boards it is linked on. A previously saved mermaid block comes back with its `source` whole, exactly as stored; the image shows it as a labelled box. New Mermaid input must become native shapes before writing. `station` instead of `session` reads a station's own boards ({\"station\": \"workspace\", \"board\": \"notes\"}); a session hosted in that station reads them all. The answer names its owner: {session} or {station}.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        session: nonEmptyStringToolSchema,
        station: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        since: { type: "number" },
        as: { type: "string", enum: ["image"] },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "board.comments.list",
    kind: "read",
    description:
      `Read the person's comments on a board: {owner, boards: {<id>: {revision, comments: [{id, target: {shape, element?: {selector, text}, at: {x, y}, box?}, author, body, state, revision, createdAt, sentAt, to, resolvedAt?, resolvedBy?, replies?: [{author, body, at}]}]}}}. A comment reaches you in Messages when the person sends a batch; it names the board, the shape, the element's selector and the words it showed, and the comment's id. \`state\` is open (the default: sent and not yet resolved), resolved, or all; resolved and all also read the older resolved comments the board moved to its comment history, oldest first. The board's \`revision\` is the drawing now; a comment's own \`revision\` is the drawing it was made on — when they differ, read the shape again before acting. \`board\` names one; absent reads every board you may read. Scoped like board.read: a session reads its own boards and the boards it is linked on; {"station": "workspace", "board": "notes"} reads a station's board. Reply with board.comments.reply and close with board.comments.resolve, by id.`,
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        session: nonEmptyStringToolSchema,
        station: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        state: { type: "string", enum: ["open", "resolved", "all"] },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "board.comments.reply",
    kind: "verb",
    description:
      `Reply under one of the person's sent comments, in your own hand: {session?, station?, board, comment, body}. The reply appears threaded under the comment's pin for the person at once — say what you changed, and at which revision. body is at most ${BOARD_COMMENT_MAX_CHARS} characters; a thread holds at most ${BOARD_COMMENT_MAX_REPLIES} replies. Scoped like board.patch.`,
    input: {
      type: "object",
      additionalProperties: false,
      required: ["board", "comment", "body"],
      properties: {
        session: nonEmptyStringToolSchema,
        station: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        comment: nonEmptyStringToolSchema,
        body: { type: "string", minLength: 1, maxLength: BOARD_COMMENT_MAX_CHARS },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "board.comments.resolve",
    kind: "verb",
    description:
      "Mark one of the person's sent comments resolved once it is addressed — or, with resolved: false, open it again: {session?, station?, board, comment, resolved?}. A resolved comment stays on the board behind the person's filter. Scoped like board.patch.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["board", "comment"],
      properties: {
        session: nonEmptyStringToolSchema,
        station: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        comment: nonEmptyStringToolSchema,
        resolved: { type: "boolean" },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "board.comments.clearResolved",
    kind: "verb",
    description:
      "Move every resolved comment on a board to its comment history at once: {session?, station?, board}. Open comments and drafts stay; with none resolved it changes nothing. The moved comments are still read by board.comments.list with state resolved or all. Scoped like board.patch.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["board"],
      properties: {
        session: nonEmptyStringToolSchema,
        station: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
      },
    },
    agent: { omit: [] },
  },
  {
    name: "board.comments.draft",
    kind: "verb",
    description:
      `The person's hand only: start a draft comment — {session|station, board, id, target: {shape, element?: {selector, text}, at: {x, y}, box?: {x, y, w, h}}, body} — or rewrite a draft's words: {session|station, board, comment, body}. \`element\` picks one element inside an HTML shape by a selector and the words it showed; \`at\` is the board point pressed, and \`box\` the shape as the pressing hand painted it — the point keeps its place on the shape as committed, so a press during a move still in flight lands where it was aimed. A draft is the person's own until it is sent: it syncs to every device the person holds and no other read shows it. Body at most ${BOARD_COMMENT_MAX_CHARS} characters. A new draft's \`id\` is required and the client's choice, so a retry finds the draft it already made: letters, digits, _ and -, at most ${BOARD_COMMENT_MAX_ID_CHARS} characters, unique on the board. ANSWERS {comment}: the draft's id.`,
    input: {
      type: "object",
      additionalProperties: false,
      required: ["board"],
      properties: {
        session: nonEmptyStringToolSchema,
        station: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        id: { type: "string", minLength: 1, maxLength: BOARD_COMMENT_MAX_ID_CHARS },
        comment: nonEmptyStringToolSchema,
        target: {
          type: "object",
          additionalProperties: false,
          required: ["shape", "at"],
          properties: {
            shape: nonEmptyStringToolSchema,
            element: {
              type: "object",
              additionalProperties: false,
              required: ["selector", "text"],
              properties: {
                selector: { type: "string", minLength: 1, maxLength: BOARD_COMMENT_MAX_SELECTOR_CHARS },
                text: { type: "string", maxLength: BOARD_COMMENT_MAX_QUOTE_CHARS },
                box: boxToolSchema,
              },
            },
            at: pointToolSchema,
            box: boxToolSchema,
          },
        },
        body: { type: "string", minLength: 1, maxLength: BOARD_COMMENT_MAX_CHARS },
      },
    },
  },
  {
    name: "board.comments.send",
    kind: "verb",
    description:
      "The person's hand only: send drafts and mark them sent in the same commit — every draft on the board, or the ids in `comments`: {session|station, board, to, comments?}. They go to `to`, a session that may draw on the board: its owner, a session linked on it, or — for a station's board — a session hosted in that station. The recipient gets ONE message of at most 16 KiB; when it cannot be reached the drafts stay drafts, named in `kept`. ANSWERS {sent: [ids], kept: [{to, comments, detail}]}.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["board", "to"],
      properties: {
        session: nonEmptyStringToolSchema,
        station: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        to: nonEmptyStringToolSchema,
        comments: { type: "array", items: nonEmptyStringToolSchema, maxItems: BOARD_COMMENTS_MAX_PER_SEND },
      },
    },
  },
  {
    name: "board.comments.delete",
    kind: "verb",
    description:
      "The person's hand only: delete one comment — a draft, or a sent comment with its thread: {session|station, board, comment}.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["board", "comment"],
      properties: {
        session: nonEmptyStringToolSchema,
        station: nonEmptyStringToolSchema,
        board: nonEmptyStringToolSchema,
        comment: nonEmptyStringToolSchema,
      },
    },
  },
  {
    name: "sessions.transcript",
    kind: "read",
    description:
      "Read a bounded conversation page: epoch, revision, current state, items and page cursors. Omit read or use recent for the newest turns. Use older/newer with the page's corresponding cursor to continue history. A message with page.entries[].content is a preview; read content with its contentId and successive byte offsets for the exact original JSON. No read returns the entire conversation implicitly. A session reads, by id or callsign, only a session that shares a ref with it: one sessions.peers lists.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: nonEmptyStringToolSchema,
        read: { type: "string", enum: TRANSCRIPT_READS },
        cursor: { ...nonEmptyStringToolSchema, description: "Required only for older or newer; use the opaque page cursor unchanged." },
        contentId: { ...nonEmptyStringToolSchema, description: "Required only for content; use the reference from the page unchanged." },
        offset: { type: "number", description: "Nonnegative integer byte offset, only for content. Omit for the first segment." },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "sessions.identity",
    kind: "read",
    description:
      "Read one of your own sessions' identity as it stands: displayName, subtitle (null when it has none), refs, and the identityRevision a sessions.rename of it names.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
    user: false,
  },
  {
    name: "sessions.peers",
    kind: "read",
    description:
      "List the sessions on this daemon that carry a ref: the same kind and id. Ask with a ref you carry yourself; any other is refused. Answers every such session but you, wherever it stands — archived ones included, with archived: true — with its id, callsign, name, refs, station and glance (status, statusLine, question). Answers you, too: your own sessionId and callsign, so you can tell a name you see from yourself. Reach one with sessions.send by its callsign; read what it did with sessions.transcript.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["ref"],
      properties: {
        ref: {
          type: "object",
          additionalProperties: false,
          required: ["kind", "id"],
          properties: {
            kind: sessionRefToolSchema.properties.kind,
            id: sessionRefToolSchema.properties.id,
          },
        },
      },
    },
    agent: { omit: [] },
    user: false,
  },
  {
    name: "sessions.mailAmong",
    kind: "read",
    description:
      `Read the mail the sessions carrying a ref sent one another: the sessions sessions.peers lists for it, you among them. Ask with a ref you carry yourself; any other is refused. A message counts when its sender, or the agent that pressed the station action that sent it, and its recipient both carry the ref; mail from or to anyone else is left out. Answers the newest limit messages (1 to ${MAIL_MAX_PAGE}) before the cursor in before, or the newest when before is null, oldest first — each with id, at, from and to ({id, callsign}), delivery, body, tags, via, spoken, and revision, its number in the recipient's mailbox — and older, the cursor for the page before, null at the oldest message kept. A mailbox keeps its newest delivered messages, so the oldest mail falls away.`,
    input: {
      type: "object",
      additionalProperties: false,
      required: ["ref", "before", "limit"],
      properties: {
        ref: {
          type: "object",
          additionalProperties: false,
          required: ["kind", "id"],
          properties: {
            kind: sessionRefToolSchema.properties.kind,
            id: sessionRefToolSchema.properties.id,
          },
        },
        before: { type: ["string", "null"], minLength: 1, maxLength: 4096 },
        limit: { type: "number" },
      },
    },
    agent: { omit: [] },
    user: false,
  },
  {
    name: "sessions.agentInfo",
    kind: "read",
    description:
      "Read a conversation agent's palette: commands, models, thinking levels, stats. Name program to read only that offered program's cached or existing live model catalog without starting a child; an unavailable target is reported explicitly.",
    input: { type: "object", additionalProperties: false, required: ["id"], properties: {
      id: nonEmptyStringToolSchema,
      program: nonEmptyStringToolSchema,
    } },
  },
  {
    name: "sessions.programs",
    kind: "read",
    description:
      "Read every program the session's owning station offers, each with whether its executable is present, and the program the record currently runs. Availability is executable presence alone.",
    input: sessionIdInputSchema,
  },
  {
    name: "sessions.landing",
    kind: "read",
    description:
      "Read where a conversation spawned in a station on this program would start: the same program, or — while its account is spent — the fallback ladder's next rung, with the agent it came from, until when and in which window, and every rung it skipped in order with its account, model and the window that kept it out (signed_out among them). A fallback onto another credential of the same program keeps the model and thinking level asked for; when that credential cannot run the model, the answer wears the rung's model and modelChanged says why. Nothing is started.",
    input: { type: "object", additionalProperties: false, required: ["stationId", "program"], properties: {
      stationId: stationIdToolSchema,
      program: nonEmptyStringToolSchema,
      model: conversationSpawnProperties.model,
      thinkingLevel: conversationSpawnProperties.thinkingLevel,
      account: conversationSpawnProperties.account,
    } },
  },
  {
    name: "sessions.messages",
    kind: "read",
    description:
      "Read a page of coordination messages in revision order, each saying whether the recipient's program has been handed it (spoken). A session credential reads only its own mailbox.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        id: nonEmptyStringToolSchema,
        afterRevision: { type: "number" },
        limit: { type: "number" },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "sessions.await",
    kind: "read",
    description:
      "Park until a coordination message arrives past a revision, a session reaches a lifecycle state (\"running\": its conversation's turn runs), or the wait times out.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        message: {
          type: "object",
          additionalProperties: false,
          required: ["afterRevision"],
          properties: { afterRevision: { type: "number" } },
        },
        session: {
          type: "object",
          additionalProperties: false,
          required: ["id", "until"],
          properties: {
            id: nonEmptyStringToolSchema,
            until: { type: "string", enum: ["resting", "alive", "gone", "running"] },
          },
        },
        timeoutMs: { type: "number" },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "stations.models",
    kind: "read",
    description: "Read one offered program's cached public models for a station, including exact setting values and catalog age, even before its first session. A session credential can read only its own station.",
    input: { type: "object", additionalProperties: false, required: ["stationId", "program"], properties: {
      stationId: stationIdToolSchema,
      program: nonEmptyStringToolSchema,
    } },
    agent: { omit: [] },
  },
  {
    name: "stations.ladder",
    kind: "read",
    description: "Read the agent ladder that serves a station, after its fence and price gate: each rung's program, account and model in walking order, and, for a rung that is spent right now, the window that keeps it out, until when, and the provider's words for it. Answers null when no ladder serves the station. A station reads only its own.",
    input: { type: "object", additionalProperties: false, required: ["stationId"], properties: {
      stationId: stationIdToolSchema,
    } },
    agent: { omit: [] },
  },
  {
    name: "stations.source",
    kind: "read",
    description: "Read a running station's published source: the digest a replacement must name as expectedSourceDigest, the destination name, and the manifest of files it covers — with files: true, every file's bytes too. Refuses with the reason when the source is not publishable.",
    input: {
      type: "object", additionalProperties: false,
      required: ["stationId"],
      properties: {
        stationId: stationIdToolSchema,
        files: { type: "boolean" },
      },
    },
  },
  {
    name: "stations.history",
    kind: "read",
    description: "Read a station's change log, newest first: one entry per in-place change with when, who (the session, the user), the digests it moved between, the files added/changed/removed, and the commit message the change carried.",
    input: {
      type: "object", additionalProperties: false,
      required: ["stationId"],
      properties: {
        stationId: stationIdToolSchema,
        limit: { type: "number" },
      },
    },
  },
  {
    name: "stations.health",
    kind: "read",
    description: "Read every station this daemon and each machine it reaches host: {hosts: [{machine, local, stations: [{stationId, title, destinationName, activation: {fingerprint} | null, conditions: [{kind, detail}], stack: [frame]}]}], unreachable}. destinationName is the station's directory under the stations root; activation is the version it runs, null when it runs none; conditions are the frames it wears, such as loop-failing or reload-failing; stack is the first frames of what its code threw while such a frame stands, each naming the station's file as <destinationName>/<path>:<line>:<column>, and empty otherwise.",
    input: { type: "object", additionalProperties: false, required: [], properties: {} },
  },
  {
    name: "stations.load",
    kind: "verb",
    description: "Publish a station source directory under an explicit destination name and activate its declared machine. Remote source requires source.expectedManifest describing the intended bytes. Replacement requires the expected canonical station ID and source digest, and a change message: a commit subject (imperative, at most 72 characters) and a body saying what changed, why, and what was tested. With operation.carried { slot, path } a replace lands one listed subtree of that station's carried tree in the slot's from on the owner instead of the station's source: expectedSourceDigest is that subtree's carry digest, and expectedManifest files name their executable bit. Reuse requestId for recovery.",
    input: {
      type: "object", additionalProperties: false,
      required: ["requestId", "source", "destinationName", "operation"],
      properties: {
        change: { type: "object", additionalProperties: false, required: ["subject"], properties: {
          subject: { type: "string", minLength: 1, maxLength: 72 },
          body: { type: "string", maxLength: 4096 },
        } },
        requestId: requestIdToolSchema,
        source: { type: "object", additionalProperties: false, required: ["machine", "directory"], properties: {
          machine: { type: "string", minLength: 1, maxLength: 512 }, directory: pathToolSchema,
          expectedManifest: { type: "object", additionalProperties: false, required: ["version", "files"], properties: {
            version: { type: "number", enum: [1] },
            files: { type: "array", items: { type: "object", additionalProperties: false, required: ["path", "byteLength", "sha256"], properties: {
              path: pathToolSchema, byteLength: { type: "number" }, sha256: sha256ToolSchema, executable: { type: "boolean" },
            } } },
          } },
        } },
        destinationName: { type: "string", minLength: 1, maxLength: 255, pattern: "^[A-Za-z0-9_-][A-Za-z0-9_.-]*$" },
        operation: { type: "object", additionalProperties: false, required: ["kind"], properties: {
          kind: { type: "string", enum: ["create", "replace"] },
          expectedStationId: stationIdToolSchema,
          expectedSourceDigest: sha256ToolSchema,
          carried: { type: "object", additionalProperties: false, required: ["slot", "path"], properties: {
            slot: { type: "string", pattern: CARRY_SLOT.source },
            path: pathToolSchema,
          } },
        } },
      },
    },
  },
  {
    name: "requests.open",
    kind: "verb",
    description:
      "Open a durable request to a station on this daemon: `to` names the station, `kind` is a label the receiver agrees on, and `input` is JSON of at most 16 KiB the receiver decodes. The sender is stamped from your credential. Answers {id}; opening the same `id` again with the same `to`, `kind` and `input` answers the request that already stands, and with anything else is refused. The receiver settles it; read the outcome with requests.list.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["to", "kind", "input"],
      properties: {
        to: { ...stationIdToolSchema, description: "A station id on this daemon." },
        kind: {
          type: "string",
          pattern: REQUEST_KIND_PATTERN.source,
          description: "One lowercase word of letters, digits and dashes, at most 64 characters.",
        },
        input: {},
        id: requestIdToolSchema,
      },
    },
    agent: { omit: [] },
  },
  {
    name: "requests.progress",
    kind: "verb",
    description:
      "Update or clear the progress note on a pending request addressed to the station that holds you. Set `note` to one line of text, or `null` to clear it. The note is readable on the pending outcome by the sender and receiver through requests.list.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "note"],
      properties: {
        id: requestIdToolSchema,
        note: { type: ["string", "null"], minLength: 1, maxLength: REQUEST_PROGRESS_MAX_LENGTH },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "requests.settle",
    kind: "verb",
    description:
      "Answer a pending request addressed to the station that holds you, once: `result` (JSON of at most 16 KiB) or `refusal` (one line saying why not) — exactly one of the two. The outcome records that you answered it. The person may refuse a request addressed to any station. `stationId`, when given, names the station the request was read among — addressed to it or opened by it: the call goes to the machine that holds that station, and a request that is neither is refused.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: requestIdToolSchema,
        stationId: stationIdToolSchema,
        result: {},
        refusal: { type: "string", minLength: 1, maxLength: REQUEST_REFUSAL_MAX_LENGTH },
      },
    },
    agent: { omit: [] },
  },
  {
    name: "requests.forget",
    kind: "verb",
    description:
      "Drop a request you opened once it is settled or refused. Forgetting an id that stands nowhere is fine. The person may drop any request, pending or not.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: requestIdToolSchema },
    },
    agent: { omit: [] },
  },
  {
    name: "requests.list",
    kind: "read",
    description:
      "Read whole requests, input and outcome included, oldest first: those addressed to or opened by `stationId`, or the one named by `id`. A session reads the requests of the station that holds it and the ones it opened.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        stationId: stationIdToolSchema,
        id: requestIdToolSchema,
      },
    },
    agent: { omit: [] },
  },
  {
    name: "grants.mint",
    kind: "verb",
    user: false,
    description:
      "Mint an exact, revocable grant for one session. `for: session` grants ordinary agent tools/actions; `for: user` delegates an opted-in user action. `review: issuer` has the issuing station's grantReview judge every call admitted under the grant before it runs. The daemon derives the issuer from the authenticated station and verifies that the session belongs to it. This trusted-station verb is never available to agents.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["sessionId", "for", "resources", "operations", "epoch"],
      properties: {
        sessionId: nonEmptyStringToolSchema,
        for: { type: "string", enum: ["user", "session"] },
        resources: grantLabelsToolSchema,
        operations: grantLabelsToolSchema,
        epoch: { type: "string", minLength: 1, maxLength: 128 },
        review: { type: "string", enum: ["issuer"] },
      },
    },
  },
  {
    name: "grants.revoke",
    kind: "verb",
    user: false,
    description:
      "Revoke an issued grant by id, or close a session epoch even if the mint result was lost. A closed epoch cannot be minted later. The issuer is the authenticated station; agents never receive this verb.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: { id: requestIdToolSchema, sessionId: nonEmptyStringToolSchema, epoch: { type: "string", minLength: 1, maxLength: 128 } },
    },
  },
  {
    name: "grants.calls",
    kind: "read",
    user: false,
    description: "Read bounded, redacted daemon journal entries for grants issued by this trusted station, including revoked grants. Never available as an agent tool.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        after: requestIdToolSchema,
        limit: { type: "number" },
      },
    },
  },
  {
    name: "permissions.checks",
    kind: "read",
    description: "Read the calls this daemon's permission gate judged, newest first: each one's door, tool, subject, verdict (allowed, refused, or unavailable: the checker could not answer or did not judge the call, which never counts as a refusal), reason and who decided (the checker, a repeat, the person's allow-once, the person having turned this machine's checks off, or no checker, for a saved program's call on a session none gates). `sessionId` narrows to one session. Never available as an agent tool.",
    input: {
      type: "object",
      additionalProperties: false,
      required: [],
      properties: {
        sessionId: nonEmptyStringToolSchema,
        limit: { type: "number" },
      },
    },
  },
  {
    name: "permissions.allowOnce",
    kind: "verb",
    description: "Let one refused call run once more, exactly as it was made, without asking the checker; the agent hears that it may make the call once more. Takes a refused check's id from permissions.checks. Never available as an agent tool.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["checkId"],
      properties: { checkId: nonEmptyStringToolSchema },
    },
  },
  {
    name: "permissions.judgeCommand",
    kind: "verb",
    user: false,
    description: "Judge a command a station runs on behalf of one of its own sessions as that session's own shell call, at its program's door, before running it: {verdict, reason}; an allowed answer also says whether it is `standing`: true for the checker's own verdict, which the gate keeps for the same session, command and cwd until that session's gate policy changes or a refusal is recorded for it, so asking again answers at once; false for a one-time pass (an allow once or a late allow) or a program no checker gates, so the next run is judged again. Ask before every run; never keep a verdict yourself. Only `allowed` may run; a program no checker gates answers allowed. Trusted station code only; never available as an agent tool.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["sessionId", "argv", "cwd"],
      properties: {
        sessionId: nonEmptyStringToolSchema,
        argv: { type: "array", minItems: 1, items: { type: "string" } },
        cwd: { type: ["string", "null"], minLength: 1 },
      },
    },
  },
  {
    name: "stations.types",
    kind: "read",
    description: "Read where this daemon installs the station types that editors and setup scripts type-check station code against, and the build that runs: {directory, tsconfig, build}. The directory's .installed-by names the build that installed them; on start the daemon brings them to its own build. Only the daemon on the computer that runs the Tend app has them; a remote machine's daemon refuses.",
    input: { type: "object", additionalProperties: false, required: [], properties: {} },
    agent: { omit: [] },
  },
  {
    name: "updates.status",
    kind: "read",
    description: "Read Tend's update state as the one line the Tend app shows on the board and in Settings, such as `alpha.86 ready`, `alpha.86 waits: 1 conversation` or `alpha.85 is running`: {line}. A ready build installs with updates.install (`tend update install`); one that waits switches now with updates.switch (`tend update switch`). Only the daemon on the computer that runs the Tend app knows it; a remote machine's daemon refuses.",
    input: { type: "object", additionalProperties: false, required: [], properties: {} },
    agent: { omit: [] },
  },
  {
    name: "updates.install",
    kind: "verb",
    description: "Ask the Tend app to install the build that is ready, as its Install press does: it waits until conversations are idle, then switches. Pass `build` to install only that build id. Answers the app's update state {phase, currentVersion, version, staged, waiting, message}. Refuses when no app is attached to this daemon or nothing is ready. A session reaches it only with a grant.",
    input: { type: "object", additionalProperties: false, required: [], properties: { build: nonEmptyStringToolSchema } },
    agent: { omit: [] },
  },
  {
    name: "updates.switch",
    kind: "verb",
    description: "Ask the Tend app to switch now to the build that waits for idle conversations, as its Switch now press does; the conversations it waited for are cut off. Pass `build` to switch only to that build id. Answers the app's update state {phase, currentVersion, version, staged, waiting, message}. A session reaches it only with a grant.",
    input: { type: "object", additionalProperties: false, required: [], properties: { build: nonEmptyStringToolSchema } },
    agent: { omit: [] },
  },
  {
    name: "reports.file",
    kind: "verb",
    description: "Report a problem with Tend itself: a refusal that looks wrong, a press or verb that did nothing, an error Tend raised, Tend misbehaving. Say what you tried, what happened and what you expected; put any log lines or output you saw in `evidence` ([] when none). Tend attaches your session, station, program, model, build and your latest calls with its answers, and folds your report into one of the same refusal or failure. Answers {machine, number, title, joined}: `joined` counts the other reports it joined.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["title", "tried", "happened", "expected", "evidence"],
      properties: {
        title: { type: "string", minLength: 1, maxLength: 200, description: "One line naming the problem." },
        tried: { type: "string", minLength: 1, maxLength: 4000 },
        happened: { type: "string", minLength: 1, maxLength: 4000 },
        expected: { type: "string", minLength: 1, maxLength: 4000 },
        evidence: { type: "array", maxItems: 50, items: { type: "string", maxLength: 2000 } },
      },
    },
    agent: { omit: [] },
    user: false,
  },
  {
    name: "files.give",
    kind: "verb",
    description: "Give the person a file you made (a sheet, a csv, a screenshot, a video): it downloads to the computer running their Tend app by itself, into ~/Downloads/Tend/<your callsign>/, with a progress bar in your chat and in your session's Downloads list. `path` is the file's absolute path on your machine; `label` is an optional line saying what it is. The file must be a regular, readable file of at most 1 GB; zip a folder first. Tend copies it at once, so editing or removing the original afterwards changes nothing. Answers {id, name, bytes}. Never ask the person to scp a file.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["path"],
      properties: {
        path: { type: "string", minLength: 1, maxLength: 4096, description: "The file's absolute path on your machine." },
        label: { type: "string", maxLength: 200, description: "One line saying what the file is." },
      },
    },
    agent: { omit: [] },
    user: false,
  },
  {
    name: "reports.list",
    kind: "read",
    description: "Read every report of a problem with Tend that this daemon and each machine it reaches hold: {hosts: [{machine, local, reports}], unreachable}. With `since` ({machine: revision}), each machine answers only reports whose revision is newer, and its `newest` revision. A session reaches it only with a grant.",
    input: { type: "object", additionalProperties: false, required: [], properties: {
      since: { type: "object", additionalProperties: { type: "number", description: "Nonnegative safe integer: the newest revision of that machine already read." } },
    } },
    agent: { omit: [] },
  },
  {
    name: "code.save",
    kind: "verb",
    description: "Keep a piece of code in your session under a name, to run again with new arguments through code.run. `kind` is program (a source `async (tools, args) => { … }`), render or check. Only a program runs; render and check records are kept for a later lock. A name keeps the kind it was first saved with. `args` describes the arguments it takes. Saving a name again replaces its source and bumps its revision. It goes when your session is archived, and no other session reads it. Answers {name, kind, sha256, revision, savedBy: {session, callsign}, savedAt}.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["name", "kind", "source"],
      properties: {
        name: savedCodeNameToolSchema,
        kind: { type: "string", enum: SAVED_CODE_KINDS },
        source: nonEmptyStringToolSchema,
        args: { type: "object" },
      },
    },
    agent: { omit: [] },
    user: false,
  },
  {
    name: "code.list",
    kind: "read",
    description: "Read the code your session saved, without sources: {code: [{name, kind, sha256, revision, savedBy: {session, callsign}, savedAt, runs?}]}. A program that ran carries runs: {count, recent} with its revision's last 20 runs, each {at, ms, ok, error?}.",
    input: { type: "object", additionalProperties: false, required: [], properties: {} },
    agent: { omit: [] },
    user: false,
  },
  {
    name: "code.get",
    kind: "read",
    description: "Read one piece of code your session saved, by name: {name, kind, source, args?, sha256, revision, savedBy: {session, callsign}, savedAt, runs?}.",
    input: { type: "object", additionalProperties: false, required: ["name"], properties: { name: savedCodeNameToolSchema } },
    agent: { omit: [] },
    user: false,
  },
  {
    name: "code.remove",
    kind: "verb",
    description: "Forget one piece of code your session saved, by name.",
    input: { type: "object", additionalProperties: false, required: ["name"], properties: { name: savedCodeNameToolSchema } },
    agent: { omit: [] },
    user: false,
  },
  {
    name: "code.run",
    kind: "verb",
    description: "Run a program your session saved, by name, with `args`, in Tend's isolate. Its `tools.board_read(input)`, `tools.mcp__tend__board_read(input)` or `tool(\"board.read\", input)` calls a Tend tool as your session, judged exactly as your own call: by your checker where one gates your program, and always by your Tend grants, so a program adds no reach. Each call resolves {result, isError, text}: a refusal is `isError` with its words in `text`, and the program goes on. It reaches only Tend's tools, never your program's own. Your session runs one program at a time. Answers {result, log: [{tool, isError}], ms}; a program that throws, runs past a minute or answers more than 64 KiB is refused, saying why. A run is cut after 128 calls to Tend. Its minute includes the time your calls wait to be judged, and a checker's verdict can take up to 45 s.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["name"],
      properties: { name: savedCodeNameToolSchema, args: { type: "object" } },
    },
    agent: { omit: [] },
    user: false,
  },
  {
    name: "logs.groups",
    kind: "read",
    description: "Read the trouble in this daemon's log and each reachable machine's — error lines, actions that threw, git exiting 128, stalled answers — folded into groups: {hosts: [{machine, local, groups}], unreachable}. A group is one message and one reason (its detail's first line); its count spans every session, report, PR or machine its lines named, listed latest first as subjects: [{id, count, firstAt, lastAt}] with moreSubjects counting the rest, so the group's count is never one subject's count. A session reaches it only with a grant.",
    input: { type: "object", additionalProperties: false, required: [], properties: {} },
    agent: { omit: [] },
  },
  {
    name: "memory.machines",
    kind: "read",
    description: "Read the memory of this machine and each machine it reaches: {hosts: [{machine, local, memory: {totalBytes, availableBytes, floorBytes, floor, waiting, reservedBytes, cpuPressurePercent, cpuLimitPercent}}], unreachable}. An agent or a database waits to start while starting it would leave less than floorBytes available after reservedBytes, the memory held for admitted starts that are not running yet (null from an older daemon). An automatic start also waits while cpuPressurePercent, the share of the last minute some task waited for a CPU, is over cpuLimitPercent (each null where the machine does not say or from an older daemon).",
    input: { type: "object", additionalProperties: false, required: [], properties: {} },
  },
] as const satisfies readonly TendToolDefinition[]

type DefinedTendEntry = (typeof TEND_TOOL_DEFINITIONS)[number]

type CataloguedKinds = { [Entry in DefinedTendEntry as Entry["name"]]: Entry["kind"] }

const catalogueMatchesInterface: CataloguedKinds extends Record<TendVerbName, "verb"> &
  Record<TendReadName, "read">
  ? true
  : never = true
void catalogueMatchesInterface

/** A pre-rename `contexts.*` call still reaches the station tool it became;
 *  a `contexts.*` name with no station tool is left as the caller wrote it. */
export const stationToolNameFor = (name: string): string => {
  const stationName = name.replace(/^contexts\./, "stations.")
  return TEND_TOOL_DEFINITIONS.some(
    (definition) => definition.name === stationName,
  )
    ? stationName
    : name
}

/** Project targets implied by the caller without maintaining another shape. */
export const tendToolInputSchema = (
  name: TendToolName,
  omit: readonly string[] = [],
): TendToolDefinition["input"] => {
  const definition = TEND_TOOL_DEFINITIONS.find(
    (candidate) => candidate.name === name,
  )!
  if (omit.length === 0) return definition.input
  const omitted = new Set(omit)
  return {
    ...definition.input,
    required: (definition.input.required ?? []).filter(
      (key) => !omitted.has(key),
    ),
    properties: Object.fromEntries(
      Object.entries(definition.input.properties ?? {}).filter(
        ([key]) => !omitted.has(key),
      ),
    ),
  }
}

const isSafeIntegerAtLeast = (value: unknown, least: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= least

const TRANSCRIPT_FIELDS_BY_READ: Record<TranscriptRead, readonly string[]> = {
  recent: ["id", "read"],
  older: ["id", "read", "cursor"],
  newer: ["id", "read", "cursor"],
  content: ["id", "read", "contentId", "offset"],
}

const expectStationLoadInput = (decoded: Record<string, unknown>): void => {
  const source = decoded.source as Record<string, unknown>
  if (source.machine !== "local" && source.expectedManifest === undefined) throw new Error("Remote station source requires source.expectedManifest describing the intended bytes.")
  const operation = decoded.operation as Record<string, unknown>
  const carried = Object.hasOwn(operation, "carried")
  if (carried && operation.kind !== "replace") throw new Error("Only a replace lands in a carried tree; a creation names no carried slot.")
  const change = decoded.change as StationChangeMessage | undefined
  if (operation.kind === "replace" && (change === undefined || change.subject.trim().length === 0)) {
    throw new Error("A station replacement carries a change message: a subject of 1–72 characters saying what the change does, and a body saying why and what was tested.")
  }
  if (change !== undefined && /[\r\n]/.test(change.subject)) throw new Error("A change subject is one line of at most 72 characters; the why goes in the body.")
  if (change !== undefined && change.body !== undefined && new TextEncoder().encode(change.body).byteLength > 4096) throw new Error("A change body is at most 4096 bytes.")
  if (operation.kind === "create" && change !== undefined) throw new Error("A station creation carries no change message.")
  if (carried) expectCarriedSubtree((operation.carried as { path: string }).path)
  const manifest = source.expectedManifest as { files: readonly Record<string, unknown>[] } | undefined
  if (manifest !== undefined && manifest.files.some(file => Object.hasOwn(file, "executable") !== carried)) {
    throw new Error(carried
      ? "A carried replace's expectedManifest names every file's executable bit."
      : "Only a carried replace's expectedManifest names executable bits.")
  }
}

const expectCarriedSubtree = (path: string): void => {
  const parts = path.split("/")
  if (parts.some(part => part.length === 0 || part === "." || part === ".." || part.includes("\\") || /[\u0000-\u001f\u007f]/.test(part))) {
    throw new Error(`A carried path names a subtree under the slot's from, relative and without . or .. — got ${JSON.stringify(path)}.`)
  }
}

const expectStationHistoryInput = (decoded: Record<string, unknown>): void => {
  if (decoded.limit !== undefined && !isSafeIntegerAtLeast(decoded.limit, 1)) {
    throw new Error("A history limit is a positive integer.")
  }
}

const expectRequestSettleInput = (decoded: Record<string, unknown>): void => {
  if (Object.hasOwn(decoded, "result") === Object.hasOwn(decoded, "refusal")) {
    throw new Error("requests.settle takes exactly one of result or refusal.")
  }
  if (typeof decoded.refusal === "string" && (LINE_BREAK.test(decoded.refusal) || decoded.refusal.trim().length === 0)) {
    throw new Error(`A refusal is one line of at most ${REQUEST_REFUSAL_MAX_LENGTH} characters.`)
  }
}

const expectRequestProgressInput = (decoded: Record<string, unknown>): void => {
  if (decoded.note !== null && !isRequestProgressNote(decoded.note)) {
    throw new Error(`A request progress note is one non-empty line of at most ${REQUEST_PROGRESS_MAX_LENGTH} characters, or null to clear it.`)
  }
}

const expectGrantMintInput = (decoded: Record<string, unknown>): void => {
  for (const field of ["resources", "operations"] as const) {
    const labels = decoded[field]
    if (!Array.isArray(labels) || labels.length < 1 || labels.length > 128) {
      throw new Error(`grants.mint ${field} must contain 1–128 exact identifiers.`)
    }
    if (labels.some((label) => typeof label !== "string" || label.length < 1 || label.length > 128)) {
      throw new Error(`Each grants.mint ${field} identifier must contain 1–128 characters.`)
    }
  }
  if (typeof decoded.epoch !== "string" || decoded.epoch.length < 1 || decoded.epoch.length > 128) {
    throw new Error("grants.mint epoch must contain 1–128 characters.")
  }
}

const expectGrantRevokeInput = (decoded: Record<string, unknown>): void => {
  const byId = Object.keys(decoded).length === 1 && Object.hasOwn(decoded, "id")
  const byEpoch = Object.keys(decoded).length === 2 && Object.hasOwn(decoded, "sessionId") && Object.hasOwn(decoded, "epoch")
  if (!byId && !byEpoch) {
    throw new Error("grants.revoke takes either an id or a sessionId and epoch.")
  }
}

const expectMailAmongInput = (decoded: Record<string, unknown>): void => {
  if (!isSafeIntegerAtLeast(decoded.limit, 1) || (decoded.limit as number) > MAIL_MAX_PAGE) {
    throw new Error(`A mail page holds 1 to ${MAIL_MAX_PAGE} messages.`)
  }
}

const expectTranscriptReadInput = (decoded: Record<string, unknown>): void => {
  const mode = decoded.read === undefined ? "recent" : (decoded.read as TranscriptRead)
  const allowed = TRANSCRIPT_FIELDS_BY_READ[mode]
  if (Object.keys(decoded).some(key => !allowed.includes(key))) throw new Error("The transcript read combines incompatible page and content fields.")
  if ((mode === "older" || mode === "newer") && typeof decoded.cursor !== "string") throw new Error("An older/newer transcript read requires its page cursor.")
  if (mode === "content" && typeof decoded.contentId !== "string") throw new Error("A content read requires its contentId.")
  if (decoded.offset !== undefined && !isSafeIntegerAtLeast(decoded.offset, 0)) throw new Error("A content offset must be a nonnegative safe integer.")
  if (typeof decoded.cursor === "string" && decoded.cursor.length > 4096) throw new Error("The transcript cursor is too large.")
  if (typeof decoded.contentId === "string" && decoded.contentId.length > 4096) throw new Error("The transcript content reference is too large.")
}

/** Decode any built-in call from the adjacent advertised contract. */
export const decodeTendToolInput = (
  name: TendToolName,
  input: unknown,
  omit: readonly string[] = [],
): Record<string, unknown> => {
  const decoded = decodeToolInput(tendToolInputSchema(name, omit), input, name)
  if (name === "stations.load") expectStationLoadInput(decoded)
  if (name === "stations.history") expectStationHistoryInput(decoded)
  if (name === "sessions.transcript") expectTranscriptReadInput(decoded)
  if (name === "sessions.mailAmong") expectMailAmongInput(decoded)
  if (name === "requests.progress") expectRequestProgressInput(decoded)
  if (name === "requests.settle") expectRequestSettleInput(decoded)
  if (name === "grants.mint") expectGrantMintInput(decoded)
  if (name === "grants.revoke") expectGrantRevokeInput(decoded)
  return decoded
}
