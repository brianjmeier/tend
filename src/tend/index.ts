/**
 * `tend` — the authoring surface, whole (§4–§6).
 *
 * A context file imports this module (the daemon's build resolves the bare
 * specifier here — no install step) and default-exports one value built by
 * one call: `defineContext({...})`. The parameter type below is the entire
 * contract — there are no magic export names and no implicit anything.
 * Authors write plain `async`/`await`; nothing from the daemon's insides
 * leaks through this module.
 *
 * Everything is explicit. `id`, `title`, `machine` are required; `loop`,
 * `commands`, `arrival` are the optional sections, and absence means the
 * context does not have one — never a silent default choice. `machine` is
 * always written whole: `local({ terminal })` or `ssh({ host, terminal })`,
 * both parts named every time, because a default machine is a decision Tend
 * refuses to make for you.
 *
 * Validation here is the reload gate's front line: a config this module
 * refuses fails the file's activation, and the error — always a plain
 * `Error` with a speakable message naming the field — lands on the frame.
 */

import {
  decodeToolInput,
  validateInputSchema,
  type CommandInputSchema,
  type ToolJsonSchema,
} from "./command-schema"

export type {
  CommandInputSchema,
  InferCommandInput,
  SchemaNode,
  ToolJsonSchema,
} from "./command-schema"

// ---------------------------------------------------------------------------
// The SDK handle (§5) — passed into every closure Tend calls.
// ---------------------------------------------------------------------------

/** What a spawned session runs — recorded on the session for life. */
export type Launch = {
  executable: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
}

/** One author-owned asynchronous operation hosted by a context activation. */
export type ManagedWork<T> = {
  readonly result: Promise<T>
  teardown(): void | Promise<void>
}

/**
 * The one handle, generic over YOUR draw shapes. Declare the region and
 * card types once in your context dir; both the context and the view
 * import them (type-only), and the compiler checks both halves of the
 * contract. Tend itself never reads a draw — the runtime's only demand is
 * JSON-serializable, enforced with a speakable error. The type parameters
 * default to `unknown` so untyped quick starts still work.
 */
export interface Tend<Region = unknown, Card = unknown> {
  /** Host asynchronous work for exactly this context activation. This is
   *  lifecycle machinery, not a Tend verb. */
  manage<T>(start: () => ManagedWork<T>): Promise<T>
  /** Verb: draw to the context — the region's interior. */
  draw(view: Region): Promise<void>

  sessions: {
    /** Verb: spawn a session. Records the context's machine + terminal on it. */
    spawn(input: { displayName: string; launch: Launch }): Promise<{ id: string }>
    /** Verb: kill a session — removes it from the canvas. */
    kill(id: string): Promise<void>
    /** Verb: revive a dead session — clears the terminal's remnant of it,
     *  re-runs the recorded launch: same id, same card. Reviving an
     *  alive session is a successful no-op. */
    revive(id: string): Promise<void>
    /** Verb: move a session to another context — ownership only, and legal
     *  only between contexts declaring the same machine and terminal. */
    move(id: string, contextId: string): Promise<void>
    /** Verb: update a session's card UI — the caller's slot on that card. */
    draw(id: string, card: Card): Promise<void>
    /** Verb: archive a session — off the canvas into the document's
     *  archive, record kept whole; the terminal's session is killed. */
    archive(id: string): Promise<void>
    /** Verb: restore an archived session — back onto its owning context's
     *  region, alive: false, revivable. A missing owner is a speakable
     *  error. */
    restore(id: string): Promise<void>
    /** Verb: rename a session — the display name, validated like spawn's. */
    rename(id: string, displayName: string): Promise<void>
  }
}

/** JSON Schema carried by the wire's derived tool descriptions. Draw values
 *  deliberately use `{}`: Tend transports them and never reads their shape. */
type MethodName<Value, Prefix extends string = ""> = {
  [Key in keyof Value & string]: Value[Key] extends (
    ...args: never[]
  ) => Promise<unknown>
    ? `${Prefix}${Key}`
    : Value[Key] extends object
      ? MethodName<Value[Key], `${Prefix}${Key}.`>
      : never
}[keyof Value & string]

/** Public lifecycle machinery is explicit and excluded from the verb paths. */
type TendLifecycleOnlyKey = "manage"

/** The nine public verb paths, derived from the whole interface rather than copied. */
export type TendVerbName<Handle = Tend> = MethodName<
  Omit<Handle, TendLifecycleOnlyKey>
>

export type TendToolDefinition = {
  readonly name: TendVerbName
  readonly description: string
  readonly input: ToolJsonSchema & {
    readonly type: "object"
    readonly additionalProperties: false
  }
  /** A session credential implies its own id. Only verbs carrying this
   *  projection are in an agent's direct reach. */
  readonly agent?: { readonly omit: readonly string[] }
}

const launchToolSchema = {
  type: "object",
  additionalProperties: false,
  required: ["executable"],
  properties: {
    executable: { type: "string", minLength: 1 },
    args: { type: "array", items: { type: "string" } },
    cwd: { type: "string" },
    env: {
      type: "object",
      additionalProperties: { type: "string" },
    },
  },
} as const satisfies ToolJsonSchema

const nonEmptyStringToolSchema = {
  type: "string",
  minLength: 1,
} as const satisfies ToolJsonSchema

const displayNameToolSchema = {
  type: "string",
  minLength: 1,
  maxLength: 80,
  pattern:
    "^(?![\\s\\S]*[\\u0000-\\u001f\\u007f\\u0085\\u2028\\u2029])\\S(?:[\\s\\S]*\\S)?$",
} as const satisfies ToolJsonSchema

/**
 * The SDK's verb schemas, written once beside its interface (§5). The
 * procedure table and `tools` read both consume this list; agent scope only
 * filters it and removes targets already implied by the credential.
 */
export const TEND_TOOL_DEFINITIONS = [
  {
    name: "draw",
    description: "Draw to a context's region.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["contextId", "view"],
      properties: { contextId: nonEmptyStringToolSchema, view: {} },
    },
  },
  {
    name: "sessions.spawn",
    description: "Spawn a session in a context.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["contextId", "displayName", "launch"],
      properties: {
        contextId: nonEmptyStringToolSchema,
        displayName: displayNameToolSchema,
        launch: launchToolSchema,
      },
    },
  },
  {
    name: "sessions.kill",
    description: "Kill a session and remove it from the canvas.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
    agent: { omit: ["id"] },
  },
  {
    name: "sessions.revive",
    description: "Revive a dead session from its recorded launch.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.move",
    description: "Move a session to another context.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "contextId"],
      properties: {
        id: nonEmptyStringToolSchema,
        contextId: nonEmptyStringToolSchema,
      },
    },
  },
  {
    name: "sessions.draw",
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
    name: "sessions.archive",
    description: "Archive a session off the canvas.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.restore",
    description: "Restore an archived session to the canvas.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: { id: nonEmptyStringToolSchema },
    },
  },
  {
    name: "sessions.rename",
    description: "Rename a session.",
    input: {
      type: "object",
      additionalProperties: false,
      required: ["id", "displayName"],
      properties: {
        id: nonEmptyStringToolSchema,
        displayName: displayNameToolSchema,
      },
    },
  },
] as const satisfies readonly TendToolDefinition[]

type DefinedTendVerbName = (typeof TEND_TOOL_DEFINITIONS)[number]["name"]
const toolDefinitionsCoverEveryTendVerb: Exclude<
  TendVerbName,
  DefinedTendVerbName
> extends never
  ? true
  : never = true
void toolDefinitionsCoverEveryTendVerb

/** Project targets implied by the caller without maintaining another shape. */
export const tendToolInputSchema = (
  name: TendVerbName,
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

/** Decode any built-in call from the adjacent advertised contract. */
export const decodeTendToolInput = (
  name: TendVerbName,
  input: unknown,
  omit: readonly string[] = [],
): Record<string, unknown> =>
  decodeToolInput(tendToolInputSchema(name, omit), input, name)

/** Reads are props (§5): what a closure needs to know arrives as this. */
export type ContextProps = {
  id: string
  title: string
  sessions: Array<{ id: string; displayName: string; alive: boolean }>
}

// ---------------------------------------------------------------------------
// Terminals (§10) — the adapter interface, implementable by anyone.
// ---------------------------------------------------------------------------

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
  spawn(launch: Launch): RetirableTerminalSpawn
  alive(id: TerminalSessionId): Promise<boolean>
  kill(id: TerminalSessionId): Promise<void>
  attach(id: TerminalSessionId): AttachCommand
}

// ---------------------------------------------------------------------------
// Machines (§10) — where a context runs, written explicitly in every context.
// ---------------------------------------------------------------------------

/** One already-reached daemon: local socket or the private local end of an
 *  SSH tunnel. Wire callers do not need to know which. */
export interface DaemonChannel {
  readonly socketPath: string
}

/** The daemon-side realization of a context's machine declaration. Identity
 *  is derived (`local` or strict `ssh -G` user@hostname), never authored. */
export interface Machine {
  readonly id: string
  daemon(): Promise<DaemonChannel>
  attach(sessionId: string): AttachCommand
}

/**
 * The declared machine a context file carries: hosting configuration, both
 * parts always written. Hosting reads the declaration; the §10 `Machine`
 * behavior (reach the daemon, attach through it) lives daemon-side where
 * the connections are.
 */
export type MachineDeclaration =
  | { readonly transport: "local"; readonly terminal: Terminal }
  | { readonly transport: "ssh"; readonly host: string; readonly terminal: Terminal }

const speakably = (message: string): never => {
  throw new Error(message)
}

const expectTerminal = (value: unknown, where: string): Terminal => {
  const terminal = value as Terminal | undefined
  if (
    typeof terminal !== "object" ||
    terminal === null ||
    typeof terminal.id !== "string" ||
    terminal.id.length === 0 ||
    typeof terminal.spawn !== "function" ||
    typeof terminal.alive !== "function" ||
    typeof terminal.kill !== "function" ||
    typeof terminal.attach !== "function"
  ) {
    speakably(
      `${where} needs a terminal implementing the Terminal interface — id, spawn, alive, kill, attach.`,
    )
  }
  return terminal as Terminal
}

/** This machine: the user's computer. The terminal is still yours to name. */
export const local = (options: { terminal: Terminal }): MachineDeclaration => {
  if (typeof options !== "object" || options === null) {
    speakably("local(...) needs an options object naming its terminal.")
  }
  for (const key of Object.keys(options)) {
    if (key !== "terminal") {
      speakably(`local(...) does not know the key "${key}".`)
    }
  }
  return Object.freeze({
    transport: "local" as const,
    terminal: expectTerminal(options.terminal, "local(...)"),
  })
}

/** Another machine, reached over ssh. Auth is ~/.ssh/config's business. */
export const ssh = (options: {
  host: string
  terminal: Terminal
}): MachineDeclaration => {
  if (typeof options !== "object" || options === null) {
    speakably("ssh(...) needs an options object naming its host and terminal.")
  }
  for (const key of Object.keys(options)) {
    if (key !== "host" && key !== "terminal") {
      speakably(`ssh(...) does not know the key "${key}".`)
    }
  }
  if (typeof options.host !== "string" || options.host.trim().length === 0) {
    speakably("ssh(...) needs a host.")
  }
  return Object.freeze({
    transport: "ssh" as const,
    host: options.host,
    terminal: expectTerminal(options.terminal, "ssh(...)"),
  })
}

// ---------------------------------------------------------------------------
// The context file's one call (§6).
// ---------------------------------------------------------------------------

export type LoopSection<Region, Card> = {
  /** `"<n>s"` or `"<n>m"` — the cadence sits beside the code it schedules. */
  every: string
  run(tend: Tend<Region, Card>, ctx: ContextProps): Promise<void> | void
}

export type CommandSection<Region, Card> = {
  /** Read by people and served verbatim as the derived tool's description. */
  description: string
  /** Declared schema — it is also the tool schema (§5). Annotate `run`'s
   *  input with `InferCommandInput<typeof schema>` (or your own shape) —
   *  the runtime validates every invocation against this declaration
   *  before `run` is called either way. */
  input: CommandInputSchema
  run(
    tend: Tend<Region, Card>,
    input: never,
    ctx: ContextProps,
  ): Promise<unknown> | unknown
}

export type ArrivalSection<Region, Card> = {
  run(
    tend: Tend<Region, Card>,
    session: { id: string; displayName: string; alive: boolean },
    ctx: ContextProps,
  ): Promise<void> | void
}

export type ContextConfig<Region = unknown, Card = unknown> = {
  /** Identity is declared, not located (§11). */
  id: string
  title: string
  machine: MachineDeclaration
  loop?: LoopSection<Region, Card>
  commands?: Record<string, CommandSection<Region, Card>>
  arrival?: ArrivalSection<Region, Card>
}

/**
 * Names that ride the `commands.<contextId>.<command>` route namespace and
 * the canvas: one line, no dots (the route separator), no spaces. The rule
 * is mechanical, not aesthetic — a dotted id cannot be parsed back off the
 * wire.
 */
const wellFormedName = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/

const CONFIG_KEYS = ["id", "title", "machine", "loop", "commands", "arrival"]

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

export const defineContext = <Region = unknown, Card = unknown>(
  config: ContextConfig<Region, Card>,
): ContextConfig<Region, Card> => {
  if (typeof config !== "object" || config === null) {
    speakably("defineContext needs a configuration object.")
  }
  for (const key of Object.keys(config)) {
    if (!CONFIG_KEYS.includes(key)) {
      speakably(`defineContext does not know the key "${key}".`)
    }
  }
  if (typeof config.id !== "string" || !wellFormedName.test(config.id)) {
    speakably(
      "A context id is required: letters, digits, hyphens or underscores — no dots, no spaces.",
    )
  }
  if (
    typeof config.title !== "string" ||
    config.title.trim().length === 0 ||
    config.title !== config.title.trim() ||
    config.title.length > 80 ||
    /[\r\n]/.test(config.title)
  ) {
    speakably("A context title is required: one trimmed line, at most 80 characters.")
  }
  const machine = config.machine as MachineDeclaration | undefined
  if (
    typeof machine !== "object" ||
    machine === null ||
    (machine.transport !== "local" && machine.transport !== "ssh") ||
    !Object.isFrozen(machine)
  ) {
    speakably("machine must be written explicitly: local({...}) or ssh({...}).")
  }
  if (config.loop !== undefined) {
    if (typeof config.loop !== "object" || config.loop === null) {
      speakably("loop must be an object: { every, run }.")
    }
    for (const key of Object.keys(config.loop)) {
      if (key !== "every" && key !== "run") {
        speakably(`loop does not know the key "${key}".`)
      }
    }
    parseEvery(config.loop.every)
    if (typeof config.loop.run !== "function") {
      speakably("loop needs its run(tend, ctx) closure.")
    }
  }
  if (config.commands !== undefined) {
    if (typeof config.commands !== "object" || config.commands === null) {
      speakably("commands must be an object of named commands.")
    }
    for (const [name, command] of Object.entries(config.commands)) {
      if (!wellFormedName.test(name)) {
        speakably(
          `The command name "${name}" cannot ride the route namespace: letters, digits, hyphens or underscores — no dots, no spaces.`,
        )
      }
      if (typeof command !== "object" || command === null) {
        speakably(`The command "${name}" must be an object.`)
      }
      for (const key of Object.keys(command)) {
        if (key !== "description" && key !== "input" && key !== "run") {
          speakably(`The command "${name}" does not know the key "${key}".`)
        }
      }
      if (
        typeof command.description !== "string" ||
        command.description.trim().length === 0
      ) {
        speakably(
          `The command "${name}" needs a description — it is served verbatim as the tool's.`,
        )
      }
      if (typeof command.input !== "object" || command.input === null) {
        speakably(`The command "${name}" needs its declared input schema.`)
      }
      try {
        validateInputSchema(command.input)
      } catch (error) {
        speakably(
          `The command "${name}"'s ${error instanceof Error ? error.message : String(error)}`,
        )
      }
      if (typeof command.run !== "function") {
        speakably(`The command "${name}" needs its run(tend, input, ctx) closure.`)
      }
    }
  }
  if (config.arrival !== undefined) {
    if (
      typeof config.arrival !== "object" ||
      config.arrival === null ||
      typeof (config.arrival as { run?: unknown }).run !== "function"
    ) {
      speakably("arrival must be an object with a run(tend, session, ctx) closure.")
    }
    for (const key of Object.keys(config.arrival)) {
      if (key !== "run") {
        speakably(`arrival does not know the key "${key}".`)
      }
    }
  }
  return Object.freeze(config)
}
