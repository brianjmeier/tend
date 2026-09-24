/**
 * The first-run check (LD-02). When a context activates, the program its
 * machine declaration names — the terminal adapter's executable — is
 * resolved on the PATH the daemon inherited, the same PATH a spawn searches
 * (the Pi shim re-execs the real `pi` from exactly that parent PATH), and a
 * program with a measured version boundary is asked its version once it is
 * present. What is missing lands on the context's frame as one sentence
 * naming the program and how to get it, instead of surfacing as a failed
 * spawn later.
 *
 * The frame is not what gates a spawn. A spawn asks the presence half of
 * the same check itself (`missingTerminalProgram`, C2): a shipped terminal
 * that is not on PATH refuses that one session with its install sentence,
 * before the adapter is called — never a version probe on the spawn path.
 * Hosting runs the frame's check with every activation — a changed source
 * reloading, a daemon restart — and only then; an unchanged source does not
 * reload, so the frame's closing sentence promises exactly that much.
 *
 * Agent programs are not checked here: a provider is optional, and one that
 * is missing is a disabled row in the conversation's menu and a refusal on
 * the one session that needs it, never a frame (A8, C2).
 *
 * Every session launch carries the PATH the program-adapter policy
 * prepares from the inherited one, and that policy refuses a PATH it cannot
 * make safe (an empty or relative entry). The check asks the same policy
 * first: a PATH every spawn will refuse is the one sentence, before any
 * program is looked for on it, and the lookup itself skips the entries the
 * policy refuses so a program found only through one is not called present.
 *
 * Each program is asked through its public interface, never a private hook:
 * `Terminal.attach(id).argv[0]` is the program the app would run to attach —
 * for both shipped adapters the same program that spawns. The ask carries a
 * placeholder session id because only the executable is read; an adapter
 * that refuses the ask is left to speak for itself at spawn. The shipped
 * programs carry their install sentences in their own SDK modules, keyed by
 * the bare name their adapters run, so this file names no program; a
 * program named by path is the adapter's own choice and is reported as
 * such, though a present one is still asked the version its name carries.
 */

import { access, constants, stat } from "node:fs/promises"
import { basename, isAbsolute, join } from "node:path"

import {
  SHIPPED_TERMINAL_PROGRAMS,
  type CommandRunner,
  type ProgramRequirement,
} from "../../../../packages/tend/src/terminals"
import type { MachineDeclaration, Terminal } from "../../../../packages/tend/src/index"
import { messageOf } from "../../../../packages/protocol/src/errors"
import type { ProgramAdapterPathPolicy } from "../agents/source"
import { createVersionProbeRunner } from "./program-preflight-runner"

export type ProgramPreflight = {
  /** One sentence about the terminal program the declaration names when it
   *  is missing or too old, or null when it answers. */
  check(machine: MachineDeclaration, signal?: AbortSignal): Promise<string | null>
}

const PROBE_SESSION_ID = "tend-preflight"

/** How the shipped programs are known by default: the terminals' table,
 *  keyed by executable name. */
export const SHIPPED_PROGRAMS: Readonly<Record<string, ProgramRequirement>> = SHIPPED_TERMINAL_PROGRAMS

/** What the frame says a re-check waits for — hosting's activation model
 *  as it is, not a verb Tend does not have. */
const CHECKS_AGAIN =
  "Tend checks again when a changed context reloads or the daemon restarts."

/** Whether `path` is a regular file this process may execute. */
export const executableAt = async (path: string): Promise<boolean> => {
  try {
    if (!(await stat(path)).isFile()) return false
    await access(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** A name is searched along PATH as `execvp` would, through the entries
 *  the launch policy accepts: an empty or relative entry names a working
 *  directory the session's launch will not share, and the policy refuses a
 *  PATH holding one. A path with a slash is taken as itself. */
export const resolveExecutable = async (
  executable: string,
  path: string | undefined,
): Promise<string | undefined> => {
  if (executable.length === 0) return undefined
  if (executable.includes("/")) {
    return (await executableAt(executable)) ? executable : undefined
  }
  for (const directory of (path ?? "").split(":")) {
    if (!isAbsolute(directory)) continue
    const candidate = join(directory, executable)
    if (await executableAt(candidate)) return candidate
  }
  return undefined
}

const terminalExecutable = (terminal: Terminal): string | undefined => {
  try {
    return terminal.attach(PROBE_SESSION_ID).argv[0]
  } catch {
    return undefined
  }
}

/** C2: the shipped terminal program a spawn needs — asked through the
 *  terminal's public `attach`, as the frame's check asks it — so the spawn
 *  can refuse when it is not on the PATH the daemon inherited: presence
 *  alone. A terminal named by path, or one whose program Tend does not
 *  ship, is the adapter's own to report when it spawns. */
export const shippedTerminalProgram = (
  terminal: Terminal,
  known: Readonly<Record<string, ProgramRequirement>> = SHIPPED_PROGRAMS,
): { readonly executable: string; readonly install: string } | undefined => {
  const executable = terminalExecutable(terminal)
  if (executable === undefined || executable.includes("/")) return undefined
  const requirement = known[executable]
  return requirement === undefined ? undefined : { executable, install: requirement.install }
}

/** The refusal for a shipped terminal program that is not on `path`, or
 *  `undefined` when it is there. */
export const missingTerminalProgram = async (
  program: { readonly executable: string; readonly install: string },
  path: string | undefined,
): Promise<string | undefined> =>
  (await resolveExecutable(program.executable, path)) === undefined
    ? `${program.executable} is not on PATH: ${program.install}.`
    : undefined

export const createProgramPreflight = (options: {
  /** The PATH a spawn will search — the daemon's inherited one in production. */
  path: string | undefined
  /** The policy every session launch's PATH goes through; the check refuses
   *  what it refuses. Absent, the PATH is searched as given. */
  launchPath?: Pick<ProgramAdapterPathPolicy, "environmentFor">
  /** Runs a present program's version ask on that same PATH. */
  runner?: CommandRunner
  known?: Readonly<Record<string, ProgramRequirement>>
}): ProgramPreflight => {
  const known = options.known ?? SHIPPED_PROGRAMS

  const runnerFor = (signal: AbortSignal | undefined): CommandRunner => {
    if (options.runner !== undefined) return options.runner
    return signal === undefined
      ? createVersionProbeRunner({ path: options.path })
      : createVersionProbeRunner({ path: options.path, signal })
  }

  const launchPathProblem = (): string | undefined => {
    try {
      options.launchPath?.environmentFor(options.path)
      return undefined
    } catch (error) {
      return `${messageOf(error)} Every entry of the PATH the daemon inherited must be an absolute directory.`
    }
  }

  const problemWith = async (
    runner: CommandRunner,
    who: string,
    executable: string | undefined,
  ): Promise<string | undefined> => {
    if (executable === undefined) return undefined
    const bare = !executable.includes("/")
    const requirement = known[basename(executable)]
    const resolved = await resolveExecutable(executable, options.path)
    if (resolved === undefined) {
      return bare && requirement !== undefined
        ? `${executable} is not on PATH: ${requirement.install}.`
        : `${who} runs "${executable}", which is not ${bare ? "on PATH" : "an executable file"}.`
    }
    return requirement?.versionProblem?.(runner, resolved)
  }

  return {
    check: async (machine, signal) => {
      const unsafePath = launchPathProblem()
      if (unsafePath !== undefined) return `${unsafePath} ${CHECKS_AGAIN}`
      const runner = runnerFor(signal)
      const problem = await problemWith(
        runner,
        `The terminal "${machine.terminal.id}"`,
        terminalExecutable(machine.terminal),
      )
      if (problem === undefined) return null
      return `${problem} ${CHECKS_AGAIN}`
    },
  }
}
