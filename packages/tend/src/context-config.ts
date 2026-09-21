/**
 * The context file's one call (§6): the sections a context declares and the
 * gate that refuses a config before it activates.
 */

import { isIconName, type IconName, type InboxKind } from "../../protocol/src/wire-vocabulary"
import { isRequiredNode, validateInputSchema, type ActionInputSchema } from "./action-schema"
import type { StationProps, SessionRef, Tend } from "./handle"
import { isMachineDeclaration, type MachineDeclaration } from "./machines"
import {
  isNonNullObject,
  isOneTrimmedLine,
  refuseUnknownKeys,
  speakably,
  wellFormedName,
} from "./refusals"
import { isSettingsSchema, type SettingsSchema } from "./settings"

export type LoopSection<Region, Card> = {
  /** `"<n>s"` or `"<n>m"` — the cadence sits beside the code it schedules. */
  every: string
  run(tend: Tend<Region, Card>, ctx: StationProps): Promise<void> | void
}

/** Who invoked this action, resolved from the verified wire credential and
 *  never from input (§6). Only the principals that authenticate an action
 *  route appear: the user through the app, and one agent session. */
export type ActionCaller =
  | { kind: "user" }
  | { kind: "agent"; sessionId: string }

/** Who may reach an action. `"station"` means the user and agents currently
 *  owned by this station; `"context"` is its older alias, kept until the
 *  alpha after this one ships. `"all"` deliberately publishes it to agents
 *  in other stations on the same daemon. Absent preserves the narrow
 *  `"station"` reach. */
export type ActionAccess = (typeof ACTION_ACCESSES)[number]

/** An action's reads: the loop's props, plus the caller it is running for. */
export type ActionProps = StationProps & { caller: ActionCaller }

const ACTION_ACCESSES = ["all", "station", "context", "user"] as const

const isActionAccess = (value: unknown): value is ActionAccess =>
  ACTION_ACCESSES.some((access) => access === value)

export type ActionSection<Region, Card> = {
  /** Read by people and served verbatim as the derived tool's description. */
  description: string
  /** Declared schema — it is also the tool schema (§5). Annotate `run`'s
   *  input with `InferActionInput<typeof schema>` (or your own shape) —
   *  the runtime validates every invocation against this declaration
   *  before `run` is called either way. */
  input: ActionInputSchema
  /** `"user"` keeps this action out of every agent's served tools;
   *  `"context"` serves it only to this context's agents; `"all"` also
   *  serves it to agents in other contexts. Absent is `"context"`. */
  access?: ActionAccess
  /** The verb people see — 'New worker…', 'Refresh' — in ⌘K and on the
   *  page. An action without one is an agent's alone and never listed. */
  title?: string
  /** The context's + (one per context): the action an intake answers. */
  primary?: boolean
  run(
    tend: Tend<Region, Card>,
    input: never,
    ctx: ActionProps,
  ): Promise<unknown> | unknown
}

/** A session as a section hears of it: its identity and whether it lives. */
export type SessionSummary = {
  id: string
  displayName: string
  subtitle?: string
  refs?: SessionRef[]
  alive: boolean
}

export type ArrivalSection<Region, Card> = {
  run(
    tend: Tend<Region, Card>,
    session: SessionSummary,
    ctx: StationProps,
  ): Promise<void> | void
}

/** Why a session is being removed — the dispositions the one
 *  archive/kill/delete implementation commits (§6). */
export type SessionRemovalReason = "archive" | "kill" | "delete"

/**
 * A context whose sessions own external resources — a managed clone, a
 * checkout — declares this one section (§6). Declaring it records the
 * context as the session's lifecycle owner at spawn; the one archive/kill/delete
 * implementation then dispatches `remove` after terminal custody stops and
 * before the disposition commits, and `restore` before an archived record
 * returns. A hook that throws or exceeds its bound refuses the verb, so
 * hooks are written idempotent and are always safe to retry.
 */
export type SessionLifecycleSection<Region, Card> = {
  remove(
    tend: Tend<Region, Card>,
    event: {
      reason: SessionRemovalReason
      session: SessionSummary
    },
    ctx: StationProps,
  ): Promise<void> | void

  restore?(
    tend: Tend<Region, Card>,
    session: Omit<SessionSummary, "alive">,
    ctx: StationProps,
  ): Promise<void> | void
}

/** One authored notification. Declare `unresolved` for attention; absent,
 * `needs` is the shipped default. `pr` remains accepted vocabulary without
 * implying attention. */
export type StationInboxItem = {
  id: string
  kind: InboxKind
  title: string
  what: string
  at: string
  source?: string
  /** Whether the row still calls for the person (D-06): the Inbox's Needs
   *  you lists unresolved rows whether or not they were read. Absent, the
   *  only `needs` defaults to open; every other kind defaults to false. A row
   *  that has settled (answered, expired, withdrawn) says `false`; a row of
   *  any kind that wants an answer says `true`. */
  unresolved?: boolean
  /** The row's Reply: a user-only action of this context, with what to
   *  send it. The Inbox offers the verb only while the row is unresolved;
   *  the action decides what the reply means and validates the request
   *  and its version — a stale reply is the action's to refuse. Absent,
   *  the row's target is where the person answers. */
  reply?: { action: string; input?: unknown }
  target?:
    | { kind: "session"; id: string }
    | { kind: "page" }
    /** Another context's desk when `context` is named; this context's
     *  otherwise. */
    | { kind: "desk"; key: string; context?: string }
}

export type StationConfig<Region = unknown, Card = unknown> = {
  /** Identity is declared, not located (§11). */
  id: string
  title: string
  /** The icon the sidebar, rail, tabs and ⌘K wear for this context: a name
   *  from `ICON_NAMES` (the kit's lucide glyphs). Absent = the renderer's
   *  fallback (ledger 177). */
  icon?: IconName
  /** Where the station runs when nothing is configured. */
  machine: MachineDeclaration
  /** What this station needs configured — the schema a hand-edited
   *  `<name>/settings.json` and the Settings sheet both answer. Absent = the
   *  station declares nothing to configure. */
  settings?: SettingsSchema
  /** Where the configured settings put the station: called once after
   *  evaluation with the admitted values; its answer replaces `machine`. */
  machineOf?: (settings: Readonly<Record<string, unknown>>) => MachineDeclaration
  loop?: LoopSection<Region, Card>
  /** Explicit synchronous projection of normalized immutable draw data.
   * Rows commit with draw. Replacing context code clears its old rows until
   * the new activation draws; read items retain the usual seven-day history. */
  inbox?: (draw: Region) => readonly StationInboxItem[]
  actions?: Record<string, ActionSection<Region, Card>>
  arrival?: ArrivalSection<Region, Card>
  sessionLifecycle?: SessionLifecycleSection<Region, Card>
}

/** The titled actions as the board lists them (ledger 177): name · title ·
 *  primary · whether the schema names a required field. Untitled actions
 *  are an agent's alone and stay off the wire. Pure over the config. */
export const stationActionFacts = (
  config: Pick<StationConfig, "actions">,
): Array<{ name: string; title: string; primary?: true; takesInput: boolean }> =>
  Object.entries(config.actions ?? {}).flatMap(([name, action]) =>
    action.title === undefined
      ? []
      : [
          {
            name,
            title: action.title,
            takesInput: Object.values(action.input).some(isRequiredNode),
            ...(action.primary === true ? { primary: true as const } : {}),
          },
        ],
  )

const CONFIG_KEYS = [
  "id",
  "title",
  "icon",
  "machine",
  "settings",
  "machineOf",
  "loop",
  "inbox",
  "actions",
  "arrival",
  "sessionLifecycle",
]
const LOOP_KEYS = ["every", "run"]
const ACTION_KEYS = ["description", "input", "access", "title", "primary", "run"]
const ARRIVAL_KEYS = ["run"]
const SESSION_LIFECYCLE_KEYS = ["remove", "restore"]

export const parseEvery = (every: unknown): number => {
  if (typeof every === "string") {
    const match = every.match(/^([1-9][0-9]*)(s|m)$/)
    if (match !== null) {
      return Number(match[1]) * (match[2] === "s" ? 1_000 : 60_000)
    }
  }
  return speakably(
    `every must be "<n>s" or "<n>m" — got ${JSON.stringify(every)}.`,
  )
}

const expectLoopSection = (loop: unknown): void => {
  if (!isNonNullObject(loop)) {
    speakably("loop must be an object: { every, run }.")
  }
  refuseUnknownKeys(loop, LOOP_KEYS, "loop")
  parseEvery(loop.every)
  if (typeof loop.run !== "function") {
    speakably("loop needs its run(tend, ctx) closure.")
  }
}

const expectActionSection = (name: string, action: unknown): void => {
  const where = `The action "${name}"`
  if (!wellFormedName.test(name)) {
    speakably(
      `The action name "${name}" cannot ride the route namespace: letters, digits, hyphens or underscores — no dots, no spaces.`,
    )
  }
  if (!isNonNullObject(action)) {
    speakably(`${where} must be an object.`)
  }
  refuseUnknownKeys(action, ACTION_KEYS, where)
  if (
    action.title !== undefined &&
    (typeof action.title !== "string" || !isOneTrimmedLine(action.title, 60))
  ) {
    speakably(`${where} title must be one trimmed line, at most 60 characters.`)
  }
  if (action.primary !== undefined && typeof action.primary !== "boolean") {
    speakably(`${where} primary must be a boolean.`)
  }
  if (action.primary === true && action.title === undefined) {
    speakably(`${where} is primary, so it needs a title — the verb the + speaks.`)
  }
  if (action.access !== undefined && !isActionAccess(action.access)) {
    speakably(`${where} access must be "all", "station", "context", or "user".`)
  }
  if (
    typeof action.description !== "string" ||
    action.description.trim().length === 0
  ) {
    speakably(`${where} needs a description — it is served verbatim as the tool's.`)
  }
  if (!isNonNullObject(action.input)) {
    speakably(`${where} needs its declared input schema.`)
  }
  try {
    validateInputSchema(action.input)
  } catch (error) {
    speakably(`${where}'s ${error instanceof Error ? error.message : String(error)}`)
  }
  if (typeof action.run !== "function") {
    speakably(`${where} needs its run(tend, input, ctx) closure.`)
  }
}

const expectActionsSection = (actions: unknown): void => {
  if (!isNonNullObject(actions)) {
    speakably("actions must be an object of named actions.")
  }
  for (const [name, action] of Object.entries(actions)) {
    expectActionSection(name, action)
  }
  const primaries = Object.entries(actions)
    .filter(([, action]) => isNonNullObject(action) && action.primary === true)
    .map(([name]) => `"${name}"`)
  if (primaries.length > 1) {
    speakably(`Only one action can be primary — got ${primaries.join(", ")}.`)
  }
}

const expectArrivalSection = (arrival: unknown): void => {
  if (!isNonNullObject(arrival) || typeof arrival.run !== "function") {
    speakably("arrival must be an object with a run(tend, session, ctx) closure.")
  }
  refuseUnknownKeys(arrival, ARRIVAL_KEYS, "arrival")
}

const expectSessionLifecycleSection = (section: unknown): void => {
  if (!isNonNullObject(section) || typeof section.remove !== "function") {
    speakably(
      "sessionLifecycle must be an object with a remove(tend, event, ctx) closure.",
    )
  }
  refuseUnknownKeys(section, SESSION_LIFECYCLE_KEYS, "sessionLifecycle")
  if (section.restore !== undefined && typeof section.restore !== "function") {
    speakably(
      "sessionLifecycle's restore must be a restore(tend, session, ctx) closure.",
    )
  }
}

export const defineStation = <Region = unknown, Card = unknown>(
  config: StationConfig<Region, Card>,
): StationConfig<Region, Card> => {
  if (!isNonNullObject(config)) {
    speakably("defineContext needs a configuration object.")
  }
  /* The rename is named where the author meets it: a pre-rename config
     hears what its section became, not the generic unknown-key refusal. */
  if (Object.hasOwn(config, "commands")) {
    speakably(
      'defineContext does not know the key "commands" anymore — context commands became actions; rename the section to "actions".',
    )
  }
  refuseUnknownKeys(config, CONFIG_KEYS, "defineContext")
  if (typeof config.id !== "string" || !wellFormedName.test(config.id)) {
    speakably(
      "A context id is required: letters, digits, hyphens or underscores — no dots, no spaces.",
    )
  }
  if (typeof config.title !== "string" || !isOneTrimmedLine(config.title, 80)) {
    speakably("A context title is required: one trimmed line, at most 80 characters.")
  }
  if (config.icon !== undefined && !isIconName(config.icon)) {
    speakably(
      `icon must be one of the kit's icon names — got ${JSON.stringify(config.icon)}.`,
    )
  }
  if (config.inbox !== undefined && typeof config.inbox !== "function") {
    speakably("inbox must be a synchronous projection: (draw) => items.")
  }
  if (!isMachineDeclaration(config.machine)) {
    speakably("machine must be written explicitly: local({...}) or ssh({...}).")
  }
  if (config.settings !== undefined && !isSettingsSchema(config.settings)) {
    speakably("settings must be a record of setting.text/list/machine/secret/switch declarations.")
  }
  if (config.machineOf !== undefined && typeof config.machineOf !== "function") {
    speakably("machineOf must be a function of the settings answering local({...}) or ssh({...}).")
  }
  if (config.machineOf !== undefined && config.settings === undefined) {
    speakably("machineOf needs settings to read; declare them or write machine alone.")
  }
  if (config.loop !== undefined) expectLoopSection(config.loop)
  if (config.actions !== undefined) expectActionsSection(config.actions)
  if (config.arrival !== undefined) expectArrivalSection(config.arrival)
  if (config.sessionLifecycle !== undefined) {
    expectSessionLifecycleSection(config.sessionLifecycle)
  }
  return Object.freeze(config)
}

/** The machine a station runs on once its settings are known: `machineOf`'s
 *  answer, proven a machine the way the literal one was, or the literal. */
export const resolveStationMachine = (
  config: Pick<StationConfig, "machine" | "machineOf">,
  settings: Readonly<Record<string, unknown>>,
): MachineDeclaration => {
  if (config.machineOf === undefined) return config.machine
  const chosen = config.machineOf(settings)
  if (!isMachineDeclaration(chosen)) {
    speakably("machineOf must answer local({...}) or ssh({...}).")
  }
  return chosen
}

/** @deprecated alias, dies in the alpha after this one ships */
export const defineContext = defineStation

export type ContextConfig<R = unknown, C = unknown> = StationConfig<R, C>

export type ContextInboxItem = StationInboxItem
