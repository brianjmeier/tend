
import type { IconName } from "../../protocol/src/wire-vocabulary"
import type { AgentLaunchPreview } from "../../protocol/src/agents-wire"
import type { ActionInputSchema } from "./action-schema"
import type { AgentChoice, MessageTag, SessionPeerRef, SessionRef, StationHealthListing, StationProps, Tend } from "./handle"
import type { MachineDeclaration } from "./machines"
import type { CredentialDeclaration } from "./credentials"
import type { HandoffStrategy } from "./handoff"
import type { CallVerdict, CheckedCall, CheckRequest, GatedSession } from "./permissions"
import type { SettingsSchema } from "./settings"
import { admitStation } from "./station-admission"
import type { RouteCredentialKind } from "./program-accounts"
import type { Shape } from "../../protocol/src/garden-template"
import type { StarterBoardName } from "../../protocol/src/garden-starter-boards"

export type StationConfig<Region = unknown, Card = unknown> = {
  /** Identity is declared, not located (§11): letters, digits, hyphens or
   *  underscores — it names the station's action routes. */
  id: string
  /** The name people read: one trimmed line, at most 80 characters. */
  title: string
  /** The sidebar, rail, tab and ⌘K glyph: a name from `ICON_NAMES`.
   *  Absent = the renderer's fallback. */
  icon?: IconName
  /** Where it runs, written whole: `local({ terminal })` or
   *  `ssh({ host, terminal })` — Tend never picks a machine for you. */
  machine: MachineDeclaration
  /** Ids of stations this one takes over once they are gone: it may restore
   *  their archived sessions into itself. A station still on the board keeps
   *  its own sessions. Absent = it succeeds none. */
  succeeds?: readonly string[]
  /** The owner's trees this station's machine receives: `from` a directory
   *  holding a `.tend-carry` manifest, absolute or relative to the stations
   *  root; `slot` the name it lands under in Tend's state on the machine;
   *  `requestsTo` the station a file changed on the machine is asked of.
   *  An ssh machine only. */
  carries?: readonly CarriedTreeDeclaration[]
  /** What the station needs configured: the schema `<name>/settings.json`
   *  and the Settings sheet both answer. Absent = nothing to configure. */
  settings?: SettingsSchema
  /** Called once after evaluation with the admitted settings; its answer
   *  replaces `machine`. Needs `settings`. */
  machineOf?: (settings: Readonly<Record<string, unknown>>) => MachineDeclaration
  /** The provider credentials this station reads from its host's store
   *  through `tend.credentials`: a name, or `{ name, writable: true }` for
   *  one it may write back. Each host holds its own. */
  credentials?: readonly CredentialDeclaration[]
  /** The closure Tend schedules: it looks at the world and restates the
   *  station's UI with verbs. */
  loop?: LoopSection<Region, Card>
  /** Named closures the user and agents invoke (§5). A name rides the
   *  route: letters, digits, hyphens or underscores. */
  actions?: Record<string, ActionSection<Region, Card>>
  /** Declarative direct reach for each session this station currently owns.
   *  Tend re-evaluates it on every agent SDK tool or action admission and
   *  durably replaces its grants only when the exact scopes change. An
   *  answer given at once, not awaited, is kept until this station version
   *  changes or a field it read of the session or the props does: such a
   *  declaration reads nothing else. One that awaits, or reads the signal,
   *  runs every time. */
  sessionCapabilities?: SessionCapabilitiesSection
  /** Judges each call an agent makes under a grant this station minted with
   *  `review: "issuer"`, before the call runs. The agent never sees the
   *  review; a refusal reaches it as the call's error, with the reason. */
  grantReview?: GrantReviewSection<Region, Card>
  /** Judges every gated call while the daemon's agent policy names this
   *  station as its checker: Tend calls and program tools alike. A refusal
   *  reaches the agent with the reason; a checker that cannot answer refuses.
   *  Its own sessions are gated too: it judges them without asking itself. */
  checker?: CheckerSection<Region, Card>
  /** Runs after a session is moved in (a spawn is not an arrival); its
   *  failure lands on the frame, never on the mover. */
  arrival?: ArrivalSection<Region, Card>
  /** Runs after the person's prompt to a session this station holds is
   *  accepted; its failure is logged, never refuses the prompt. */
  prompted?: PromptedSection<Region, Card>
  /** Runs once when the station starts, and again whenever a station's
   *  frame changes on any machine this daemon reaches, with every machine's
   *  station health as `tend.stations.health()` reads it. Runs never
   *  overlap: a change during a run makes one more run after it. Its
   *  failure is logged. */
  stationHealth?: StationHealthSection<Region, Card>
  sessionLifecycle?: SessionLifecycleSection<Region, Card>
  /** Handoff strategies this station supplies while it runs: the daemon's
   *  agent policy names one by `id` (Settings › Agents) to move a
   *  conversation a usage limit stops. Ids are unique across the station
   *  and never "compact-on-target", the one Tend ships. */
  handoffs?: readonly HandoffStrategy[]
  /** What this station's configuration stamps on mail its sessions send:
   *  `relations` answers the tags an agent's send carries, from the sender's
   *  and recipient's session ids and the station's props. */
  mail?: StationMailSection
  /** Presses this station lends other stations' frames. `stationFailure`
   *  names one of its own titled `access: "user"` actions: Tend shows it,
   *  by its title, on every station wearing a failure, and runs it with
   *  `{ stationId, machine }`. Tend gives the press no meaning. */
  offers?: StationOffers
  /** A price ceiling on every model this station's sessions run. */
  models?: StationModels
  /** What this station's sessions may run on, whatever the agent policy's
   *  ladders say. A ladder serving it that crosses it is refused when
   *  written, a walk skips the rungs it forbids, and a spawn outside it is
   *  refused. Absent = everything the station offers. */
  agents?: StationAgentsFence
  /** Sources a garden's board may bind a region to, each named
   *  `<station id>.<name>` on the board: the shape of data it feeds, from
   *  the fixed list, and the parameters a region gives it. The station
   *  feeds them through its draw, under `sources.<name>` as
   *  `{ shape, view }`; one view serves every region whatever its
   *  parameters. Absent = it registers none. */
  sources?: Readonly<Record<string, StationBoardSource>>
  /** The board a Tendy in this role starts with: one Tend ships, from
   *  `STARTER_BOARD_NAMES`. */
  starterBoard: StarterBoardName
  /** The roles (station ids) a Tendy in this role may start Tendies in.
   *  Empty when a Tendy in it stands alone. */
  childRoles: readonly string[]
}

export type StationBoardSource = { readonly shape: Shape; readonly params: readonly string[] }

/** The programs a station runs, per program the kinds of credential it may
 *  run them on (unnamed = any), and the model providers it never runs. */
export type StationAgentsFence = {
  readonly programs: readonly string[]
  readonly credentials?: Readonly<Record<string, readonly RouteCredentialKind[]>>
  readonly providers?: { readonly deny?: readonly string[] }
  readonly seats?: Readonly<Record<string, StationSeat>>
}

/** A kind of session a station spawns: its own fence and the ladder it walks. */
export type StationSeat = { readonly fence: Omit<StationAgentsFence, "seats">; readonly ladder: string }

/** `maxInputPerMillion` is USD per 1M input tokens, the unit of a catalog
 *  row's `cost.input`. A model above it, or whose catalog row reports no
 *  price, is refused on every path that picks a model for this station.
 *  `defaults` are the in-cap choices, in order, a launch falls to when the
 *  effective choice is refused. `prices` pins, by model value, the price of
 *  a declared default for when its catalog row carries none. */
export type StationModels = {
  readonly maxInputPerMillion: number
  readonly defaults: readonly AgentChoice[]
  readonly prices?: Readonly<Record<string, ModelPrice>>
}

/** USD per 1M input and output tokens. */
export type ModelPrice = { readonly input: number; readonly output: number }

export { ACTION_FIELDS, STATION_FIELDS, STATION_AGENTS_KEYS, STATION_MODELS_KEYS } from "./station-admission"

export type StationOffers = { readonly stationFailure: string }

export type CarriedTreeDeclaration = { readonly from: string; readonly slot: string; readonly requestsTo: string }

export type LoopSection<Region, Card> = {
  /** `"<n>s"` or `"<n>m"`: the first run fires at activation, the next
   *  `every` after a run completes; a failure doubles the wait. */
  every: string
  /** One pass: read `ctx`, write verbs. It never overlaps itself. When the
   *  loop stops, `ctx.signal` aborts; a pass that honours it ends the stop at
   *  once. */
  run(tend: Tend<Region, Card>, ctx: StationProps): Promise<void> | void
}

export type ActionSection<Region, Card> = {
  /** Read by people and served verbatim as the derived tool's description. */
  description: string
  /** The declared schema: the invocation's validator, the tool's schema,
   *  and — through `InferActionInput<typeof schema>` — `run`'s input type. */
  input: ActionInputSchema
  /** Publication boundary: `"station"` (or absent/`"station"`) stays local,
   *  `"all"` may cross stations, and `"user"` needs explicit delegation.
   *  Every agent invocation also needs its own exact grant. */
  access?: ActionAccess
  /** Explicitly allows authenticated agents holding a matching `for: "user"`
   *  daemon grant to invoke this action in the person's place: a user-only
   *  action, or a station-local one whose own agents keep their session
   *  route. This flag grants no authority by itself; daemon policy checks the
   *  caller's grant on every invocation. */
  delegable?: boolean
  /** A required string input field matched exactly against grant resources.
   *  Without this field, the exact resource is `@action` for every invocation. */
  grantResource?: string
  /** What the checker reads about this action when a session wearing the
   *  `callerRef` ref kind calls it, in plain words. Every other caller's call
   *  carries no policy. Absent = the checker judges it by its own rules alone. */
  policy?: ActionPolicy
  /** A boolean input field every call must set to `true`: the confirmation
   *  the station's page asks of the person before it dispatches, asked of an
   *  agent's call the same way. Tend refuses a call without it — the
   *  person's included — before the action is admitted or recorded. */
  confirm?: string
  /** What the action does beyond Tend's own state, as its station says:
   *  `"outside"` acts outside Tend (a tracker, GitHub, a machine),
   *  `"deletes"` deletes something. Core interprets neither; it lists the
   *  word so a station granting its agents reach can judge such calls. */
  effect?: ActionEffect
  /** `true` when the action only reads and changes nothing, in Tend or
   *  outside. When the checker allows an agent's call of it after the call
   *  stopped waiting, Tend runs it at once and mails the agent its answer
   *  instead of asking for the call again. */
  readOnly?: true
  /** The verb people see in ⌘K and on the page ('New worker…'): one line,
   *  at most 60 characters. Untitled = an agent's alone, never listed. */
  title?: string
  /** The station's + (one at most, and titled): what an intake answers. */
  primary?: boolean
  /** The tags every `sessions.send` made while this action runs carries,
   *  beside `via: { stationId, action }`. Absent = none. */
  mail?: ActionMailSection
  /** The body: validated input in, a JSON answer out; the same invocation
   *  id answers once. */
  run(tend: Tend<Region, Card>, input: never, ctx: ActionProps): Promise<unknown> | unknown
}

export type ActionMailSection = { tags: readonly MessageTag[] }

/** Pure and deterministic: the same ids and props answer the same tags.
 *  Called at send time for mail an agent of this station sends — directly,
 *  or through one of this station's actions. */
export type StationMailSection = {
  relations(sender: string, recipient: string, ctx: StationProps): readonly MessageTag[]
}

export type ArrivalSection<Region, Card> = {
  /** Hears the moved session after the move commits. */
  run(tend: Tend<Region, Card>, session: SessionSummary, ctx: StationProps): Promise<void> | void
}

export type StationHealthSection<Region, Card> = {
  /** Hears every machine's station health after a frame changed. */
  run(tend: Tend<Region, Card>, health: StationHealthListing, ctx: StationProps): Promise<void> | void
}

export type PromptedSection<Region, Card> = {
  /** Hears the session and the words the person's prompt carried. */
  run(tend: Tend<Region, Card>, event: { session: SessionSummary; words: string }, ctx: StationProps): Promise<void> | void
}

export type SessionCapabilityScope = { resources: string[]; operations: string[] }
export type SessionMailPolicy = "base" | "granted"
export type SessionCapabilitiesSection = {
  forSession(session: SessionSummary, ctx: StationProps): readonly SessionCapabilityScope[] | Promise<readonly SessionCapabilityScope[]>
  /** Narrows this session's direct mail reach while this station owns it.
   *  Omit to keep the ordinary base mail reach. */
  mail?(session: SessionSummary, ctx: StationProps): SessionMailPolicy | Promise<SessionMailPolicy>
}

/** One call awaiting review: the grant it rides, whole, and the call with
 *  its validated input. `call.sessionId` is the caller — a session the
 *  issuing station owns, so its transcript is the station's to read. */
export type GrantReviewRequest = {
  grant: { id: string; epoch: string; resources: string[]; operations: string[] }
  call: { sessionId: string; operation: string; resource: string; input: unknown }
}
export type GrantReviewVerdict = { allow: true } | { allow: false; reason: string }
export type GrantReviewSection<Region, Card> = {
  review(tend: Tend<Region, Card>, request: GrantReviewRequest, ctx: StationProps): GrantReviewVerdict | Promise<GrantReviewVerdict>
}

export type CheckerSection<Region, Card> = {
  check(tend: Tend<Region, Card>, request: CheckRequest, ctx: StationProps): CallVerdict | Promise<CallVerdict>
  /** Hears every session this checker judges, whole, once when the checker
   *  starts and again whenever that list changes: a session starting,
   *  moving or being archived. Runs never overlap; its failure is logged
   *  and never fails a session. */
  gated?(tend: Tend<Region, Card>, sessions: readonly GatedSession[], ctx: StationProps): Promise<void> | void
}

export type SessionLifecycleSection<Region, Card> = {
  /** Frees what the session owned, after its terminal custody stops and
   *  before the removal commits. */
  remove(
    tend: Tend<Region, Card>,
    event: { reason: SessionRemovalReason; session: SessionSummary },
    ctx: StationProps,
  ): Promise<void> | void
  /** Reprovisions what a later revive needs, before an archived record
   *  returns or before a session whose working directory is gone revives;
   *  that revive resolves the directory once more after it. */
  restore?(tend: Tend<Region, Card>, session: Omit<SessionSummary, "alive">, ctx: StationProps): Promise<void> | void
}

/** What an action says it does beyond Tend's own state. */
export type ActionEffect = "outside" | "deletes"

/** The reaches `access` names. */
export type ActionAccess = "all" | "station" | "context" | "user"

export type ActionPolicy = { readonly callerRef: string; readonly words: string }
/** Who invoked an action, from the verified wire credential, never input:
 *  an agent's station and the refs its session wears, as Tend holds them
 *  (none for a session calling from another machine). */
export type ActionCaller =
  | { kind: "user" }
  | { kind: "agent"; sessionId: string; callsign: string; stationId: string; refs: readonly SessionPeerRef[] }
/** An action's reads: the loop's props, plus the caller it is running for. */
export type ActionAgentChoice =
  | { readonly kind: "available"; readonly choice: AgentChoice; readonly preview: AgentLaunchPreview }
  | { readonly kind: "unavailable"; readonly reason: string }
  | { readonly kind: "not-requested" }

export type ActionProps = StationProps & {
  caller: ActionCaller
  /** The spawning daemon's policy choice at this action's admission, also
   * published to the board. An unrelated action still runs if resolution
   * is unavailable; a spawning action decides whether that matters. */
  agentChoice: ActionAgentChoice
  /** `stations.start` selection, stamped by the daemon for this invocation.
   * Absent from ordinary action calls. It grants no new verb. */
  start?: AgentChoice
  /** The checker's answer when the gate admitted this agent call; null when
   *  no checker judged it (a person's call, or a door the gate leaves open). */
  checked: CheckedCall | null
  /** The page the person pressed this action from, when they pressed it
   * from ⌘K: the label of the tab they were on. Absent otherwise. */
  from?: { readonly page: string }
}
/** A session as a section hears of it: its identity and whether it lives. */
export type SessionSummary = { id: string; displayName: string; subtitle?: string; refs?: SessionRef[]; alive: boolean }
/** The dispositions the one archive/delete implementation commits. */
export type SessionRemovalReason = "archive" | "delete"

/** Admitted once, then frozen: configuration is declared, never mutated. */
export const defineStation = <Region = unknown, Card = unknown>(
  config: StationConfig<Region, Card>,
): StationConfig<Region, Card> => {
  admitStation(config)
  return Object.freeze(config)
}

/** @deprecated alias, dies in the alpha after this one ships */
export const defineContext = defineStation
/** @deprecated alias, dies in the alpha after this one ships */
export type ContextConfig<R = unknown, C = unknown> = StationConfig<R, C>
