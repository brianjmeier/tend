
import type { GatedAsk } from "./program-calls"
import { validSkills, type LaunchSkills, type Skills } from "./skills"
import type { McpServers } from "./mcp-registration"
import { MESSAGE_DELIVERIES } from "./catalogue"
import type { Launch, MessageDelivery, ProviderRefusal, UsageLimit } from "./handle"
import {
  isProgramIcon,
  PROGRAM_ICON_MAX,
  type AskKind,
  type ConversationAnswer,
  type ConversationQuestion,
} from "../../protocol/src/wire-vocabulary"
import { isNonNullObject, refuseUnknownKeys, speakably } from "./refusals"

/** The terminal's own string name for a session. */
export type TerminalSessionId = string

/**
 * One terminal process creation, returned synchronously so Tend owns it
 * before asynchronous adapter work begins.
 *
 * Calling `retire()` synchronously closes this operation's admission to
 * begin new process materialization. It is idempotent and safe before,
 * during, or after `result` settles; its promise reports retirement of work
 * already admitted. Once that promise fulfills, this operation can never
 * later create or reveal a live terminal process. Rejection or non-settlement
 * is an adapter contract failure and callers may bound and diagnose it. A
 * caller that durably accepts `result` detaches the operation and must not
 * retire it merely because the daemon is stopping; accepted sessions survive
 * daemon retirement.
 */
export interface RetirableTerminalSpawn {
  readonly result: Promise<TerminalSessionId>
  retire(): Promise<void>
}

/** What the app's PTY runs to attach — argv, verbatim. */
export interface AttachCommand {
  argv: string[]
  env?: Record<string, string>
}

/**
 * The adapter that runs and holds sessions on a machine. Tend defines only
 * this interface; implementations are user-side code. A `Terminal.id` names
 * a session universe — adapters that differ in where sessions live must
 * differ in id; the string is compared, never interpreted.
 */
export interface Terminal {
  readonly id: string
  /** Start detached as an immediately owned, linearly retirable operation. */
  spawn(launch: Launch, environment: LaunchVariables): RetirableTerminalSpawn
  alive(id: TerminalSessionId, environment: LaunchVariables): Promise<boolean>
  kill(id: TerminalSessionId, environment: LaunchVariables): Promise<void>
  attach(id: TerminalSessionId): AttachCommand
}

/** The environment the daemon starts every program in, its PATH read from
 *  the person's login shell. A terminal runs its own commands in it, so the
 *  program the first-run check found is the one that runs. */
export type LaunchVariables = Readonly<Record<string, string>>

/** What a program is handed to declare the additional read roots its
 *  transcript may live under. The daemon captures the declaration once, at a
 *  trusted spawn or revive, and never calls this during a resting read. */
export type TranscriptRootsInput = {
  /** The private directory Tend owns for this session. */
  readonly stateDir: string
  /** The canonical directory the child actually runs in, resolved once by
   *  the daemon: the author's cwd against the daemon's captured cwd, or the
   *  daemon's cwd when none was given. Optional only for direct callback
   *  callers; the daemon always supplies it. */
  readonly cwd?: string
  /** The exact frozen environment the child will run with: inherited,
   *  derived, authored, the adapter PATH policy, and the Tend credential. */
  readonly environment: Readonly<Record<string, string>>
}

/** What a program's status command answered: its exit code and output,
 *  bounded by the daemon. */
export type ProgramStatusResult = {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

/** How a program says whether it is signed in (C8): a cheap,
 *  non-interactive command, free of side effects, that spends no model
 *  call — a login-status subcommand. The daemon runs it with the candidate's
 *  own launch environment and working directory, bounded in time and
 *  output, only while a person is looking at the program list. */
export type ProgramStatus = {
  /** The arguments after the program's own executable. */
  readonly args: readonly string[]
  /** What the answer means: signed in, signed out, or `undefined` when it
   *  cannot tell — then the program is only said to be installed. */
  read(result: ProgramStatusResult): "signed-in" | "signed-out" | undefined
  /** How to sign in, for the sentence a signed-out row shows — one line. */
  readonly signIn?: string
}

type AgentModelCatalogRowFacts = {
  readonly name: string
  readonly provider?: string
  readonly id?: string
  readonly cost?: { readonly input: number; readonly output: number }
  readonly contextWindow?: number
  readonly maxTokens?: number
  readonly reasoning?: boolean
  readonly legacy?: boolean
  readonly input?: readonly ("text" | "image")[]
  /** `resolves` names the full id an alias stands for (a catalog's `opus`
   *  resolving to a dated model id), so a setup naming that id finds the
   *  alias. */
  readonly resolves?: string
}

/** The exact program setting value is preferred. Older Pi catalogs may use
 * an explicit provider/id pair, from which the daemon derives that value. */
export type AgentModelCatalogRow = AgentModelCatalogRowFacts & (
  | { readonly value: string }
  | { readonly value?: never; readonly provider: string; readonly id: string }
)

export type AgentModelCatalog = {
  readonly rows: readonly AgentModelCatalogRow[]
  /** Effective no-session selection, with where its program learned it.
   * A workspace observation is not a machine-wide default. */
  readonly nativeDefault?: { readonly scope: "workspace" | "environment"; readonly model?: { readonly value: string; readonly name?: string }; readonly effort?: string }
  /** Resolving an opaque alias says its name, not that it was selected. */
  readonly aliases?: { readonly scope: "workspace" | "environment"; readonly rows: readonly { readonly value: string; readonly name: string }[] }
  /** Private model observation: never projected to a board or SDK wire. */
  readonly observationCwd?: string
  /** Last complete successful observation, for an honest resting menu. */
  readonly updatedAt: string
  readonly stale: boolean
}

export type AgentModelInventory = Pick<AgentModelCatalog, "rows" | "nativeDefault" | "aliases"> & {
  /** A provider's listing could not be fetched, so some rows are the program's cache from `cachedAt`. */
  readonly listingFailure?: { readonly cachedAt: string | null; readonly reasons: readonly string[] }
}

/** What a program is handed to build its launch, at spawn and at every
 *  revive. */
export type AgentLaunchInput = {
  /** A private directory Tend owns for this session's durable state. The
   *  program alone decides what lives inside it: pi keeps
   *  `<stateDir>/session.jsonl`, a program with a whole home of its own can
   *  be pointed at `<stateDir>/<its-home>`. */
  readonly stateDir: string
  readonly newId: () => string
  /** The private immutable launch files Tend prepared from `files`. */
  readonly files?: Readonly<Record<string, string>>
  /** Whatever this program last emitted as `{kind:"resume"}`, handed back
   *  verbatim; absent on a first launch. The daemon persists it on the
   *  record, never reads inside it, and bounds its encoded size. It is what
   *  lets a program whose identity is an id it mints — a session uuid, a
   *  thread id, a forked file — be revived at all. */
  readonly resume?: unknown
  /** The inherited-plus-authored environment captured once, before this
   *  command is called and before any asynchronous launch preparation: the
   *  base a program reads to derive caller-specific configuration (a caller
   *  HOME, a config directory) and the base its own returned `env` is
   *  merged against. Frozen for the whole launch, so a `process.env` change
   *  after the host captured it cannot reach this child. Direct callers of
   *  `command` may omit it; the daemon always supplies it. */
  readonly environment?: Readonly<Record<string, string>>
  /** The model and effort the resolved agent choice wears, for a program
   *  that takes them only on its command line. Absent, the program's own
   *  options stand. */
  readonly wear?: AgentWear
  /** The skills this launch carries — the program's own and the
   *  conversation's — absent when it carries none. The program's adapter
   *  alone says how the program reads them. */
  readonly skills?: LaunchSkills
  /** The daemon's permission gate judges this program's tools: the program
   *  hands each call to Tend before it runs and bypasses its own prompts.
   *  Absent or false, the program's own permissions stand. */
  readonly gated?: boolean
  /** The MCP servers this machine's agent policy declares for every
   *  program, beside Tend's own. The program's adapter says how the program
   *  reads them; the program signs in to each itself. */
  readonly mcpServers?: McpServers
}

export type AgentWear = {
  readonly model?: string
  readonly effort?: string
}

/** How a program takes an effort: "live" = the running program takes a new
 *  effort through its transport's configure; "relaunch" = Tend relaunches the
 *  conversation wearing the new effort. */
export type ProgramEffort =
  | { readonly kind: "none" }
  | { readonly kind: "live"; readonly levels: readonly string[] }
  | { readonly kind: "relaunch"; readonly levels: readonly string[] }

/**
 * The agent program a station's conversations run (chat-surface §5) — the
 * conversation counterpart of `Terminal`, and like it, authoring-side code
 * against a public interface. The daemon owns the state directory, the
 * child's custody, the framing, the ids and the deadlines; the program owns
 * what to run and, through its `transport`, the vocabulary spoken over the
 * child's stdio. `id` names a program universe — compared, never
 * interpreted.
 */
export interface AgentProgram {
  readonly id: string
  /** The name a person reads for this program — one non-empty trimmed line.
   *  Tend shows a program by its mark; the name is the mark's tooltip and
   *  accessible name, and the menu row's text. */
  readonly label?: string
  /** This program's own mark, for an authored program: SVG path data (the
   *  `d` of one `<path>`) in a 24×24 box, filled with the text color so it
   *  follows light and dark — path commands and numbers only, at most 4096
   *  characters. The programs Tend ships wear their marks already; absent,
   *  an authored program wears a neutral glyph with its name's initial. */
  readonly icon?: string
  /** Source data copied to private immutable files for launch or discovery. */
  readonly files?: Readonly<Record<string, string>>
  /** The skills every conversation on this program carries, pinned to a
   *  conversation when it starts on the program. */
  readonly skills?: Skills
  /** How to get the program when it is not installed — one line, finishing
   *  the sentence a missing program's row and a refused spawn say. */
  readonly install?: string
  /** How to ask whether it is signed in; absent, an installed program is
   *  only said to be installed. */
  readonly status?: ProgramStatus
  /** A short authored note when an outer launcher is present but the
   *  program inside it was not probed, shown beside its selectable row. */
  readonly availabilityNote?: string
  /** How this program takes an effort — one interface for every program. */
  readonly effort: ProgramEffort
  /** Model and effort this configured adapter already puts on a launch when
   * Tend's policy names neither. The adapter owns the meaning of its options. */
  readonly launchWear?: AgentWear
  /** Alias values that do not name a stable model on their own. A model
   * catalog may resolve one; without that answer, its name is unknown. */
  readonly opaqueModelAliases?: readonly string[]
  /** An authored, read-only catalog of public model facts for resting
   *  conversations. A live child remains authoritative. This callback must
   *  read an activation-owned cache; it must not launch a child per read. */
  readonly modelCatalog?: (input: { readonly signal: AbortSignal }) => Promise<AgentModelCatalog>
  /** A program's no-session inventory connection. Hosting runs this
   *  only for an explicitly selected program, under its activation scope. */
  readonly modelDiscovery?: {
    readonly protocol: "pi-rpc" | "claude-initialize" | "codex-app-server" | "opencode-models"
    /** A program may know its native selection from the same captured
     * launch environment without starting a conversation. Only the selected
     * value crosses into the public inventory; never the environment. */
    readonly nativeChoice?: (input: { readonly environment: Readonly<Record<string, string>> }) => AgentWear
    command(input: { readonly environment: Readonly<Record<string, string>>; readonly files: Readonly<Record<string, string>> }): {
      executable: string
      args: readonly string[]
      env?: Readonly<Record<string, string>>
    }
  }
  command(input: AgentLaunchInput): {
    executable: string
    args: string[]
    env?: Record<string, string>
  }
  /** The additional directories a resting read may look inside, declared
   *  synchronously, bounded, canonicalized by the daemon at capture. Absent
   *  means the state directory alone. */
  transcriptRoots?(input: TranscriptRootsInput): readonly string[]
  /** How Tend speaks to the program (SDK-03). */
  readonly transport: ConversationTransport
}


/** An attachment the daemon has already claimed to a path the child can
 *  read. `base64` is filled by the daemon, inside its own bound, so a pure
 *  `encode` can inline an image without doing I/O; a program that takes
 *  neither an inline image nor a path writes `path` into its prompt text. */
export type PreparedAttachment = {
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly path: string
  readonly note: string | null
  readonly base64?: string
}

/** Only the two read verbs may be probed, so "each must be read-only" is a
 *  type rather than an adapter's promise — for the verb. What a program
 *  does to answer it is the program's: OpenCode's `describe` is its
 *  handshake, which opens a session in its own database (design §9.59). */
export type ProbeRequest =
  | { readonly kind: "describe" }
  | { readonly kind: "history"; readonly cursor?: string }

/** What Tend asks a conversation to do. Mirrors the verbs one to one. */
export type ConversationRequest =
  | {
      readonly kind: "prompt"
      readonly message: string
      readonly attachments?: readonly PreparedAttachment[]
      /** `start` is a plain turn on an idle program; otherwise one of the
       *  transport's declared `deliveries`, which the daemon checks before
       *  anything is written. */
      readonly delivery: "start" | MessageDelivery
    }
  | { readonly kind: "abort" }
  /** Take back what the program holds for later of its own (Pi's steers
   *  not yet spoken), answered by one `withdrawn` event. Asked only of a
   *  program that reported a `queue`. */
  | { readonly kind: "withdraw" }
  | {
      readonly kind: "respond"
      /** The PROGRAM's id for the question, relayed back untouched. */
      readonly requestId: string
      readonly answer: ConversationAnswer
      /** The opaque `detail` the adapter attached to its `request` event,
       *  handed back from the daemon's durable pending-ask ledger — so an
       *  ask answered after a daemon restart, or from a phone, encodes
       *  exactly as one answered live. */
      readonly detail?: unknown
    }
  | { readonly kind: "configure"; readonly setting: string; readonly value: unknown }
  | { readonly kind: "describe" }
  | { readonly kind: "history"; readonly cursor?: string }
  | { readonly kind: "probe"; readonly probe: ProbeRequest }

/** One side of a program switch, as Tend's switch note names it: the
 *  program's catalog id and its name, an authored program's own mark, and
 *  the model and effort it wore, as their labels. What a renderer shows as
 *  the mark beside the model and the effort. */
export type ProgramFace = {
  readonly program: string
  readonly label: string
  readonly icon?: string
  readonly model?: string
  readonly effort?: string
}

/** The facts of Tend's switch note, beside its words: which program the
 *  conversation left and which took it, and the sentences the note says
 *  after naming them (empty when it says nothing more). The note's `text`
 *  stays the whole sentence the next program reads. */
export type ConversationSwitch = {
  readonly from: ProgramFace
  readonly to: ProgramFace
  readonly caveats: string
}

/** One piece of a transcript item — a reading vocabulary, not a program
 *  vocabulary: facts about a person looking at a conversation. */
export type ConversationPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "thinking"; readonly text: string }
  | {
      readonly kind: "tool"
      readonly callId: string
      readonly name: string
      readonly input?: unknown
      readonly inputCompleteness?: "preview" | "complete"
      readonly state: "running" | "done" | "failed"
      readonly output?: string
      readonly detail?: unknown
    }
  | {
      readonly kind: "note"
      readonly text: string
      readonly note?: "compaction" | "system" | "aborted" | "error" | "restart"
      /** On Tend's own switch note alone: the programs it names, so a
       *  renderer can show each as its mark, model and effort. */
      readonly switched?: ConversationSwitch
    }
  | { readonly kind: "image"; readonly mimeType?: string }

/** One transcript item. The program's own object rides opaque in `detail`
 *  — Tend stores and ships it and reads nothing in it. */
export type ConversationItem = {
  readonly role: "user" | "agent" | "tool" | "note"
  readonly parts: readonly ConversationPart[]
  readonly at?: string
  readonly detail?: unknown
}

/** Streaming paint of the open item, keyed on the part's index. A whole-
 *  item delta would re-send a growing item per token. */
export type ConversationDelta =
  | { readonly part: number; readonly op: "open"; readonly body: ConversationPart }
  | { readonly part: number; readonly op: "append"; readonly text: string }
  | { readonly part: number; readonly op: "close"; readonly body?: ConversationPart }

/** One ask, whole — the dialog card's source and the glance's. The wire's
 *  `ConversationAsk` (the glance's clipped row: each option an exact value
 *  beside a clipped label) is what today's renderer and authored views read,
 *  so this stands beside it under its own name rather than colliding with it
 *  on a published surface. The two fold into one shape — this one — in the
 *  commit where the stream carries events (SDK-03 design §5, commit 10),
 *  which is also where the glance's row is rebuilt from it. */
export type ConversationAskRequest = {
  readonly requestId: string
  readonly kind: AskKind
  readonly title?: string
  readonly message?: string
  readonly options?: readonly { readonly value: string; readonly label: string; readonly description?: string }[]
  /** The option the program leans toward. */
  readonly lean?: string
  readonly placeholder?: string
  /** A select that also takes the user's own words. */
  readonly allowFreeform?: boolean
  /** A select that takes several of its options rather than one. */
  readonly multiple?: boolean
  /** An address for the device answering to open: a secret's sign-in page
   *  (opened on the way to its answer), or — on a permission, such as an
   *  MCP server's URL elicitation — a page opened only on the person's
   *  explicit press. */
  readonly open?: string
  /** A `questions` ask's questions, each answered on its own. Absent on
   *  every single ask; `questions` is never nested. */
  readonly questions?: readonly ConversationQuestion[]
  /** How long the PROGRAM waits, ms from asking, before it answers itself
   *  with its own default. Tend never picks that answer: it stamps
   *  `expiresAt` when it hears the ask and closes the ask once it passes,
   *  as the program already has. */
  readonly timeoutMs?: number
  /** When the program's own deadline passes, stamped by Tend from
   *  `timeoutMs`. */
  readonly expiresAt?: string
  /** The program's own request object — a diff, a command line, a tool's
   *  arguments — for the detail pane, and handed back verbatim on `respond`. */
  readonly detail?: unknown
}

/** One chip: a fact the program chose to show, in its own words. `label`
 *  and `value` are printed as given and never matched on. `id` is optional
 *  and names the one chip Tend reads: `context` (`RESERVED_CHIPS`) — a chip
 *  whose value carries the context percentage as `N%` (anywhere in it, so
 *  "41.2k / 1m (4%)" reads too) — which the glance carries as
 *  `contextPercent`. The model and the effort are never chips: they are
 *  the reserved `model` and `effort` settings, and the composer wears them
 *  from there. */
export type ConversationChip = {
  readonly id?: string
  readonly label: string
  readonly value: string
}

/** The chip ids Tend reads. Every other chip is printed and nothing more. */
export const RESERVED_CHIPS = Object.freeze({ context: "context" } as const)

export type ProgramSetting =
  | {
      /** Free-form, except the reserved ids every program that has the
       *  concept should use so the board can keep sorting: `model`,
       *  `effort`, `permissionMode` (choices), `compact` and `fork`
       *  (actions). */
      readonly id: string
      readonly label: string
      readonly kind: "choice"
      readonly value?: string
      /** Recorded on the lane and re-applied at every revive: the daemon
       *  keeps an accepted `configure` of a worn setting on the record and
       *  sends it again to every child it spawns for the conversation, in
       *  the order the record holds them. A setting without the flag is the
       *  program's for this incarnation alone. The reserved `model` and
       *  `effort` are always worn. */
      readonly worn?: boolean
      /** `resolves` names the full id an alias stands for (a model menu's
       *  `opus` resolving to a dated model id), so a choice named by that id
       *  finds the alias. */
      readonly options: readonly { readonly value: string; readonly label: string; readonly description?: string; readonly resolves?: string }[]
    }
  | { readonly id: string; readonly label: string; readonly kind: "text"; readonly value?: string; readonly worn?: boolean }
  | { readonly id: string; readonly label: string; readonly kind: "action" }

/** What `describe` answers: the composer's pickers and the slash-command
 *  palette, built from data, with no model call. Six setting ids are
 *  reserved for the concepts every program tends to have, so the board can
 *  keep sorting, a lane can keep wearing them across revives, and Tend's
 *  own gestures reach every program the same way: `model` (a choice whose
 *  value a provider-scoped program spells `provider/id`), `effort` and
 *  `permissionMode` (choices); `compact` (an action — `configure` sends it
 *  with `value: null` and the program rewrites its context) and `fork` (an
 *  action — `configure` sends the cursor of a user item as its value, the
 *  program continues from before that item and speaks the new branch as
 *  its `resume`); `continue` takes `value: null`. Hosting offers Continue
 *  only after a manual stop: a program advertising its own action supplies
 *  native continuation, otherwise hosting sends an internal continuation
 *  instruction through its prompt transport. For other absent concepts a
 *  program declares no such setting and refuses `configure` in its own words. */
export type ProgramDescription = {
  readonly label?: string
  readonly settings: readonly ProgramSetting[]
  readonly commands: readonly { readonly id: string; readonly label: string; readonly description?: string }[]
  readonly chips: readonly ConversationChip[]
  /** The program's own object — its palette as it shaped it — for a
   *  program-supplied view. Tend stores and ships it and reads nothing in
   *  it, as with an item's or an ask's `detail`. */
  readonly detail?: unknown
}

/** What Tend learns from a conversation. Two id spaces meet here and are
 *  named apart on purpose: `commandId` is TEND's id for a request Tend
 *  sent; `requestId` is the PROGRAM's id for a question the program asked. */
export type ConversationEvent =
  | { readonly kind: "status"; readonly status: "idle" | "running" | "exited"; readonly busy?: string }
  | { readonly kind: "settled"; readonly cursor?: string }
  | { readonly kind: "background"; readonly tasks: number }
  | { readonly kind: "item"; readonly item: ConversationItem; readonly cursor?: string }
  | { readonly kind: "delta"; readonly delta: ConversationDelta }
  | {
      readonly kind: "request"
      readonly ask: ConversationAskRequest
      /** Present when the gate can answer this ask on the person's behalf:
       *  the calls it would allow and the option values that allow or refuse. */
      readonly gated?: GatedAsk
    }
  | { readonly kind: "answered"; readonly requestId: string }
  | { readonly kind: "statusLine"; readonly text: string | null }
  | { readonly kind: "chips"; readonly chips: readonly ConversationChip[] }
  | {
      readonly kind: "widget"
      readonly key: string
      readonly placement: "aboveEditor" | "belowEditor"
      readonly lines: readonly string[] | null
    }
  | { readonly kind: "draft"; readonly text: string }
  | { readonly kind: "queue"; readonly queued: readonly { readonly delivery: MessageDelivery; readonly message: string }[] }
  | { readonly kind: "described"; readonly program: Partial<ProgramDescription>; readonly commandId?: string }
  | {
      readonly kind: "history"
      readonly items: readonly { readonly item: ConversationItem; readonly cursor: string }[]
      readonly next?: string
      readonly commandId?: string
    }
  | { readonly kind: "resume"; readonly resume: unknown }
  | { readonly kind: "accepted"; readonly commandId: string }
  | { readonly kind: "accepted"; readonly commandId: string; readonly disposition: PromptDisposition }
  | { readonly kind: "refused"; readonly commandId: string; readonly message: string; readonly busy?: "compacting" | "processing" }
  | { readonly kind: "withdrawn"; readonly commandId: string; readonly messages: readonly string[] }
  | { readonly kind: "limit"; readonly limit: UsageLimit; readonly isTurnRefused?: boolean }
  | { readonly kind: "refusal"; readonly refusal: ProviderRefusal }
  | { readonly kind: "exited"; readonly code: number | null; readonly reason?: string }

/** How a program took a prompt it accepted: something of its own consumed
 *  it, it waits behind the running turn, or it started a turn. */
export type PromptDisposition = "handled" | "queued" | "started"
export const PROMPT_DISPOSITIONS = Object.freeze(["handled", "queued", "started"] as const satisfies readonly PromptDisposition[])

export type ConversationTransport = ChildTransport

/** The most one prompt may carry: files of every kind, and of them images. */
export type PromptLimits = { readonly attachments: number; readonly images: number }

export interface ChildTransport {
  readonly kind: "child"
  /** Stdin/stdout framing Tend applies. Only ndjson at first. */
  readonly framing: "ndjson"
  /** Whether the program takes a `steer` while a turn runs, landing the
   *  words in it. Tend holds every queued message itself and delivers them
   *  together when the turn ends, so a declared `queue` changes nothing. */
  readonly deliveries: readonly MessageDelivery[]
  /** What one prompt may carry. Tend splits the queued messages it delivers
   *  at a turn's end into as few turns as stay within it. */
  readonly promptLimits: PromptLimits
  /** Sent once at spawn to prove the child speaks this transport; at least
   *  one, because an empty list proves nothing. A failed or unanswered probe
   *  is a speakable refusal. A program that described itself in answer to a
   *  probe (a `described` carrying that probe's command id, or volunteered,
   *  after the probe was written and before its no) and then refuses that
   *  same probe understood it and declined, so it is refused in its own
   *  sentence alone. Every other refused probe — one declined before any
   *  such description, a later probe declined after an earlier one
   *  described the program, one the daemon refused itself, one never
   *  acknowledged — is refused as not speaking the transport. A probe the
   *  program answers in several requests is described only once the
   *  program has shown it understood the step that may still refuse: a
   *  transport speaks no `described` on the probe's id from an earlier
   *  step's answer (Codex's models before its thread), and speaks one
   *  ahead of a step's refusal only when the program's own answer says it
   *  understood the step (an error of its own, not a method it lacks).
   *  Each entry rides `{kind:"probe"}` through `encode`, so it
   *  gets a command id and the same correlation as any other request. */
  readonly probe: readonly [ProbeRequest, ...ProbeRequest[]]
  /** The memo a fresh child's first `decode` is given. */
  readonly memo0?: unknown
  /** Where a STANDING child's transcript is re-read at every settle:
   *  through the `history` verb (the default), or from the same
   *  `transcript` file a resting session is read from — for a program that
   *  keeps its transcript on disk and has no read command (Claude Code) —
   *  or nowhere (`"events"`): for a program with neither a read command nor
   *  a file Tend can read (OpenCode keeps its sessions in a database), the
   *  transcript is what the fold's `item` events said, and a prompt Tend
   *  sends lands as a user item as it is sent (taken off again if the
   *  program refuses it), since such a program echoes nothing back. With
   *  `"transcript"` or `"events"`, `history` is never sent to the child. A
   *  resting `"events"` session reads empty until revived, when the program
   *  replays its own history. */
  readonly liveHistory?: "history" | "transcript" | "events"
  /** Whether a steer the program has not read when its turn settles stays
   *  queued in the program and opens its next turn (Claude Code), so it
   *  is still on its way rather than lost. Absent means it is lost. */
  readonly steersOutliveTurn?: boolean
  readonly transcript?: {
    file(stateDir: string, resume?: unknown, roots?: readonly string[]): string
    select(
      lines: readonly unknown[],
      page: { readonly cursor?: string; readonly limit: number },
    ): { readonly items: readonly { readonly item: ConversationItem; readonly cursor: string }[]; readonly next?: string }
  }
  /** Turn a request into zero or more frames to write. Pure. Beside the
   *  command id, the context carries the two facts a program whose
   *  requests name ids it minted needs (AG-02, Codex: a thread id in every
   *  `turn/start`, a turn id in every interrupt): `memo`, the fold's own
   *  memo as `decode` last left it — read here, never written — and
   *  `resume`, the record's last `{kind:"resume"}` exactly as `command`
   *  was handed it. A transport that needs neither ignores them. */
  encode(request: ConversationRequest, context: { readonly commandId: string; readonly memo?: unknown; readonly resume?: unknown; readonly skills?: LaunchSkills }): readonly unknown[]
  /** Turn one frame into zero or more events, carrying the fold forward.
   *  Unknown frames yield `{events: [], memo}`. Pure. The memo is a decode
   *  aid, not a ledger: the daemon bounds its size, resets it at every
   *  spawn and revive, never reads inside it, and it never crosses the
   *  wire. Pending asks do not live here.
   *
   *  `reply` is the adapter's own answer to a line that demands one and
   *  that no verb of Tend's will ever answer — a request the program
   *  raised that the adapter does not serve. The daemon writes those
   *  frames to the child at once, in order, and reads nothing in them: a
   *  program is never left waiting in silence on a question Tend cannot
   *  hear, and the adapter, which alone knows the program's vocabulary,
   *  is the one that spells the refusal.
   *
   *  `context.resume` is the record's last `{kind:"resume"}` this child was
   *  launched with, exactly as `encode` is handed it: a transport whose
   *  program re-announces its identity without a fact the record carried
   *  (Claude Code's `configDir`) keeps that fact on the resume it speaks. */
  decode(
    frame: unknown,
    memo: unknown,
    context?: { readonly resume?: unknown },
  ): { readonly events: readonly ConversationEvent[]; readonly memo: unknown; readonly reply?: readonly unknown[] }
}

/** The transport a program declares, checked at definition time so a
 *  mistake is refused where it was written. */
export const expectConversationTransport = (value: unknown, where: string): ConversationTransport => {
  const transport = value as ChildTransport
  const deliveriesOk = Array.isArray(transport?.deliveries) &&
    transport.deliveries.every(delivery => (MESSAGE_DELIVERIES as readonly unknown[]).includes(delivery))
  const probeOk = Array.isArray(transport?.probe) && transport.probe.length > 0 && transport.probe.every(probe =>
    typeof probe === "object" && probe !== null && (probe.kind === "describe" || probe.kind === "history"))
  const transcriptOk = transport?.transcript === undefined || (typeof transport.transcript === "object" && transport.transcript !== null &&
    typeof transport.transcript.file === "function" && typeof transport.transcript.select === "function")
  const liveHistoryOk = transport?.liveHistory === undefined || transport.liveHistory === "history" ||
    (transport.liveHistory === "transcript" && transport.transcript !== undefined) ||
    (transport.liveHistory === "events" && transport.transcript === undefined)
  const steersOk = transport?.steersOutliveTurn === undefined || typeof transport.steersOutliveTurn === "boolean"
  const limits = transport?.promptLimits
  const limitsOk = typeof limits === "object" && limits !== null &&
    Number.isSafeInteger(limits.attachments) && limits.attachments > 0 && Number.isSafeInteger(limits.images) && limits.images >= 0
  if (typeof transport !== "object" || transport === null || transport.kind !== "child" || transport.framing !== "ndjson" ||
    !deliveriesOk || !limitsOk || !probeOk || !transcriptOk || !liveHistoryOk || !steersOk || typeof transport.encode !== "function" || typeof transport.decode !== "function") {
    speakably(`${where} needs a transport implementing the ChildTransport interface — kind "child", framing "ndjson", ` +
      `deliveries drawn from ${MESSAGE_DELIVERIES.join(", ")}, promptLimits of whole attachments and images, a probe of at least one describe/history read, encode, decode, ` +
      "a transcript when liveHistory is \"transcript\", none when it is \"events\", and a boolean steersOutliveTurn if any.")
  }
  return transport
}


/** One already-reached daemon: local socket or the private local end of an
 *  SSH tunnel. Wire callers do not need to know which. */
export interface DaemonChannel {
  readonly socketPath: string
}

/** The daemon-side realization of a station's machine declaration. Identity
 *  is derived (`local` or strict `ssh -G` user@hostname), never authored. */
export interface Machine {
  readonly id: string
  daemon(): Promise<DaemonChannel>
  attach(sessionId: string): AttachCommand
}

/**
 * The declared machine a station file carries: hosting configuration, both
 * parts always written. Hosting reads the declaration; the §10 `Machine`
 * behavior (reach the daemon, attach through it) lives daemon-side where
 * the connections are.
 */
export type MachineDeclaration =
  | {
      readonly transport: "local"
      readonly terminal: Terminal
      readonly agent?: AgentProgram
      readonly agents?: readonly AgentProgram[]
    }
  | {
      readonly transport: "ssh"
      readonly host: string
      readonly terminal: Terminal
      readonly agent?: AgentProgram
      readonly agents?: readonly AgentProgram[]
    }

const isTerminal = (value: unknown): value is Terminal =>
  isNonNullObject(value) &&
  typeof value.id === "string" &&
  value.id.length > 0 &&
  typeof value.spawn === "function" &&
  typeof value.alive === "function" &&
  typeof value.kill === "function" &&
  typeof value.attach === "function"

const isAgentProgram = (value: unknown): value is AgentProgram =>
  isNonNullObject(value) &&
  typeof value.id === "string" &&
  value.id.length > 0 &&
  typeof value.command === "function"

const MACHINE_KEYS = ["terminal", "agent", "agents"]

const declaredMachines = new WeakSet<object>()

const declare = (machine: MachineDeclaration): MachineDeclaration => {
  declaredMachines.add(machine)
  return Object.freeze(machine)
}

export const isMachineDeclaration = (value: unknown): value is MachineDeclaration =>
  typeof value === "object" && value !== null && declaredMachines.has(value)

const expectAgentProgram = (value: unknown, where: string): AgentProgram => {
  if (!isAgentProgram(value)) {
    speakably(
      `${where} needs an agent implementing the AgentProgram interface — id, command, transport.`,
    )
  }
  const agent = value as AgentProgram
  const label = agent.label
  if (
    label !== undefined &&
    (typeof label !== "string" ||
      label.length === 0 ||
      label !== label.trim() ||
      /[\r\n]/.test(label))
  ) {
    speakably(`${where} needs a display label of one non-empty trimmed line.`)
  }
  if (agent.icon !== undefined && !isProgramIcon(agent.icon)) {
    speakably(`${where} needs an icon of SVG path data (path commands and numbers only, at most ${PROGRAM_ICON_MAX} characters).`)
  }
  const oneLine = (value: unknown): boolean =>
    typeof value === "string" && value.length > 0 && value === value.trim() && !/[\r\n]/.test(value)
  if (agent.install !== undefined && !oneLine(agent.install)) {
    speakably(`${where} needs an install sentence of one non-empty trimmed line.`)
  }
  if (agent.availabilityNote !== undefined && (!oneLine(agent.availabilityNote) || agent.availabilityNote.length > 160)) {
    speakably(`${where} needs an availability note of one non-empty line (at most 160 characters).`)
  }
  const isEffort = (value: unknown): value is ProgramEffort => {
    if (!isNonNullObject(value)) return false
    if (value.kind === "none") return true
    if (value.kind !== "live" && value.kind !== "relaunch") return false
    return Array.isArray(value.levels) && value.levels.length > 0 && value.levels.every(oneLine)
  }
  if (!isEffort(agent.effort)) {
    speakably(`${where} needs effort as { kind: "none" } or { kind: "live" | "relaunch", levels: [...] }.`)
  }
  const wear = agent.launchWear as unknown
  if (wear !== undefined && (!isNonNullObject(wear) || Object.keys(wear).some(key => key !== "model" && key !== "effort") ||
    (wear.model !== undefined && (!oneLine(wear.model) || String(wear.model).length > 4096)) ||
    (wear.effort !== undefined && (!oneLine(wear.effort) || String(wear.effort).length > 80)))) speakably(`${where} launchWear needs bounded model and effort names.`)
  if (agent.opaqueModelAliases !== undefined && (!Array.isArray(agent.opaqueModelAliases) || agent.opaqueModelAliases.some(alias => !oneLine(alias) || alias.length > 200))) {
    speakably(`${where} opaqueModelAliases needs bounded alias values.`)
  }
  if (agent.skills !== undefined) validSkills(agent.skills)
  if (agent.modelCatalog !== undefined && typeof agent.modelCatalog !== "function") {
    speakably(`${where} needs a model catalog read function.`)
  }
  const discovery = agent.modelDiscovery
  if (discovery !== undefined && (
    typeof discovery !== "object" || discovery === null ||
    (discovery.protocol !== "pi-rpc" && discovery.protocol !== "claude-initialize" && discovery.protocol !== "codex-app-server" && discovery.protocol !== "opencode-models") ||
    typeof discovery.command !== "function" ||
    (discovery.nativeChoice !== undefined && typeof discovery.nativeChoice !== "function")
  )) {
    speakably(`${where} needs a supported no-session model discovery command.`)
  }
  const status = agent.status as unknown
  if (status !== undefined) {
    const declared = status as Partial<ProgramStatus>
    if (
      !isNonNullObject(status) ||
      !Array.isArray(declared.args) ||
      declared.args.some((arg) => typeof arg !== "string") ||
      typeof declared.read !== "function" ||
      (declared.signIn !== undefined && !oneLine(declared.signIn))
    ) {
      speakably(`${where} status needs args (an array of strings), a read function, and an optional one-line signIn.`)
    }
  }
  if (
    agent.transcriptRoots !== undefined &&
    typeof agent.transcriptRoots !== "function"
  ) {
    speakably(
      `${where} transcriptRoots must be a function returning an array of directory paths.`,
    )
  }
  expectConversationTransport(agent.transport, where)
  return agent
}

const expectAgentPrograms = (
  value: unknown,
  where: string,
): readonly AgentProgram[] => {
  if (!Array.isArray(value)) {
    speakably(`${where} agents must be an array of agent programs.`)
  }
  const programs = value as readonly AgentProgram[]
  const seen = new Set<string>()
  for (const program of programs) {
    const validated = expectAgentProgram(program, `${where} agents`)
    if (seen.has(validated.id)) {
      speakably(`${where} agents names the program "${validated.id}" twice.`)
    }
    seen.add(validated.id)
  }
  return Object.freeze([...programs])
}

const expectAgentOptions = (
  options: Record<string, unknown>,
  where: string,
): { agent?: AgentProgram; agents?: readonly AgentProgram[] } => {
  const agent =
    options.agent === undefined ? undefined : expectAgentProgram(options.agent, where)
  const agents =
    options.agents === undefined ? undefined : expectAgentPrograms(options.agents, where)
  if (agent !== undefined && agents !== undefined) {
    for (const program of agents) {
      if (program.id === agent.id) {
        speakably(
          `${where} names the program "${agent.id}" both as its agent and in agents; declare it once.`,
        )
      }
    }
  }
  return {
    ...(agent === undefined ? {} : { agent }),
    ...(agents === undefined ? {} : { agents }),
  }
}

const machineParts = (
  options: Record<string, unknown>,
  where: string,
): { terminal: Terminal; agent?: AgentProgram; agents?: readonly AgentProgram[] } => ({
  terminal: isTerminal(options.terminal)
    ? options.terminal
    : speakably(
        `${where} needs a terminal implementing the Terminal interface — id, spawn, alive, kill, attach.`,
      ),
  ...expectAgentOptions(options, where),
})

/** This machine: the user's computer. The terminal is still yours to name;
 *  the agent is optional — a station without one spawns no conversations. */
export const local = (options: {
  terminal: Terminal
  agent?: AgentProgram
  agents?: readonly AgentProgram[]
}): MachineDeclaration => {
  if (!isNonNullObject(options)) {
    speakably("local(...) needs an options object naming its terminal.")
  }
  refuseUnknownKeys(options, MACHINE_KEYS, "local(...)")
  return declare({
    transport: "local",
    ...machineParts(options, "local(...)"),
  })
}

/** Another machine, reached over ssh. Auth is ~/.ssh/config's business. */
export const ssh = (options: {
  host: string
  terminal: Terminal
  agent?: AgentProgram
  agents?: readonly AgentProgram[]
}): MachineDeclaration => {
  if (!isNonNullObject(options)) {
    speakably("ssh(...) needs an options object naming its host and terminal.")
  }
  refuseUnknownKeys(options, ["host", ...MACHINE_KEYS], "ssh(...)")
  if (typeof options.host !== "string" || options.host.trim().length === 0) {
    speakably("ssh(...) needs a host.")
  }
  return declare({
    transport: "ssh",
    host: options.host,
    ...machineParts(options, "ssh(...)"),
  })
}
