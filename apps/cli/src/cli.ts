/**
 * `tend` — the catalogue, projected a third time.
 *
 * The daemon already describes every verb, read, and station action to two
 * callers: the agent (as tools) and the app (as affordances). This is the
 * same catalogue for a shell: a cron job, an alias, another agent, a person
 * at a terminal. Nothing here decides anything — every command is one wire
 * call on the user-private socket, so a call without a credential is the
 * user (the daemon's own rule), and the answer is printed as the daemon
 * gave it. Projections never fork behavior.
 *
 * Verbs carry a minted invocationId so a retried shell command replays the
 * stored answer instead of acting twice; reads carry none. Which is which
 * comes from the catalogue's own source (`TEND_TOOL_DEFINITIONS`, pinned to
 * the interface), never guessed — an action (`actions.<station>.<name>`) is
 * always an invocation.
 *
 * Pure: `runTendCli(argv, io)` takes its fetch, environment, and output as
 * inputs and returns an exit status, so the whole surface is testable
 * without a socket. `cli-entry.ts` binds it to the process.
 */

import { readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

import { createDaemonChannelClient } from "../../daemon/src/transport/daemon-channel-client"
import { isMachineUnavailable, MachineUnavailable } from "../../daemon/src/machines/machine-failures"
import { remoteDaemonSocketPathForUid } from "../../daemon/src/machines/remote-daemon-plan"
import type { WireSnapshot } from "../../daemon/src/state/state-document"
import { TEND_TOOL_DEFINITIONS } from "../../../packages/tend/src/index"
import { DAEMON_LOG_FILENAME } from "../../../packages/protocol/src/daemon-log"
import { createStreamObjectConsumer, STREAM_BOARD_MAX_BYTES } from "../../../packages/protocol/src/stream-objects"

/** The reads, by the catalogue's own source: a read carries no replay key.
 *  Everything else — verbs and every `actions.*` — is an invocation. */
const READS: ReadonlySet<string> = new Set(
  TEND_TOOL_DEFINITIONS.filter((entry) => entry.kind === "read").map((entry) => entry.name),
)

type UnixFetch = (
  input: string | URL | Request,
  init: RequestInit & { readonly unix: string },
) => Promise<Response>

export type CliIo = {
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
  readonly env: Readonly<Record<string, string | undefined>>
  /** Pretty JSON for a person, one line for a pipe. */
  readonly tty?: boolean
  readonly fetch?: UnixFetch
  /** Arms the shell's patience: `onDue` runs once after `ms`, unless the
   *  returned stop runs first. */
  readonly startTimer: (ms: number, onDue: () => void) => () => void
  /** Mints the invocation id a verb is stamped with when no flag names one. */
  readonly invocationId: () => string
  /** The instant a diagnose export is stamped with. */
  readonly now: () => number
  readonly platform?: string
  readonly uid?: number
}

export const EXIT_OK = 0
export const EXIT_REFUSED = 1
export const EXIT_UNREACHABLE = 2
export const EXIT_USAGE = 64
/** The daemon is still working on the call when the shell's patience ends. */
export const EXIT_STILL_RUNNING = 3

/** How much of the daemon log `tend diagnose` prints by default. */
const DIAGNOSE_DEFAULT_LINES = 100

const lastLines = (text: string, count: number): string[] => {
  const lines = text.split("\n")
  if (lines.at(-1) === "") lines.pop()
  return lines.slice(-count)
}

/** How long a bare call waits before saying so (--deadline overrides). */
const CLI_PATIENCE_MS = 60_000
/** The channel client's own bound, pushed past any shell's patience so the
 *  shell's timer speaks first. */
const CHANNEL_PATIENCE_MS = 2_000_000_000

/** The daemon's Pi adapter reads this opening to know the call is still
 *  being worked on, not lost (pi-extension.ts STILL_RUNNING_OPENING). */
export const STILL_RUNNING_OPENING = "still running — the daemon is working on "

class StillRunning extends Error {
  constructor(name: string, patienceMs: number, invocationId: string | undefined) {
    super(
      `${STILL_RUNNING_OPENING}${name} after ${Math.round(patienceMs / 1000)}s; ${
        invocationId === undefined ? "call it again" : `read the board for its answer (invocation ${invocationId})`
      }`,
    )
  }
}

export const USAGE = `tend — Tend's daemon from a shell

  tend health                              the daemon's build and status
  tend tools [name]                        the catalogue, or one entry's input schema
  tend call <name> [--input <json>] [k=v…] any procedure — a verb, a read, actions.<ctx>.<name>
  tend board                               one board snapshot
  tend comments [<board>] [--session <id>] [--station <id>] [--state open|resolved|all]
                                           the person's sent comments on a board (open by default)
  tend reply <board> <comment> <body…> [--session <id>] [--station <id>]
                                           a reply under a sent comment, in your hand
  tend resolve <board> <comment> [--session <id>] [--station <id>]
  tend sessions [--station <id>]           every session, flat
  tend spawn <station> <name> [--prompt <text>] [--cwd <dir>] [--model <provider/id>] [--thinking <level>]
  tend send <session> --delivery queue|steer <body…>   mail to a session
  tend prompt <session> <message…> [--mode steer|followUp]
  tend action <station> <name> [--input <json>] [k=v…]
  tend draw <station> --input <json>
  tend gateway                             the phone gateway: address, code, paired phones
  tend diagnose [--lines <n>] [--export <file>]
                                           the daemon log's tail (default 100 lines); --export also
                                           writes the tail and the daemon's trace capture as JSON

  --socket <path>        the daemon socket (default: this machine's; TEND_SOCKET overrides)
  --token <token>        speak as a Tend session (default: TEND_SESSION_TOKEN; none = the user)
  --invocation-id <id>   the replay key for a verb or action (default: minted per call)
  --deadline <ms>        how long a parked read (sessions.await) may wait
  k=v pairs are JSON when they parse, strings otherwise.
  Answers are JSON on stdout. Exit 1 = the daemon refused, 2 = no daemon.
`

/** Where this machine's daemon listens: the app's data directory on macOS,
 *  the provisioned root elsewhere (machine-provisioner's `/tmp/tend-daemon-<uid>`). */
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
  "delivery",
  "deadline",
  "input",
  "station",
  "prompt",
  "cwd",
  "model",
  "thinking",
  "mode",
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

/** `--flag value`, `--flag=value`, `k=v` input pairs, and bare positionals.
 *  A `--` ends flag parsing so a message may begin with a dash. */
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
      /* `--context` is `--station` as it was spelled before the rename. */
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

type CatalogueEntry = {
  readonly name: string
  readonly description: string
  readonly input: unknown
}

/** The daemon's entries, as given — a wrapper reads them whole. */
const decodeCatalogue = (answer: unknown): CatalogueEntry[] => {
  const tools = (answer as { tools?: unknown } | null)?.tools
  if (!Array.isArray(tools)) throw new Error("The daemon's catalogue is unreadable.")
  return tools.flatMap((entry): CatalogueEntry[] => {
    if (typeof entry !== "object" || entry === null) return []
    const record = entry as Record<string, unknown>
    if (typeof record.name !== "string") return []
    return [record as CatalogueEntry]
  })
}

const kindOf = (name: string): "verb" | "read" => (READS.has(name) ? "read" : "verb")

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
              /* The whiteboards, whole — a live check reads its drawing
                 back through the same projection it lists lanes with. */
              ...(session.conversation.boards === undefined
                ? {}
                : { boards: session.conversation.boards }),
            }),
      })),
    )

const need = (parsed: Parsed, count: number, usage: string): string[] => {
  if (parsed.positional.length < count + 1) throw new UsageError(usage)
  return parsed.positional.slice(1)
}

export const runTendCli = async (
  argv: readonly string[],
  io: CliIo,
): Promise<number> => {
  const print = (value: unknown) =>
    io.stdout(`${JSON.stringify(value, null, io.tty === true ? 2 : 0)}\n`)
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
  /* The credential is the caller's, never the CLI's: a session token makes
     every call an agent's (the daemon scopes it), no token makes it the
     user's. Same header the pi adapter sends. */
  const token = parsed.flags.get("token") ?? io.env.TEND_SESSION_TOKEN
  if (token !== undefined && !/^[0-9a-f]{32}$/.test(token)) {
    return fail("The session token is not a Tend credential.", EXIT_USAGE)
  }
  const bareFetch = io.fetch ?? (fetch as UnixFetch)
  const fetchUnix: UnixFetch =
    token === undefined
      ? bareFetch
      : (input, init) =>
          bareFetch(input, {
            ...init,
            headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${token}` },
          })
  const deadlineRaw = parsed.flags.get("deadline")
  const deadlineMs = deadlineRaw === undefined ? undefined : Number(deadlineRaw)
  if (deadlineMs !== undefined && (!Number.isSafeInteger(deadlineMs) || deadlineMs <= 0)) {
    return fail("--deadline must be a positive number of milliseconds.", EXIT_USAGE)
  }
  const client = createDaemonChannelClient({
    socketPath,
    machineId: "local",
    fetch: fetchUnix,
  })
  const mint = () => parsed.flags.get("invocation-id") ?? io.invocationId()

  /** The board's holder as the flags name it: a session, a station, or —
   *  for a session token — neither, its own being implied. */
  const boardAddress = (): { session?: string; station?: string } => {
    const session = parsed.flags.get("session")
    const station = parsed.flags.get("station")
    return {
      ...(session === undefined ? {} : { session }),
      ...(station === undefined ? {} : { station }),
    }
  }

  const catalogue = async (): Promise<CatalogueEntry[]> =>
    decodeCatalogue(await client.rpc("tools", {}))

  /* One call, invocation-stamped when it acts. The daemon keeps working
     past the shell's patience (a spawn prepares a seat for a minute or
     more), so running out of it is reported as exactly that — never as a
     missing daemon (ledger 189): the channel client's own deadline would
     collapse the abort into 'unreachable'. */
  const invoke = async (name: string, input: Record<string, unknown>): Promise<unknown> => {
    const stamped = kindOf(name) === "verb" ? { ...input, invocationId: mint() } : input
    const patience = deadlineMs ?? CLI_PATIENCE_MS
    /* The losing side is hung up: an abandoned request (and the client's
       own timer) would otherwise keep the process alive after the verdict. */
    const hangUp = new AbortController()
    const overdue = Promise.withResolvers<never>()
    const stopTimer = io.startTimer(patience, () =>
      overdue.reject(new StillRunning(name, patience, (stamped as { invocationId?: string }).invocationId)),
    )
    try {
      return await Promise.race([
        client.rpc(name, stamped, { deadlineMs: CHANNEL_PATIENCE_MS, signal: hangUp.signal }).catch((error: unknown) => {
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

  /* Reachability first, outside the channel client: the client logs the
     first transport fault of a streak (right for a daemon, noise for a
     shell), so "no daemon" is established quietly before it is asked. */
  const health = async (): Promise<unknown> => {
    const response = await fetchUnix("http://tend.local/v1/health", {
      unix: socketPath,
    }).catch(() => {
      throw new MachineUnavailable({ machineId: "local" })
    })
    if (!response.ok) throw new Error(`The daemon answered ${response.status}.`)
    return response.json()
  }

  /* One snapshot off the board stream, read plainly: the channel client's
     decoder is the hostile one between daemons and refuses the reading
     daemon's own facts (machine pins); a shell wants what the app sees.
     A snapshot past the compression threshold arrives as an object
     transfer, so the stream is read through the protocol's own consumer,
     and the shell's patience bounds the whole wait. */
  const firstSnapshot = async (): Promise<WireSnapshot> => {
    const patience = deadlineMs ?? CLI_PATIENCE_MS
    /* Aborting the fetch is what hangs up a long-lived stream; cancelling
       the reader alone leaves the connection — and the process — waiting. */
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

  /* Diagnostics are for the day the daemon is not there: the log is read
     from disk beside the socket first, and the daemon is asked for its trace
     capture only when it answers. A dead daemon is a line on stderr, not an
     exit status. */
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
      daemon = await client.rpc("diagnostics.read", {})
    } catch (error) {
      daemonProblem = isMachineUnavailable(error, "local")
        ? `no daemon at ${socketPath}`
        : error instanceof Error ? error.message : String(error)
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
        print(reached)
        return EXIT_OK
      }
      case "tools": {
        const entries = await catalogue()
        const name = parsed.positional[1]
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
            /* Whole entries for a pipe — a wrapper builds its own surface
               from the input schemas. */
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
        const [name] = need(parsed, 1, "tend call <name> [--input <json>] [k=v…]")
        print(await invoke(name!, inputFrom(parsed)))
        return EXIT_OK
      }
      case "board": {
        print(await firstSnapshot())
        return EXIT_OK
      }
      /* The person's comments, as an agent answers them: the read, a reply
         and a resolution — each one catalogue call. A session token implies
         its own board's session; --session names another (a linked one). */
      case "comments": {
        const board = parsed.positional[1]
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
        const [board, comment, ...words] = need(parsed, 3, "tend reply <board> <comment> <body…>")
        print(await invoke("board.comments.reply", { ...boardAddress(), board, comment, body: words.join(" ") }) ?? {})
        return EXIT_OK
      }
      case "resolve": {
        const [board, comment] = need(parsed, 2, "tend resolve <board> <comment>")
        print(await invoke("board.comments.resolve", { ...boardAddress(), board, comment }) ?? {})
        return EXIT_OK
      }
      case "sessions": {
        print(flattenSessions(await firstSnapshot(), parsed.flags.get("station")))
        return EXIT_OK
      }
      case "spawn": {
        const [stationId, displayName] = need(
          parsed,
          2,
          "tend spawn <station> <name> [--prompt <text>] [--cwd <dir>] [--model <provider/id>] [--thinking <level>]",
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
        const usage = "tend send <session> --delivery queue|steer <body…>"
        const [id, ...words] = need(parsed, 2, usage)
        const delivery = parsed.flags.get("delivery")
        if (delivery !== "queue" && delivery !== "steer") throw new UsageError(`${usage} — delivery is required: queue or steer.`)
        print(await invoke("sessions.send", { id, body: words.join(" "), delivery }))
        return EXIT_OK
      }
      case "prompt": {
        const [id, ...words] = need(parsed, 2, "tend prompt <session> <message…> [--mode steer|followUp]")
        const mode = parsed.flags.get("mode")
        const message = words.join(" ")
        print(
          await invoke("sessions.prompt", {
            id,
            message,
            recall: message,
            ...(mode === undefined ? {} : { mode }),
          }),
        )
        return EXIT_OK
      }
      case "action": {
        const [stationId, name] = need(parsed, 2, "tend action <station> <name> [--input <json>] [k=v…]")
        print(await invoke(`actions.${stationId}.${name}`, inputFrom(parsed)))
        return EXIT_OK
      }
      case "gateway": {
        /* A read, unstamped: the status is asked, never invoked. */
        print(await client.rpc("gateway.status", {}))
        return EXIT_OK
      }
      case "draw": {
        const [stationId] = need(parsed, 1, "tend draw <station> --input <json>")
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
    if (isMachineUnavailable(error, "local")) {
      return fail(`no daemon at ${socketPath} — is Tend running?`, EXIT_UNREACHABLE)
    }
    return fail(error instanceof Error ? error.message : String(error), EXIT_REFUSED)
  }
}

/** The process-bound form: argv in, exit status out, the terminal as io. */
export const runTendCliInProcess = (argv: readonly string[]): Promise<number> =>
  runTendCli(argv, {
    stdout: (text) => {
      process.stdout.write(text)
    },
    stderr: (text) => {
      process.stderr.write(text)
    },
    env: process.env,
    tty: process.stdout.isTTY === true,
    startTimer: (ms, onDue) => {
      const timer = setTimeout(onDue, ms)
      return () => clearTimeout(timer)
    },
    invocationId: () => crypto.randomUUID(),
    now: () => Date.now(),
  })
