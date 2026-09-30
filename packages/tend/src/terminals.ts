/**
 * `tend/terminals` — the two free default adapters (§9, §10).
 *
 * Both are implemented purely against the public `Terminal` interface, with
 * no private hooks anywhere: import them, or copy this file into your
 * configuration and edit it into whatever terminal you actually live in.
 * Tend's own code never names zellij or tmux outside this module.
 *
 * Each keeps its universe private (§12): zellij runs with
 * `ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`, tmux on its own socket
 * (`tmux -L tend-<uid>`). A bare `zellij` or `tmux` in a user shell
 * addresses the default namespace and will swear a tend session does not
 * exist — that is the isolation working, not a bug.
 *
 * Subprocesses run through a small `CommandRunner` seam so tests script the
 * terminal without one installed. The salvaged lessons from the archive
 * live here as behavior:
 *
 * - zellij's `kill-session` stops a session but leaves its corpse listed as
 *   "EXITED - attach to resurrect"; `delete-session` is what forgets it. An
 *   attach against a corpse resurrects the serialized layout with the
 *   program suspended — so `kill` does both, and a revive's re-spawn never
 *   meets a remnant.
 * - `--layout-string` needs zellij ≥ 0.44.1 (measured: 0.44.0 rejects,
 *   0.44.1 accepts). A failed spawn asks the version so an old zellij is
 *   named as itself instead of wearing the costume of a Tend defect.
 */

import type {
  AttachCommand,
  Launch,
  RetirableTerminalSpawn,
  Terminal,
  TerminalSessionId,
} from "./index"
import { speakably } from "./refusals"

export interface CommandResult {
  exitCode: number
  stdout: string
  stderr: string
}

export interface CommandRunner {
  run(argv: readonly string[]): Promise<CommandResult>
}

type TerminalRuntime = {
  readonly Bun: {
    spawn(
      argv: string[],
      options: {
        env: Record<string, string | undefined>
        stdin: "ignore"
        stdout: "pipe"
        stderr: "pipe"
      },
    ): {
      readonly exited: Promise<number>
      readonly stdout: ReadableStream<Uint8Array>
      readonly stderr: ReadableStream<Uint8Array>
    }
  }
  readonly process: {
    readonly env: Record<string, string | undefined>
    getuid?: () => number
    getBuiltinModule?(name: "node:fs"): {
      readonly constants: {
        readonly O_CREAT: number
        readonly O_EXCL: number
        readonly O_NOFOLLOW: number
        readonly O_WRONLY: number
      }
      mkdirSync(path: string, options: { mode: number }): void
      lstatSync(path: string): {
        readonly uid: number
        readonly mode: number
        readonly nlink: number
        isDirectory(): boolean
        isFile(): boolean
        isSymbolicLink(): boolean
      }
      openSync(path: string, flags: number, mode: number): number
      fchmodSync(fd: number, mode: number): void
      fstatSync(fd: number): {
        readonly uid: number
        readonly mode: number
        readonly nlink: number
        isFile(): boolean
      }
      writeFileSync(fd: number, contents: string): void
      fsyncSync(fd: number): void
      closeSync(fd: number): void
      unlinkSync(path: string): void
    }
  }
}

/* These globals belong to the adapter implementation, not the public author
 * contract installed beside a station. Naming their shape here keeps copied
 * default source honest without leaking every Bun/Node ambient to authors. */
const terminalRuntime = globalThis as unknown as TerminalRuntime

const userId = (): number => terminalRuntime.process.getuid?.() ?? 0

/** Bun-backed runner; `environment` lays over the daemon's own. */
export const makeCommandRunner = (
  environment: Readonly<Record<string, string>> = {},
): CommandRunner => ({
  run: async (argv) => {
    const child = terminalRuntime.Bun.spawn([...argv], {
      env: { ...terminalRuntime.process.env, ...environment },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    })
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    return { exitCode, stdout, stderr }
  },
})

const mintSessionName = (): string =>
  `tend-${crypto.randomUUID().slice(0, 13)}`

const retiredSpawn = (): Error =>
  new Error("The terminal adapter did not answer within 5 seconds.")

/**
 * The shared retirement state machine for shipped adapters. The terminal
 * identity is minted before asynchronous work, but creation begins on the
 * next microtask so immediate retirement can prevent even the command. If
 * retirement races creation or follows result settlement, it waits for that
 * command and verifies the caller-known session is gone before fulfilling.
 */
const retirableSpawn = (
  id: TerminalSessionId,
  create: () => Promise<void>,
  remove: () => Promise<void>,
): RetirableTerminalSpawn => {
  type CreationOutcome =
    | { readonly kind: "prevented" }
    | { readonly kind: "created" }
    | { readonly kind: "failed"; readonly error: unknown }

  let retirementRequested = false
  let removal: Promise<void> | undefined
  let retirement: Promise<void> | undefined

  const creation = Promise.resolve().then(async (): Promise<CreationOutcome> => {
    if (retirementRequested) return { kind: "prevented" }
    try {
      await create()
      return { kind: "created" }
    } catch (error) {
      return { kind: "failed", error }
    }
  })
  const removeOnce = (): Promise<void> => {
    removal ??= remove()
    return removal
  }
  const retire = (): Promise<void> => {
    retirementRequested = true
    retirement ??= creation.then(async (outcome) => {
      if (outcome.kind !== "prevented") await removeOnce()
    })
    return retirement
  }
  const result = creation.then(async (outcome) => {
    if (outcome.kind === "failed") throw outcome.error
    if (outcome.kind === "prevented") throw retiredSpawn()
    if (retirementRequested) {
      await removeOnce()
      throw retiredSpawn()
    }
    return id
  })

  return { result, retire }
}

const oneLine = (text: string): string => text.split(/[\r\n]/, 1)[0].trim()

/** What a finished command said, stderr first, or `fallback` when it said nothing. */
const commandOutputLine = (result: CommandResult, fallback: string): string =>
  oneLine(result.stderr) || oneLine(result.stdout) || fallback

const commandFailure = (
  command: string,
  result: CommandResult,
): Error =>
  new Error(`${command}: ${commandOutputLine(result, `exit ${result.exitCode}`)}`)

const environmentName = /^[A-Za-z_][A-Za-z0-9_]*$/

const shellWord = (value: string): string =>
  `'${value.replaceAll("'", `'"'"'`)}'`

type PrivateWrapper = {
  readonly path: string
  remove(): void
}

const errorCode = (error: unknown): unknown =>
  typeof error === "object" && error !== null
    ? Reflect.get(error, "code")
    : undefined

const terminalFileSystem = () => {
  const fs = terminalRuntime.process.getBuiltinModule?.("node:fs")
  if (fs === undefined) {
    throw new Error(
      "The terminal adapter could not open its private environment store.",
    )
  }
  return fs
}

const privateWrapperPath = (
  directory: string,
  id: string,
): string | undefined => {
  if (
    id.length === 0 ||
    id === "." ||
    id === ".." ||
    id.includes("/") ||
    id.includes("\0")
  ) {
    return undefined
  }
  return `${directory}/${id}.sh`
}

const isOwnerHeldRegularFile = (
  stat: { isFile(): boolean; uid: number; nlink: number; mode: number },
  owner: number,
): boolean =>
  stat.isFile() &&
  stat.uid === owner &&
  stat.nlink === 1 &&
  (stat.mode & 0o7777) === 0o700

const removePrivateWrapper = (path: string, owner: number): void => {
  const fs = terminalFileSystem()
  let stat: ReturnType<typeof fs.lstatSync>
  try {
    stat = fs.lstatSync(path)
  } catch (error) {
    if (errorCode(error) === "ENOENT") return
    throw error
  }
  if (stat.isSymbolicLink() || !isOwnerHeldRegularFile(stat, owner)) {
    speakably(
      "The terminal adapter refused a substituted private environment wrapper.",
    )
  }
  fs.unlinkSync(path)
}

const privateWrapperReference = (
  directory: string,
  id: string,
): PrivateWrapper | undefined => {
  const path = privateWrapperPath(directory, id)
  if (path === undefined) return undefined
  const owner = userId()
  return { path, remove: () => removePrivateWrapper(path, owner) }
}

/** Wrapper removal never masks a session-cleanup failure that came first. */
const removeSessionWrapper = (
  directory: string,
  id: string,
  cleanupFailure: unknown,
): void => {
  try {
    privateWrapperReference(directory, id)?.remove()
  } catch (error) {
    if (cleanupFailure !== undefined) throw cleanupFailure
    throw error
  }
}

/** An adapter's session removal: every cleanup step runs, tolerating
 *  "already done" and keeping the first failure; the terminal's own
 *  listing then arbitrates whether the session truly went, and the wrapper
 *  is removed only after it did. */
const sessionRemover = (adapter: {
  program: string
  runner: CommandRunner
  environmentDirectory: string
  steps: (id: string) => { argv: string[]; failure: string }[]
  isPresent: (id: string) => Promise<boolean>
}) => async (id: string): Promise<void> => {
  let cleanupFailure: unknown
  for (const step of adapter.steps(id)) {
    try {
      const result = await adapter.runner.run(step.argv)
      if (result.exitCode !== 0 && cleanupFailure === undefined) {
        cleanupFailure = commandFailure(step.failure, result)
      }
    } catch (error) {
      if (cleanupFailure === undefined) cleanupFailure = error
    }
  }
  if (await adapter.isPresent(id)) {
    if (cleanupFailure !== undefined) throw cleanupFailure
    speakably(`${adapter.program} did not let go of the session "${id}".`)
  }
  removeSessionWrapper(adapter.environmentDirectory, id, cleanupFailure)
}

/** A session-owned executable carrying only its environment. The path, never
 *  the contents, enters a terminal's launch metadata. It deliberately persists
 *  with the accepted session so daemon retirement does not strip credentials;
 *  kill/revive/retired spawn remove it after the terminal proves absence. */
const createPrivateWrapper = (
  directory: string,
  id: string,
  environment: Readonly<Record<string, string>>,
): PrivateWrapper => {
  if (!directory.startsWith("/") || directory.includes("\0")) {
    speakably(
      "The terminal adapter's private environment directory must be an absolute path.",
    )
  }
  const wrapper =
    privateWrapperReference(directory, id) ??
    speakably(
      "The terminal adapter refused an unsafe private environment wrapper identity.",
    )
  const fs = terminalFileSystem()
  try {
    fs.mkdirSync(directory, { mode: 0o700 })
  } catch (error) {
    if (errorCode(error) !== "EEXIST") throw error
  }
  const owner = userId()
  const directoryStat = fs.lstatSync(directory)
  if (
    directoryStat.isSymbolicLink() ||
    !directoryStat.isDirectory() ||
    directoryStat.uid !== owner ||
    (directoryStat.mode & 0o7777) !== 0o700
  ) {
    speakably(
      "The terminal adapter's private environment directory must be an owner-held directory with mode 0700.",
    )
  }

  const assignments = Object.entries(environment)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => {
      if (!environmentName.test(name) || value.includes("\0")) {
        speakably(
          `The terminal adapter cannot carry the environment variable ${JSON.stringify(name)}.`,
        )
      }
      return `export ${shellWord(`${name}=${value}`)}`
    })
  const source = [
    "#!/bin/sh",
    "set -eu",
    ...assignments,
    'exec "$@"',
    "",
  ].join("\n")
  const flags =
    fs.constants.O_WRONLY |
    fs.constants.O_CREAT |
    fs.constants.O_EXCL |
    fs.constants.O_NOFOLLOW
  let fd: number | undefined
  try {
    fd = fs.openSync(wrapper.path, flags, 0o700)
    fs.fchmodSync(fd, 0o700)
    fs.writeFileSync(fd, source)
    fs.fsyncSync(fd)
    if (!isOwnerHeldRegularFile(fs.fstatSync(fd), owner)) {
      throw new Error("The private environment wrapper was not owner-held.")
    }
    fs.closeSync(fd)
    fd = undefined
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd)
      } catch {
        // Unlinking the closed descriptor's path is still the safety boundary.
      }
      try {
        wrapper.remove()
      } catch {
        speakably(
          "The terminal adapter could not remove its incomplete private environment wrapper.",
        )
      }
    }
    speakably(
      `The terminal adapter could not create its private environment wrapper: ${oneLine(error instanceof Error ? error.message : String(error))}`,
    )
  }
  return wrapper
}

const createLaunchWrapper = (
  directory: string,
  id: string,
  launch: Launch,
): PrivateWrapper | undefined => {
  const environment = launch.env
  return environment === undefined || Object.keys(environment).length === 0
    ? undefined
    : createPrivateWrapper(directory, id, environment)
}

const privateEnvironmentLaunch = (
  launch: Launch,
  wrapperPath?: string,
): { executable: string; args: string[] } => ({
  executable: wrapperPath ?? launch.executable,
  args: [
    ...(wrapperPath === undefined ? [] : [launch.executable]),
    ...(launch.args ?? []),
  ],
})

/* ————— zellij ————— */

export const MINIMUM_ZELLIJ_VERSION = "0.44.1"

const kdlString = (value: string): string => JSON.stringify(value)

/** One borderless pane. With env, zellij serializes only a private wrapper's
 *  path; the credential never enters its KDL or process argv. */
const launchLayout = (launch: Launch, wrapperPath?: string): string => {
  const command = privateEnvironmentLaunch(launch, wrapperPath)
  const attributes = [
    "borderless=true",
    `command=${kdlString(command.executable)}`,
    ...(launch.cwd === undefined ? [] : [`cwd=${kdlString(launch.cwd)}`]),
  ].join(" ")
  const pane =
    command.args.length === 0
      ? `  pane ${attributes}`
      : [
          `  pane ${attributes} {`,
          `    args ${command.args.map(kdlString).join(" ")}`,
          "  }",
        ].join("\n")
  return [
    "layout {",
    pane,
    "}",
    "show_startup_tips false",
    "show_release_notes false",
    "",
  ].join("\n")
}

/** What a first run needs to know about a program a shipped adapter runs:
 *  how to get it when it is not on PATH, and, where a version boundary is
 *  measured, how to ask for it once the program is present — the ask is
 *  put to the very file the check found, never to a bare name resolved a
 *  second time. Keyed by the executable the adapter's attach command names. */
export type ProgramRequirement = {
  readonly install: string
  readonly versionProblem?: (runner: CommandRunner, executable: string) => Promise<string | undefined>
}

/** The measured version boundary: asked by the first-run check of the
 *  zellij it found, and again after a spawn of the bare name already failed. */
export const zellijVersionProblem = async (
  runner: CommandRunner,
  executable = "zellij",
): Promise<string | undefined> => {
  const result = await runner.run([executable, "--version"]).catch(() => undefined)
  const version = result?.stdout.match(/(\d+)\.(\d+)\.(\d+)/)
  if (!version) return undefined
  const [major = 0, minor = 0, patch = 0] = version.slice(1).map(Number)
  const [needMajor, needMinor, needPatch] = MINIMUM_ZELLIJ_VERSION.split(".").map(Number)
  const tooOld =
    major < needMajor ||
    (major === needMajor && minor < needMinor) ||
    (major === needMajor && minor === needMinor && patch < needPatch)
  return tooOld
    ? `zellij ${major}.${minor}.${patch} is older than the ${MINIMUM_ZELLIJ_VERSION} Tend needs (--layout-string).`
    : undefined
}

/** The shipped adapters' programs, for the daemon's first-run check: Tend's
 *  own code names neither program outside this module, so the sentence a
 *  missing one earns is written here beside the adapter that runs it. */
export const SHIPPED_TERMINAL_PROGRAMS: Readonly<Record<string, ProgramRequirement>> =
  Object.freeze({
    zellij: {
      install: `install zellij ${MINIMUM_ZELLIJ_VERSION} or newer (https://zellij.dev/documentation/installation)`,
      versionProblem: zellijVersionProblem,
    },
    tmux: {
      install: "install tmux from your package manager (apt install tmux, brew install tmux)",
    },
  })

/** The zellij adapter — sessions live in `/tmp/tend-zellij-<uid>`. */
export const zellij = (options: {
  runner?: CommandRunner
  /** Test/copy seam; production uses its fixed private Tend directory. */
  environmentDirectory?: string
} = {}): Terminal => {
  const socketEnvironment = { ZELLIJ_SOCKET_DIR: `/tmp/tend-zellij-${userId()}` }
  const environmentDirectory =
    options.environmentDirectory ?? `/tmp/tend-zellij-env-${userId()}`
  const runner = options.runner ?? makeCommandRunner(socketEnvironment)

  const listSessions = async (): Promise<Map<string, boolean>> => {
    const result = await runner.run(["zellij", "list-sessions", "--no-formatting"])
    /* "No active zellij sessions found." answers on stderr with exit 1 —
       an empty universe, not a failure. */
    if (
      result.exitCode === 1 &&
      result.stdout.trim().length === 0 &&
      result.stderr.trim() === "No active zellij sessions found."
    ) {
      return new Map()
    }
    if (result.exitCode !== 0) {
      throw commandFailure("zellij could not list sessions", result)
    }
    return new Map(
      result.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map(
          (line) =>
            [
              line.split(/\s+/, 1)[0],
              !line.includes("(EXITED - attach to resurrect)"),
            ] as const,
        ),
    )
  }

  /* The daemon asks alive for every session each poll wave; one listing
     answers all the askers that arrive while it runs. A removal still asks
     fresh, so a kill is never answered from a listing taken before it. */
  let sharedListing: Promise<Map<string, boolean>> | undefined
  const listSessionsShared = (): Promise<Map<string, boolean>> => {
    if (sharedListing === undefined) {
      sharedListing = listSessions().finally(() => {
        sharedListing = undefined
      })
    }
    return sharedListing
  }

  /* Stop it, then forget it: kill-session leaves a corpse only
     delete-session forgets. */
  const removeSession = sessionRemover({
    program: "zellij",
    runner,
    environmentDirectory,
    steps: (id) =>
      ["kill-session", "delete-session"].map((action) => ({
        argv: ["zellij", action, id],
        failure: `zellij could not ${action} "${id}"`,
      })),
    isPresent: async (id) => (await listSessions()).has(id),
  })

  return {
    id: "zellij",
    spawn: (launch) => {
      const name = mintSessionName()
      return retirableSpawn(
        name,
        async () => {
          const wrapper = createLaunchWrapper(
            environmentDirectory,
            name,
            launch,
          )
          let created: CommandResult
          try {
            created = await runner.run([
              "zellij",
              "--layout-string",
              launchLayout(launch, wrapper?.path),
              "attach",
              "--create-background",
              name,
            ])
          } catch (error) {
            wrapper?.remove()
            throw error
          }
          if (created.exitCode !== 0) {
            /* Clean up whatever half-arrived, then say what actually happened —
               an old zellij by its version, anything else by its own words. */
            let wrapperCleanupFailure: unknown
            try {
              wrapper?.remove()
            } catch (error) {
              wrapperCleanupFailure = error
            }
            await runner
              .run(["zellij", "kill-session", name])
              .catch(() => undefined)
            if (wrapperCleanupFailure !== undefined) {
              throw wrapperCleanupFailure
            }
            const versionProblem = await zellijVersionProblem(runner)
            speakably(
              versionProblem ??
                `zellij could not create the session: ${commandOutputLine(created, "no output")}`,
            )
          }
        },
        () => removeSession(name),
      )
    },
    alive: async (id) => (await listSessionsShared()).get(id) === true,
    kill: removeSession,
    attach: (id): AttachCommand => ({
      argv: ["zellij", "attach", id],
      env: socketEnvironment,
    }),
  }
}

/* ————— tmux ————— */

/** The tmux adapter — sessions live on the `tend-<uid>` socket. */
export const tmux = (options: {
  runner?: CommandRunner
  /** Test/copy seam; production uses its fixed private Tend directory. */
  environmentDirectory?: string
} = {}): Terminal => {
  const socketName = `tend-${userId()}`
  const environmentDirectory =
    options.environmentDirectory ?? `/tmp/tend-tmux-env-${userId()}`
  const runner = options.runner ?? makeCommandRunner()
  const tmuxArgv = (...rest: string[]): string[] => ["tmux", "-L", socketName, ...rest]

  const alive = async (id: TerminalSessionId): Promise<boolean> => {
    /* `=` pins the target to an exact name — without it tmux prefix-matches
       and a stranger session can answer for ours. */
    const result = await runner.run(tmuxArgv("has-session", "-t", `=${id}`))
    if (result.exitCode === 0) return true
    if (result.exitCode === 1) return false
    throw commandFailure("tmux could not inspect the session", result)
  }

  const removeSession = sessionRemover({
    program: "tmux",
    runner,
    environmentDirectory,
    steps: (id) => [
      {
        argv: tmuxArgv("kill-session", "-t", `=${id}`),
        failure: `tmux could not kill the session "${id}"`,
      },
    ],
    isPresent: alive,
  })

  return {
    id: "tmux",
    spawn: (launch) => {
      const name = mintSessionName()
      return retirableSpawn(
        name,
        async () => {
          const failAfterCleanup = async (failure: unknown): Promise<never> => {
            await removeSession(name)
            throw failure
          }
          const wrapper = createLaunchWrapper(
            environmentDirectory,
            name,
            launch,
          )
          const command = privateEnvironmentLaunch(launch, wrapper?.path)
          let created: CommandResult
          try {
            created = await runner.run(
              tmuxArgv(
                "new-session",
                "-d",
                "-s",
                name,
                ...(launch.cwd === undefined ? [] : ["-c", launch.cwd]),
                "--",
                command.executable,
                ...command.args,
              ),
            )
          } catch (error) {
            return failAfterCleanup(error)
          }
          if (created.exitCode !== 0) {
            return failAfterCleanup(
              new Error(
                `tmux could not create the session: ${commandOutputLine(created, "no output")}`,
              ),
            )
          }
        },
        () => removeSession(name),
      )
    },
    alive,
    kill: removeSession,
    attach: (id): AttachCommand => ({
      argv: tmuxArgv("attach-session", "-t", `=${id}`),
    }),
  }
}
