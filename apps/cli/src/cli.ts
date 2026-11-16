
import { readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

import { MachineUnavailable } from "../../daemon/src/machines/machine-failures"
import { remoteDaemonSocketPathForUid } from "../../daemon/src/machines/remote-daemon-plan"
import type { WireSnapshot } from "../../daemon/src/state/state-document"
import { DAEMON_LOG_FILENAME } from "../../../packages/protocol/src/daemon-log"
import { createStreamObjectConsumer, STREAM_BOARD_MAX_BYTES } from "../../../packages/protocol/src/stream-objects"
import { SEND_DELIVERIES } from "../../../packages/tend/src/catalogue"

import { nodeRollbackIo, runTendRollback } from "./rollback"
import { answerText, EXIT_OK, EXIT_REFUSED, EXIT_UNREACHABLE, EXIT_USAGE, kindOf, openTendApi, refusalLine, refusalOf, sessionSpeaker, STATUS_READ_MS, USER, type MalformedCredential, type Speaker, type UnixFetch } from "./tend-api"

export type CliIo = {
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
  readonly env: Readonly<Record<string, string | undefined>>
  readonly tty?: boolean
  readonly fetch?: UnixFetch
  readonly startTimer: (ms: number, onDue: () => void) => () => void
  readonly invocationId: () => string
  readonly now: () => number
  readonly platform?: string
  readonly uid?: number
}

export { EXIT_OK, EXIT_REFUSED, EXIT_UNREACHABLE, EXIT_USAGE }
/** The daemon is still working on the call when the shell's patience ends. */
export const EXIT_STILL_RUNNING = 3

const DIAGNOSE_DEFAULT_LINES = 100

const lastLines = (text: string, count: number): string[] => {
  const lines = text.split("\n")
  if (lines.at(-1) === "") lines.pop()
  return lines.slice(-count)
}

const CLI_PATIENCE_MS = 60_000
const CHANNEL_PATIENCE_MS = 2_000_000_000

export const STILL_RUNNING_OPENING = "still running — the daemon is working on "

class StillRunning extends Error {
  constructor(name: string, patienceMs: number, invocationId: string | undefined) {
    super(
      `${STILL_RUNNING_OPENING}${name} after ${Math.round(patienceMs / 1000)}s${
        invocationId === undefined
          ? "; call it again"
          : ` and keeps going; run the same command with --invocation-id ${invocationId} to wait for its answer (add --deadline <ms> to wait longer)`
      }`,
    )
  }
}

export const USAGE = `tend — Tend's daemon from a shell

  tend health                              the daemon's build and status
  tend tools [name]                        the catalogue, or one entry's input schema
  tend call <name> [--input <json>] [k=v…] any procedure — a verb, a read, actions.<ctx>.<name>
  tend call <name> '<json>'                the same, the lone JSON object as its input
  tend board                               one board snapshot
  tend comments [<board>] [--session <id>] [--station <id>] [--state open|resolved|all]
                                           the person's sent comments on a board (open by default)
  tend reply <board> <comment> <body…> [--session <id>] [--station <id>]
                                           a reply under a sent comment, in your hand
  tend resolve <board> <comment> [--session <id>] [--station <id>]
  tend sessions [--station <id>]           every session, flat
  tend spawn <station> <name> [--prompt <text>] [--cwd <dir>] [--model <provider/id>] [--thinking <level>]
  tend send <session> --delivery queue|one-by-one|steer --when now|running [--request-id <key>] <body…>
                                           mail to a session; the key makes a retry the same send
  tend prompt <session> --delivery queue|steer <message…>
  tend action <station> <name> [--input <json>] [k=v…]
  tend action <station> <name> '<json>'
  tend draw <station> --input <json>
  tend gateway                             the phone gateway: address, code, paired phones
  tend mcp                                 this session's catalogue as an MCP server on stdio
  tend hook claude-code                    asks Tend's permission gate about the tool call on stdin (a PreToolUse hook)
                                           (needs TEND_SESSION_TOKEN; never speaks as the user)
  tend diagnose [--lines <n>] [--export <file>]
                                           the daemon log's tail (default 100 lines); --export also
                                           writes the tail and the daemon's trace capture as JSON
  tend update status                       the update line the Tend app shows on the board
  tend update install [<build>]            install the ready build as the app's Install press does:
                                           it waits for idle conversations, then switches
  tend update switch [<build>]             switch to the build that waits now, as Switch now does
  tend rollback [--yes]                    return this Mac and its remotes to the build before the last
                                           install; says what will be lost, acts only with --yes

  --socket <path>        the daemon socket (default: this machine's; TEND_SOCKET overrides)
  --token <token>        speak as a Tend session (default: TEND_SESSION_TOKEN; none = the user)
  --invocation-id <id>   the replay key for a verb or action (default: minted per call)
  --deadline <ms>        how long the shell waits for the answer (default 60000)
  k=v pairs are JSON when they parse, strings otherwise.
  Answers are JSON on stdout. Exit 1 = the daemon refused, 2 = no daemon.
`

export const defaultSocketPath = (io: Pick<CliIo, "env" | "platform" | "uid">): string => {
  const configured = io.env.TEND_SOCKET
  if (configured !== undefined && configured.length > 0) return configured
  const platform = io.platform ?? process.platform
  if (platform === "darwin") {
    return join(
      homedir(),
      "Library",
      "Application Support",
      "dev.michiadas.tend",
      "tend.sock",
    )
  }
  const uid = io.uid ?? process.getuid?.() ?? 0
  return remoteDaemonSocketPathForUid(uid)
}

type Parsed = {
  readonly positional: string[]
  readonly flags: Map<string, string>
  readonly pairs: Record<string, unknown>
}

const FLAGS_WITH_VALUES = new Set([
  "socket",
  "session",
  "state",
  "token",
  "invocation-id",
  "request-id",
  "delivery",
  "when",
  "deadline",
  "input",
  "station",
  "prompt",
  "cwd",
  "model",
  "thinking",
  "lines",
  "export",
])

const jsonOrString = (raw: string): unknown => {
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return raw
  }
}

export const parseArguments = (argv: readonly string[]): Parsed => {
  const positional: string[] = []
  const flags = new Map<string, string>()
  const pairs: Record<string, unknown> = {}
  let literal = false
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!
    if (literal) {
      positional.push(argument)
      continue
    }
    if (argument === "--") {
      literal = true
      continue
    }
    if (argument.startsWith("--")) {
      const body = argument.slice(2)
      const equals = body.indexOf("=")
      const spelled = equals === -1 ? body : body.slice(0, equals)
      const name = spelled === "context" ? "station" : spelled
      if (!FLAGS_WITH_VALUES.has(name)) {
        throw new UsageError(`Unknown option --${spelled}.`)
      }
      const value = equals === -1 ? argv[++index] : body.slice(equals + 1)
      if (value === undefined) throw new UsageError(`--${spelled} needs a value.`)
      flags.set(name, value)
      continue
    }
    const equals = argument.indexOf("=")
    if (equals > 0 && /^[A-Za-z_][A-Za-z0-9_.]*$/.test(argument.slice(0, equals))) {
      pairs[argument.slice(0, equals)] = jsonOrString(argument.slice(equals + 1))
      continue
    }
    positional.push(argument)
  }
  return { positional, flags, pairs }
}

class UsageError extends Error {}

const inputFrom = (parsed: Parsed): Record<string, unknown> => {
  const raw = parsed.flags.get("input")
  let base: Record<string, unknown> = {}
  if (raw !== undefined) {
    let value: unknown
    try {
      value = JSON.parse(raw) as unknown
    } catch {
      throw new UsageError("--input must be a JSON object.")
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new UsageError("--input must be a JSON object.")
    }
    base = value as Record<string, unknown>
  }
  return { ...base, ...parsed.pairs }
}

const flattenSessions = (snapshot: WireSnapshot, stationId?: string) =>
  snapshot.stations
    .filter((station) => stationId === undefined || station.id === stationId)
    .flatMap((station) =>
      station.sessions.map((session) => ({
        id: session.id,
        station: station.id,
        displayName: session.displayName,
        alive: session.alive,
        machine: session.machine,
        ...(session.conversation === undefined
          ? { run: "terminal" }
          : {
              run: "conversation",
              status: session.conversation.status,
              revision: session.conversation.revision,
              ...(session.conversation.model === undefined
                ? {}
                : { model: session.conversation.model }),
              ...(session.conversation.movedFor === undefined
                ? {}
                : { movedFor: session.conversation.movedFor, statusLine: session.conversation.statusLine }),
              ...(session.conversation.boards === undefined
                ? {}
                : { boards: session.conversation.boards }),
            }),
      })),
    )

const updateLineOf = (answer: unknown): string => {
  const line = typeof answer === "object" && answer !== null ? (answer as { line?: unknown }).line : undefined
  if (typeof line !== "string") throw new Error("The daemon's update status is unreadable.")
  return line
}

const extra = (parsed: Parsed, usage: string, argument: string): UsageError => {
  const command = `tend ${parsed.positional[0]}`
  const takes = usage.slice(command.length + 1)
  const hint = usage.includes("[--input <json>]") ? " Pass input with --input '<json>' or k=v." : ""
  return new UsageError(
    `${command} takes ${takes.length === 0 ? "no arguments" : takes}; '${argument}' is extra.${hint}`,
  )
}

const need = (parsed: Parsed, usage: string, least: number, most = least): string[] => {
  const given = parsed.positional.slice(1)
  if (given.length < least) throw new UsageError(usage)
  if (given.length > most) throw extra(parsed, usage, given[most]!)
  return given
}

const jsonObjectOf = (raw: string): Record<string, unknown> | undefined => {
  let value: unknown
  try {
    value = JSON.parse(raw) as unknown
  } catch {
    return undefined
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

const needWithInput = (
  parsed: Parsed,
  usage: string,
  count: number,
): { readonly given: string[]; readonly input: Record<string, unknown> } => {
  const given = parsed.positional.slice(1)
  const lone = given.length === count + 1 && !parsed.flags.has("input") ? jsonObjectOf(given[count]!) : undefined
  if (lone !== undefined) return { given: given.slice(0, count), input: { ...lone, ...parsed.pairs } }
  return { given: need(parsed, usage, count), input: inputFrom(parsed) }
}

export const runTendCli = async (
  argv: readonly string[],
  io: CliIo,
): Promise<number> => {
  const print = (value: unknown) => io.stdout(`${answerText(value, io.tty === true)}\n`)
  const fail = (message: string, status: number): number => {
    io.stderr(`tend: ${message}\n`)
    return status
  }
  let parsed: Parsed
  try {
    parsed = parseArguments(argv)
  } catch (error) {
    io.stderr(`tend: ${(error as Error).message}\n${USAGE}`)
    return EXIT_USAGE
  }
  const command = parsed.positional[0]
  if (command === undefined || command === "help" || command === "--help") {
    io.stdout(USAGE)
    return command === undefined ? EXIT_USAGE : EXIT_OK
  }

  const socketPath = parsed.flags.get("socket") ?? defaultSocketPath(io)
  const token = parsed.flags.get("token") ?? io.env.TEND_SESSION_TOKEN
  let speaker: Speaker
  try {
    speaker = token === undefined ? USER : sessionSpeaker(token)
  } catch (error) {
    return fail((error as MalformedCredential).message, EXIT_USAGE)
  }
  const deadlineRaw = parsed.flags.get("deadline")
  const deadlineMs = deadlineRaw === undefined ? undefined : Number(deadlineRaw)
  if (deadlineMs !== undefined && (!Number.isSafeInteger(deadlineMs) || deadlineMs <= 0)) {
    return fail("--deadline must be a positive number of milliseconds.", EXIT_USAGE)
  }
  const api = openTendApi({ socketPath, speaker, now: io.now, startTimer: io.startTimer, fetch: io.fetch ?? (fetch as UnixFetch), report: undefined })
  const fetchUnix = api.fetch
  const mint = () => parsed.flags.get("invocation-id") ?? io.invocationId()

  const boardAddress = (): { session?: string; station?: string } => {
    const session = parsed.flags.get("session")
    const station = parsed.flags.get("station")
    return {
      ...(session === undefined ? {} : { session }),
      ...(station === undefined ? {} : { station }),
    }
  }


  const invoke = async (name: string, input: Record<string, unknown>): Promise<unknown> => {
    const patience = deadlineMs ?? CLI_PATIENCE_MS
    const hangUp = new AbortController()
    const call = api.call(name, input, { mint, deadlineMs: CHANNEL_PATIENCE_MS, signal: hangUp.signal })
    const overdue = Promise.withResolvers<never>()
    const stopTimer = io.startTimer(patience, () =>
      overdue.reject(new StillRunning(name, patience, call.invocationId)),
    )
    try {
      return await Promise.race([
        call.answer.catch((error: unknown) => {
          if (hangUp.signal.aborted) return new Promise<never>(() => {})
          throw error
        }),
        overdue.promise,
      ])
    } finally {
      stopTimer()
      hangUp.abort()
    }
  }

  const health = async (): Promise<unknown> => {
    const response = await fetchUnix("http://tend.local/v1/health", {
      unix: socketPath,
    }).catch(() => {
      throw new MachineUnavailable({ machineId: "local" })
    })
    if (!response.ok) throw new Error(`The daemon answered ${response.status}.`)
    return response.json()
  }

  const firstSnapshot = async (): Promise<WireSnapshot> => {
    const patience = deadlineMs ?? CLI_PATIENCE_MS
    const hangUp = new AbortController()
    const answer = Promise.withResolvers<WireSnapshot>()
    const stopTimer = io.startTimer(patience, () =>
      answer.reject(new StillRunning("the board snapshot", patience, undefined)),
    )
    const consumer = createStreamObjectConsumer({
      timers: {
        setTimeout: (callback, delayMs) => io.startTimer(delayMs, callback),
        clearTimeout: handle => (handle as () => void)(),
      },
      allowTruncatedClose: true,
      maxObjectBytes: STREAM_BOARD_MAX_BYTES,
      onObject: (value) => {
        const event = value as { type?: unknown; snapshot?: unknown }
        if (event.type === "snapshot") answer.resolve(event.snapshot as WireSnapshot)
      },
      onFailure: (error) => answer.reject(new Error(`The board stream refused its snapshot: ${error.message}`)),
      onClosed: (reason) =>
        answer.reject(
          new Error(
            reason === undefined
              ? "The board stream closed before a snapshot."
              : `The board stream closed before a snapshot: ${reason.message}`,
          ),
        ),
    })
    const read = async () => {
      const response = await fetchUnix("http://tend.local/v1/board/stream", {
        unix: socketPath,
        signal: hangUp.signal,
      }).catch(() => {
        throw new MachineUnavailable({ machineId: "local" })
      })
      if (!response.ok || response.body === null) {
        throw new Error(`The board stream answered ${response.status}.`)
      }
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return consumer.closed()
        await consumer.receive(value)
      }
    }
    read().catch(answer.reject)
    try {
      return await answer.promise
    } finally {
      stopTimer()
      hangUp.abort()
      consumer.cancel()
    }
  }

  const diagnose = async (): Promise<number> => {
    const linesRaw = parsed.flags.get("lines")
    const lines = linesRaw === undefined ? DIAGNOSE_DEFAULT_LINES : Number(linesRaw)
    if (!Number.isSafeInteger(lines) || lines <= 0) {
      return fail("--lines must be a positive number.", EXIT_USAGE)
    }
    const logPath = join(dirname(socketPath), DAEMON_LOG_FILENAME)
    let tail: string[] | undefined
    let logProblem: string | undefined
    try {
      tail = lastLines(await readFile(logPath, "utf8"), lines)
    } catch (error) {
      logProblem =
        (error as NodeJS.ErrnoException)?.code === "ENOENT"
          ? `no ${DAEMON_LOG_FILENAME} at ${logPath}`
          : `could not read ${logPath}: ${error instanceof Error ? error.message : String(error)}`
    }
    let daemon: unknown = null
    let daemonProblem: string | undefined
    try {
      await health()
      daemon = await api.read("diagnostics.read", {}, STATUS_READ_MS)
    } catch (error) {
      const refusal = refusalOf(error, socketPath)
      daemonProblem = refusal.isUnreachable ? `no daemon at ${socketPath}` : refusal.sentence
    }
    if (tail === undefined && daemon === null) {
      return fail(`${logProblem}; ${daemonProblem}.`, EXIT_UNREACHABLE)
    }
    if (tail !== undefined) io.stdout(tail.length === 0 ? "" : `${tail.join("\n")}\n`)
    else io.stderr(`tend: ${logProblem}\n`)
    if (daemonProblem !== undefined) {
      io.stderr(`tend: ${daemonProblem}; the trace capture was not exported.\n`)
    }
    const exportPath = parsed.flags.get("export")
    if (exportPath !== undefined) {
      const bundle = {
        exportedAt: new Date(io.now()).toISOString(),
        socketPath,
        logPath,
        logTail: tail ?? null,
        daemon,
      }
      await writeFile(exportPath, `${JSON.stringify(bundle, null, 2)}\n`, { mode: 0o600 })
      const records = (daemon as { traces?: { records?: unknown[] } } | null)?.traces?.records
      io.stderr(
        `tend: wrote ${exportPath}${Array.isArray(records) ? ` (${records.length} trace records)` : ""}\n`,
      )
    }
    return EXIT_OK
  }

  try {
    if (command === "diagnose") return await diagnose()
    const reached = await health()
    switch (command) {
      case "health": {
        need(parsed, "tend health", 0)
        print(reached)
        return EXIT_OK
      }
      case "tools": {
        const [name] = need(parsed, "tend tools [name]", 0, 1)
        const entries = await api.catalogue()
        if (name === undefined) {
          if (io.tty === true) {
            const width = Math.max(...entries.map((entry) => entry.name.length))
            io.stdout(
              `${entries
                .map(
                  (entry) =>
                    `${entry.name.padEnd(width)}  ${kindOf(entry.name).padEnd(4)}  ${entry.description}`,
                )
                .join("\n")}\n`,
            )
          } else {
            print(entries)
          }
          return EXIT_OK
        }
        const entry = entries.find((candidate) => candidate.name === name)
        if (entry === undefined) return fail(`No procedure "${name}" in the catalogue.`, EXIT_REFUSED)
        print(entry)
        return EXIT_OK
      }
      case "call": {
        const { given: [name], input } = needWithInput(parsed, "tend call <name> [--input <json>] [k=v…]", 1)
        print(await invoke(name!, input))
        return EXIT_OK
      }
      case "board": {
        need(parsed, "tend board", 0)
        print(await firstSnapshot())
        return EXIT_OK
      }
      case "comments": {
        const [board] = need(parsed, "tend comments [<board>]", 0, 1)
        const state = parsed.flags.get("state")
        print(
          await invoke("board.comments.list", {
            ...boardAddress(),
            ...(board === undefined ? {} : { board }),
            ...(state === undefined ? {} : { state }),
          }),
        )
        return EXIT_OK
      }
      case "reply": {
        const [board, comment, ...words] = need(parsed, "tend reply <board> <comment> <body…>", 3, Infinity)
        print(await invoke("board.comments.reply", { ...boardAddress(), board, comment, body: words.join(" ") }) ?? {})
        return EXIT_OK
      }
      case "resolve": {
        const [board, comment] = need(parsed, "tend resolve <board> <comment>", 2)
        print(await invoke("board.comments.resolve", { ...boardAddress(), board, comment }) ?? {})
        return EXIT_OK
      }
      case "sessions": {
        need(parsed, "tend sessions", 0)
        print(flattenSessions(await firstSnapshot(), parsed.flags.get("station")))
        return EXIT_OK
      }
      case "spawn": {
        const [stationId, displayName] = need(
          parsed,
          "tend spawn <station> <name> [--prompt <text>] [--cwd <dir>] [--model <provider/id>] [--thinking <level>]",
          2,
        )
        const model = parsed.flags.get("model")
        const slash = model?.indexOf("/") ?? -1
        if (model !== undefined && slash <= 0) {
          throw new UsageError("--model must be <provider>/<modelId>.")
        }
        const prompt = parsed.flags.get("prompt")
        const cwd = parsed.flags.get("cwd")
        const thinkingLevel = parsed.flags.get("thinking")
        print(
          await invoke("sessions.spawn", {
            stationId,
            displayName,
            conversation: {
              keepAlive: false,
              ...(prompt === undefined ? {} : { prompt }),
              ...(cwd === undefined ? {} : { cwd }),
              ...(model === undefined
                ? {}
                : {
                    model: {
                      provider: model.slice(0, slash),
                      modelId: model.slice(slash + 1),
                    },
                  }),
              ...(thinkingLevel === undefined ? {} : { thinkingLevel }),
            },
          }),
        )
        return EXIT_OK
      }
      case "send": {
        const usage = "tend send <session> --delivery queue|one-by-one|steer --when now|running [--request-id <key>] <body…>"
        const [id, ...words] = need(parsed, usage, 2, Infinity)
        const delivery = SEND_DELIVERIES.find((candidate) => candidate === parsed.flags.get("delivery"))
        if (delivery === undefined) throw new UsageError(`${usage} — delivery is required: queue, one-by-one or steer.`)
        const when = parsed.flags.get("when")
        if (when !== "now" && when !== "running") throw new UsageError(`${usage} — when is required: now or running.`)
        print(await invoke("sessions.send", { id, body: words.join(" "), delivery, when, requestId: parsed.flags.get("request-id") ?? mint() }))
        return EXIT_OK
      }
      case "prompt": {
        const usage = "tend prompt <session> --delivery queue|steer <message…>"
        const [id, ...words] = need(parsed, usage, 2, Infinity)
        const delivery = parsed.flags.get("delivery")
        if (delivery !== "queue" && delivery !== "steer") throw new UsageError(`${usage} — delivery is required: queue or steer.`)
        const message = words.join(" ")
        print(await invoke("sessions.prompt", { id, message, delivery, recall: message }))
        return EXIT_OK
      }
      case "action": {
        const {
          given: [stationId, name],
          input,
        } = needWithInput(parsed, "tend action <station> <name> [--input <json>] [k=v…]", 2)
        print(await invoke(`actions.${stationId}.${name}`, input))
        return EXIT_OK
      }
      case "update": {
        const usage = "tend update status | tend update install|switch [<build>]"
        const [what, build] = need(parsed, usage, 1, 2)
        if (what === "status" && build === undefined) {
          io.stdout(`${updateLineOf(await api.read("updates.status", {}, STATUS_READ_MS))}\n`)
          return EXIT_OK
        }
        if (what !== "install" && what !== "switch") throw new UsageError(usage)
        print(await invoke(`updates.${what}`, build === undefined ? {} : { build }))
        return EXIT_OK
      }
      case "gateway": {
        need(parsed, "tend gateway", 0)

        print(await api.read("gateway.status", {}, STATUS_READ_MS))
        return EXIT_OK
      }
      case "draw": {
        const [stationId] = need(parsed, "tend draw <station> --input <json>", 1)
        const view = parsed.flags.get("input")
        if (view === undefined) throw new UsageError("tend draw needs --input <json>.")
        print(await invoke("draw", { stationId, view: JSON.parse(view) as unknown }))
        return EXIT_OK
      }
      default:
        throw new UsageError(`Unknown command "${command}".`)
    }
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`tend: ${error.message}\n${USAGE}`)
      return EXIT_USAGE
    }
    if (error instanceof StillRunning) {
      return fail(error.message, EXIT_STILL_RUNNING)
    }
    const refusal = refusalOf(error, socketPath)
    return fail(refusalLine(refusal), refusal.isUnreachable ? EXIT_UNREACHABLE : EXIT_REFUSED)
  }
}

const startProcessTimer = (ms: number, onDue: () => void): (() => void) => {
  const timer = setTimeout(onDue, ms)
  return () => clearTimeout(timer)
}


const runTendMcpInProcess = async (argv: readonly string[]): Promise<number> => {
  if (argv.length > 0) {
    process.stderr.write(`tend: tend mcp takes no arguments.\n${USAGE}`)
    return EXIT_USAGE
  }
  const [{ runTendMcp }, { StdioServerTransport }] = await Promise.all([
    import("./mcp"),
    import("@modelcontextprotocol/server/stdio"),
  ])
  return runTendMcp({
    env: process.env,
    socketPath: defaultSocketPath({ env: process.env }),
    fetch: fetch as UnixFetch,
    stderr: (text) => {
      process.stderr.write(text)
    },
    transport: new StdioServerTransport(process.stdin, process.stdout),
    startTimer: startProcessTimer,
    invocationId: () => crypto.randomUUID(),
    now: () => Date.now(),
  })
}

const runTendHookInProcess = async (argv: readonly string[]): Promise<number> => {
  const { runTendHook } = await import("./hook")
  return runTendHook(argv, {
    env: process.env,
    socketPath: defaultSocketPath({ env: process.env }),
    fetch: fetch as UnixFetch,
    stdin: () => Bun.stdin.text(),
    stdout: (text) => {
      process.stdout.write(text)
    },
    stderr: (text) => {
      process.stderr.write(text)
    },
    startTimer: startProcessTimer,
    now: () => Date.now(),
  })
}

/** The process-bound form: argv in, exit status out, the terminal as io. */
export const runTendCliInProcess = (argv: readonly string[]): Promise<number> =>
  argv[0] === "mcp"
    ? runTendMcpInProcess(argv.slice(1))
    : argv[0] === "hook"
    ? runTendHookInProcess(argv.slice(1))
    : argv[0] === "rollback"
    ? runTendRollback(argv.slice(1), nodeRollbackIo())
    : runTendCli(argv, {
        stdout: (text) => {
          process.stdout.write(text)
        },
        stderr: (text) => {
          process.stderr.write(text)
        },
        env: process.env,
        tty: process.stdout.isTTY === true,
        startTimer: startProcessTimer,
        invocationId: () => crypto.randomUUID(),
        now: () => Date.now(),
      })
