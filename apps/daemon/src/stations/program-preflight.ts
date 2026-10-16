import type { Timers } from "../runtime/timers"
import { pathDirectories, type LaunchEnvironment } from "../runtime/launch-environment"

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
  check(machine: MachineDeclaration, signal?: AbortSignal): Promise<string | null>
}

const PROBE_SESSION_ID = "tend-preflight"

export const SHIPPED_PROGRAMS: Readonly<Record<string, ProgramRequirement>> = SHIPPED_TERMINAL_PROGRAMS

const CHECKS_AGAIN =
  "Tend checks again when a changed station reloads or the daemon restarts."

export const executableAt = async (path: string): Promise<boolean> => {
  try {
    if (!(await stat(path)).isFile()) return false
    await access(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export const resolveExecutable = async (
  executable: string,
  path: string | undefined,
): Promise<string | undefined> => {
  if (executable.length === 0) return undefined
  if (executable.includes("/")) {
    return (await executableAt(executable)) ? executable : undefined
  }
  for (const directory of pathDirectories(path)) {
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

export const shippedTerminalProgram = (
  terminal: Terminal,
  known: Readonly<Record<string, ProgramRequirement>> = SHIPPED_PROGRAMS,
): { readonly executable: string; readonly install: string } | undefined => {
  const executable = terminalExecutable(terminal)
  if (executable === undefined || executable.includes("/")) return undefined
  const requirement = known[executable]
  return requirement === undefined ? undefined : { executable, install: requirement.install }
}

export const missingTerminalProgram = async (
  program: { readonly executable: string; readonly install: string },
  path: string | undefined,
): Promise<string | undefined> =>
  (await resolveExecutable(program.executable, path)) === undefined
    ? `${program.executable} is not on PATH: ${program.install}.`
    : undefined

export const createProgramPreflight = (options: {
  launchEnvironment: LaunchEnvironment
  launchPath?: Pick<ProgramAdapterPathPolicy, "environmentFor">
  known?: Readonly<Record<string, ProgramRequirement>>
} & ({ runner: CommandRunner } | { timers: Timers })): ProgramPreflight => {
  const known = options.known ?? SHIPPED_PROGRAMS
  const path = (): string | undefined => options.launchEnvironment.variables().PATH

  const runnerFor = (signal: AbortSignal | undefined): CommandRunner => {
    if ("runner" in options) return options.runner
    return createVersionProbeRunner({ environment: options.launchEnvironment.variables(), timers: options.timers, ...(signal === undefined ? {} : { signal }) })
  }

  const launchPathProblem = (): string | undefined => {
    try {
      options.launchPath?.environmentFor(path())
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
    const resolved = await resolveExecutable(executable, path())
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
