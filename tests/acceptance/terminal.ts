/**
 * The acceptance suite's Terminal adapter — the one test-owned piece.
 *
 * Brian's contexts declare `ssh({ host: "dev-brian", terminal: zellij() })`.
 * The suite reuses his contexts verbatim and replaces only that machine
 * declaration with `local({ terminal: acceptanceTerminal() })`, so everything
 * downstream — the roster, the managed clones, the lifecycle hook, the wire —
 * is his real code running against a real daemon.
 *
 * This adapter is where a live run would hand a launch to Pi inside zellij.
 * Here it records the launch verbatim (which is how the suite proves the model
 * route reached the process line without a real Pi) and then runs a
 * deterministic bun script in the launch's own working directory, with the
 * launch's own environment — credential included. The scripts speak the wire.
 *
 * Liveness is a real fact about a real process: each spawn writes its pid into
 * a registry file under `TEND_A_HOME`, so a daemon restart re-derives who is
 * alive from disk exactly as zellij's session list would.
 */

import { randomUUID } from "node:crypto"
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"

/* This file is copied into each fixture context directory, so it may not
   import anything outside it — a context's import graph must stay inside the
   context (that is why Brian vendors `lib/` into every context of his own).
   The shapes below are the public `Terminal` surface; `world.ts` holds the
   compile-time pin that this really does implement the SDK's interface. */
type Launch = {
  executable: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
}
type TerminalSessionId = string
type RetirableTerminalSpawn = {
  readonly result: Promise<TerminalSessionId>
  retire(): Promise<void>
}
type AttachCommand = { argv: string[]; env?: Record<string, string> }
type Terminal = {
  readonly id: string
  spawn(launch: Launch): RetirableTerminalSpawn
  alive(id: TerminalSessionId): Promise<boolean>
  kill(id: TerminalSessionId): Promise<void>
  attach(id: TerminalSessionId): AttachCommand
}

/** One thing that happened at a boundary a live run would call out to. */
export type AcceptanceEvent = {
  at: number
  kind: string
  [detail: string]: unknown
}

const acceptanceHome = (): string => {
  const home = process.env.TEND_A_HOME
  if (home === undefined || home.length === 0) {
    throw new Error("TEND_A_HOME is unset: the acceptance world did not open.")
  }
  return home
}

/** Append-ordered because every boundary here is called sequentially. */
export const recordEvent = (
  home: string,
  event: Record<string, unknown>,
): void => {
  appendFileSync(
    join(home, "events.log"),
    `${JSON.stringify({ at: Date.now(), ...event })}\n`,
  )
}

export const readEvents = (home: string): AcceptanceEvent[] => {
  const file = join(home, "events.log")
  if (!existsSync(file)) return []
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as AcceptanceEvent)
}

/** `[agent:reporter#code]` inside a launch argument picks the script and tag. */
const MARKER = /\[agent:([a-z][a-z-]*)(?:#([A-Za-z0-9_-]+))?\]/

const markerFrom = (
  args: readonly string[],
): { agent: string; tag: string } => {
  const found = args.join("\n").match(MARKER)
  return { agent: found?.[1] ?? "idle", tag: found?.[2] ?? "untagged" }
}

type Registration = { pid: number; agent: string; tag: string }

export const acceptanceTerminal = (
  options: { id?: string } = {},
): Terminal => {
  const home = acceptanceHome()
  const agentsDirectory = process.env.TEND_A_AGENTS
  if (agentsDirectory === undefined) {
    throw new Error("TEND_A_AGENTS is unset: the acceptance world did not open.")
  }
  const registry = join(home, "terminals")
  const output = join(home, "output")
  mkdirSync(registry, { recursive: true })
  mkdirSync(output, { recursive: true })

  /** Children this instance started, so a kill can wait for a real exit. */
  const children = new Map<string, { exited: Promise<number> }>()

  const registrationOf = (id: TerminalSessionId): Registration | undefined => {
    const file = join(registry, `${id}.json`)
    if (!existsSync(file)) return undefined
    return JSON.parse(readFileSync(file, "utf8")) as Registration
  }

  const running = (pid: number): boolean => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }

  return {
    id: options.id ?? "acceptance-terminal",

    spawn(launch: Launch): RetirableTerminalSpawn {
      const args = launch.args ?? []
      const { agent, tag } = markerFrom(args)
      const id = randomUUID()
      recordEvent(home, {
        kind: "spawn",
        terminalSessionId: id,
        agent,
        tag,
        executable: launch.executable,
        args,
        cwd: launch.cwd ?? null,
      })
      if (agent === "refuse") {
        const refused = Promise.reject(
          new Error("The acceptance terminal refused this launch."),
        )
        /* Mark it handled here too: the host awaits it, but a refusal must
           never surface as an unhandled rejection if a caller times out. */
        refused.catch(() => {})
        return { result: refused, retire: async () => {} }
      }
      const logFile = openSync(join(output, `${id}.log`), "a")
      const child = Bun.spawn(
        [process.execPath, join(agentsDirectory, `${agent}.ts`)],
        {
          ...(launch.cwd === undefined ? {} : { cwd: launch.cwd }),
          env: {
            ...process.env,
            ...launch.env,
            TEND_A_HOME: home,
            TEND_A_TAG: tag,
            TEND_A_TERMINAL_SESSION: id,
            TEND_A_LAUNCH_ARGS: JSON.stringify(args),
          },
          stdin: "ignore",
          stdout: logFile,
          stderr: logFile,
        },
      )
      writeFileSync(
        join(registry, `${id}.json`),
        JSON.stringify({ pid: child.pid, agent, tag } satisfies Registration),
      )
      children.set(id, { exited: child.exited })
      void child.exited.then((code) => {
        try {
          writeFileSync(join(registry, `${id}.exit`), String(code))
        } catch {
          /* The world was torn down first; nothing is left to tell. */
        }
      })
      return { result: Promise.resolve(id), retire: async () => {} }
    },

    async alive(id: TerminalSessionId): Promise<boolean> {
      if (existsSync(join(registry, `${id}.exit`))) return false
      const registered = registrationOf(id)
      return registered !== undefined && running(registered.pid)
    },

    async kill(id: TerminalSessionId): Promise<void> {
      recordEvent(home, { kind: "kill", terminalSessionId: id })
      const registered = registrationOf(id)
      if (registered === undefined) return
      try {
        process.kill(registered.pid, "SIGKILL")
      } catch {
        /* Already gone; the marker below still records the fact. */
      }
      await children.get(id)?.exited
      writeFileSync(join(registry, `${id}.exit`), "killed")
    },

    attach(): AttachCommand {
      return { argv: ["/usr/bin/true"] }
    },
  }
}

/** Stop every process this home ever started — the suite's own afterEach. */
export const stopEveryProcess = (home: string): void => {
  const registry = join(home, "terminals")
  if (!existsSync(registry)) return
  for (const entry of readdirSync(registry)) {
    if (!entry.endsWith(".json")) continue
    const { pid } = JSON.parse(
      readFileSync(join(registry, entry), "utf8"),
    ) as Registration
    try {
      process.kill(pid, "SIGKILL")
    } catch {
      /* It finished on its own. */
    }
  }
}
