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

import type { AttachCommand, Launch, Terminal, TerminalSessionId } from "./index"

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
  }
}

/* These globals belong to the adapter implementation, not the public author
 * contract installed beside a context. Naming their shape here keeps copied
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

const speakably = (message: string): never => {
  throw new Error(message)
}

const oneLine = (text: string): string =>
  text.split(/[\r\n]/, 1)[0]?.trim() ?? ""

/** A launch's env as `NAME=value` words, sorted so a spawn is repeatable:
 *  neither zellij's KDL nor tmux's new-session carries an environment, so
 *  an env-carrying launch rides `/usr/bin/env` in both adapters.
 *
 *  KNOWN HAZARD (fix before machines ship, §13): these words — the
 *  session credential included — ride a command line, briefly visible to
 *  any local user via ps, and zellij serializes the layout into its
 *  resurrection state. Harmless on a single-user laptop; not on a shared
 *  devbox. tmux ≥ 3.2 has `new-session -e`; zellij needs another vehicle
 *  (an env file or wrapper). Tracked on ticket 17. */
const environmentWords = (launch: Launch): string[] =>
  Object.entries(launch.env ?? {})
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `${name}=${value}`)

/* ————— zellij ————— */

export const MINIMUM_ZELLIJ_VERSION = "0.44.1"

const kdlString = (value: string): string => JSON.stringify(value)

/** One borderless pane running the launch, env riding `/usr/bin/env`. */
const launchLayout = (launch: Launch): string => {
  const environment = environmentWords(launch)
  const command = environment.length === 0 ? launch.executable : "/usr/bin/env"
  const commandArguments =
    environment.length === 0
      ? (launch.args ?? [])
      : [...environment, launch.executable, ...(launch.args ?? [])]
  const attributes = [
    "borderless=true",
    `command=${kdlString(command)}`,
    ...(launch.cwd === undefined ? [] : [`cwd=${kdlString(launch.cwd)}`]),
  ].join(" ")
  const pane =
    commandArguments.length === 0
      ? `  pane ${attributes}`
      : [
          `  pane ${attributes} {`,
          `    args ${commandArguments.map(kdlString).join(" ")}`,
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

/** The measured version boundary, asked only after a spawn already failed. */
const zellijVersionProblem = async (
  runner: CommandRunner,
): Promise<string | undefined> => {
  const result = await runner.run(["zellij", "--version"]).catch(() => undefined)
  const version = result?.stdout.match(/(\d+)\.(\d+)\.(\d+)/)
  if (!version) return undefined
  const [major = 0, minor = 0, patch = 0] = version.slice(1).map(Number)
  const [needMajor, needMinor, needPatch] = MINIMUM_ZELLIJ_VERSION.split(".").map(Number)
  const tooOld =
    major < needMajor! ||
    (major === needMajor && minor < needMinor!) ||
    (major === needMajor && minor === needMinor && patch < needPatch!)
  return tooOld
    ? `zellij ${major}.${minor}.${patch} is older than the ${MINIMUM_ZELLIJ_VERSION} Tend needs (--layout-string).`
    : undefined
}

/** The zellij adapter — sessions live in `/tmp/tend-zellij-<uid>`. */
export const zellij = (options: { runner?: CommandRunner } = {}): Terminal => {
  const socketDirectory = `/tmp/tend-zellij-${userId()}`
  const runner =
    options.runner ?? makeCommandRunner({ ZELLIJ_SOCKET_DIR: socketDirectory })

  const listAlive = async (): Promise<Set<string>> => {
    const result = await runner.run(["zellij", "list-sessions", "--no-formatting"])
    /* "No active zellij sessions found." answers on stderr with exit 1 —
       an empty universe, not a failure. */
    if (result.exitCode !== 0) return new Set()
    return new Set(
      result.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .filter((line) => !line.includes("(EXITED - attach to resurrect)"))
        .map((line) => line.split(/\s+/, 1)[0]!),
    )
  }

  return {
    id: "zellij",
    spawn: async (launch) => {
      const name = mintSessionName()
      const created = await runner.run([
        "zellij",
        "--layout-string",
        launchLayout(launch),
        "attach",
        "--create-background",
        name,
      ])
      if (created.exitCode !== 0) {
        /* Clean up whatever half-arrived, then say what actually happened —
           an old zellij by its version, anything else by its own words. */
        await runner.run(["zellij", "kill-session", name]).catch(() => undefined)
        const versionProblem = await zellijVersionProblem(runner)
        speakably(
          versionProblem ??
            `zellij could not create the session: ${oneLine(created.stderr) || oneLine(created.stdout) || "no output"}`,
        )
      }
      return name
    },
    alive: async (id) => (await listAlive()).has(id),
    kill: async (id) => {
      /* Stop it, then forget it: each step tolerates "already done", and
         the listing is the arbiter of whether the kill truly happened. */
      await runner.run(["zellij", "kill-session", id]).catch(() => undefined)
      await runner.run(["zellij", "delete-session", id]).catch(() => undefined)
      if ((await listAlive()).has(id)) {
        speakably(`zellij did not let go of the session "${id}".`)
      }
    },
    attach: (id): AttachCommand => ({
      argv: ["zellij", "attach", id],
      env: { ZELLIJ_SOCKET_DIR: socketDirectory },
    }),
  }
}

/* ————— tmux ————— */

/** The tmux adapter — sessions live on the `tend-<uid>` socket. */
export const tmux = (options: { runner?: CommandRunner } = {}): Terminal => {
  const socketName = `tend-${userId()}`
  const runner = options.runner ?? makeCommandRunner()
  const tmuxArgv = (...rest: string[]): string[] => ["tmux", "-L", socketName, ...rest]

  const alive = async (id: TerminalSessionId): Promise<boolean> => {
    /* `=` pins the target to an exact name — without it tmux prefix-matches
       and a stranger session can answer for ours. */
    const result = await runner.run(tmuxArgv("has-session", "-t", `=${id}`))
    return result.exitCode === 0
  }

  return {
    id: "tmux",
    spawn: async (launch) => {
      const name = mintSessionName()
      const environment = environmentWords(launch)
      const command =
        environment.length === 0
          ? [launch.executable, ...(launch.args ?? [])]
          : ["/usr/bin/env", ...environment, launch.executable, ...(launch.args ?? [])]
      const created = await runner.run(
        tmuxArgv(
          "new-session",
          "-d",
          "-s",
          name,
          ...(launch.cwd === undefined ? [] : ["-c", launch.cwd]),
          "--",
          ...command,
        ),
      )
      if (created.exitCode !== 0) {
        speakably(
          `tmux could not create the session: ${oneLine(created.stderr) || oneLine(created.stdout) || "no output"}`,
        )
      }
      return name
    },
    alive,
    kill: async (id) => {
      await runner
        .run(tmuxArgv("kill-session", "-t", `=${id}`))
        .catch(() => undefined)
      if (await alive(id)) {
        speakably(`tmux did not let go of the session "${id}".`)
      }
    },
    attach: (id): AttachCommand => ({
      argv: ["tmux", "-L", socketName, "attach-session", "-t", `=${id}`],
    }),
  }
}
