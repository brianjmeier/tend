
import { createHash } from "node:crypto"
import { isAbsolute, join, resolve } from "node:path"
import {
  expectConversationTransport,
  type AgentProgram,
  type ConversationProgram,
  type LaunchSkills,
  type ProgramStatusResult,
} from "../../../../packages/tend/src/index"
import { isProgramIcon } from "../../../../packages/protocol/src/wire-vocabulary"
import { executableAt } from "../stations/program-preflight"
import { launchFileManifest, launchFilePaths } from "./launch-files"

const REASON_MAX = 200

const boundReason = (message: string): string =>
  message.length <= REASON_MAX ? message : `${message.slice(0, REASON_MAX - 1)}…`

const reasonOf = (failure: unknown): string =>
  failure instanceof Error ? failure.message : "The program could not be prepared."

const digest = (source: string): string =>
  createHash("sha256").update(source).digest("hex")

export type ProgramAvailabilityInput = {
  readonly root: string
  readonly newId: () => string
  readonly sessionId: string
  readonly programs: readonly AgentProgram[]
  readonly currentProgram: string
  readonly stateDir: string
  readonly resume?: unknown
  readonly cwd: string
  readonly launchEnvironment: Readonly<Record<string, string>>
  readonly skillsFor: (program: AgentProgram) => LaunchSkills | undefined
  readonly environmentFor: (
    derived: Readonly<Record<string, string>> | undefined,
  ) => Readonly<Record<string, string>>
  readonly pathFor: (
    derived: Readonly<Record<string, string>> | undefined,
  ) => string | undefined
  readonly statusEnvironmentFor?: (
    derived: Readonly<Record<string, string>> | undefined,
  ) => Readonly<Record<string, string>>
  readonly status?: ProgramStatusReader
}

export const missingProgramSentence = (program: Pick<AgentProgram, "id" | "label" | "install">, executable: string): string =>
  boundReason(`${program.label ?? program.id} is not installed: "${executable}" is not on the launch PATH${program.install === undefined ? "" : ` — ${program.install}`}.`)

export type ProgramStatusRun = (
  argv: readonly string[],
  options: { readonly env: Readonly<Record<string, string>>; readonly cwd: string },
) => Promise<ProgramStatusResult>

export type ProgramStatusOutcome =
  | { readonly kind: "signed-in" }
  | { readonly kind: "signed-out" }
  | { readonly kind: "unknown"; readonly why: string }

export type ProgramStatusReader = {
  read(
    program: AgentProgram,
    executable: string,
    env: Readonly<Record<string, string>>,
    cwd: string,
  ): Promise<ProgramStatusOutcome>
}

export const PROGRAM_STATUS_TTL_MS = 15_000
const PROGRAM_STATUS_ENTRIES_MAX = 64

export const createProgramStatusReader = (options: {
  readonly run: ProgramStatusRun
  readonly now: () => number
  readonly ttlMs?: number
}): ProgramStatusReader => {
  const ttlMs = options.ttlMs ?? PROGRAM_STATUS_TTL_MS
  const kept = new Map<string, { readonly at: number; readonly outcome: Promise<ProgramStatusOutcome> }>()
  const ask = async (program: AgentProgram, argv: readonly string[], env: Readonly<Record<string, string>>, cwd: string): Promise<ProgramStatusOutcome> => {
    const status = program.status!
    let result: ProgramStatusResult
    try {
      result = await options.run(argv, { env, cwd })
    } catch (failure) {
      return { kind: "unknown", why: reasonOf(failure) }
    }
    try {
      const read = status.read(result)
      return read === "signed-in" || read === "signed-out" ? { kind: read } : { kind: "unknown", why: "its status command's answer could not be read." }
    } catch (failure) {
      return { kind: "unknown", why: reasonOf(failure) }
    }
  }
  return {
    read: (program, executable, env, cwd) => {
      const argv = [executable, ...(program.status?.args ?? [])]
      const key = JSON.stringify([argv, cwd, digest(JSON.stringify(Object.entries(env).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))))])
      const now = options.now()
      const standing = kept.get(key)
      if (standing !== undefined && now - standing.at < ttlMs) return standing.outcome
      const outcome = ask(program, argv, env, cwd)
      kept.delete(key)
      kept.set(key, { at: now, outcome })
      while (kept.size > PROGRAM_STATUS_ENTRIES_MAX) kept.delete(kept.keys().next().value!)
      return outcome
    },
  }
}

export const programAvailability = async (
  input: ProgramAvailabilityInput,
): Promise<readonly ConversationProgram[]> =>
  Promise.all(input.programs.map((program) => candidateAvailability(program, input)))

const candidateAvailability = async (
  program: AgentProgram,
  input: ProgramAvailabilityInput,
): Promise<ConversationProgram> => {
  const row = await candidateState(program, input)
  return {
    ...row,
    ...(isProgramIcon(program.icon) ? { icon: program.icon } : {}),
    ...(program.effort.kind === "none" ? {} : { efforts: [...program.effort.levels] }),
  }
}

const candidateState = async (
  program: AgentProgram,
  input: ProgramAvailabilityInput,
): Promise<ConversationProgram> => {
  const label = program.label ?? program.id
  try {
    expectConversationTransport(program.transport, `The agent program "${program.id}"`)
    const files = launchFilePaths(input.root, input.sessionId, launchFileManifest(program.files))
    const skills = input.skillsFor(program)
    const derived = program.command({ newId: input.newId,
      stateDir: input.stateDir,
      ...(skills === undefined ? {} : { skills }),
      ...(files === undefined ? {} : { files }),
      ...(program.id === input.currentProgram && input.resume !== undefined
        ? { resume: input.resume }
        : {}),
      environment: input.launchEnvironment,
    })
    input.environmentFor(derived.env)
    const found = await resolveExecutable(derived.executable, input.pathFor(derived.env), input.cwd)
    if (found === undefined) {
      return { id: program.id, label, state: "missing", available: false, reason: `${label} is not on the launch PATH.` }
    }
    if (program.status === undefined || input.status === undefined || input.statusEnvironmentFor === undefined) {
      return { id: program.id, label, state: "installed", available: true,
        ...(program.availabilityNote === undefined ? {} : { reason: program.availabilityNote }) }
    }
    const outcome = await input.status.read(program, found, input.statusEnvironmentFor(derived.env), input.cwd)
    switch (outcome.kind) {
      case "signed-in":
        return { id: program.id, label, state: "ready", available: true }
      case "signed-out":
        return {
          id: program.id,
          label,
          state: "signed-out",
          available: false,
          reason: boundReason(`${label} is not signed in${program.status.signIn === undefined ? "." : `: ${program.status.signIn}.`}`),
        }
      case "unknown":
        return { id: program.id, label, state: "installed", available: true, reason: "Sign-in status unavailable." }
    }
  } catch (failure) {
    return { id: program.id, label, state: "unavailable", available: false, reason: boundReason(reasonOf(failure)) }
  }
}

export const resolveExecutable = async (
  executable: string,
  pathValue: string | undefined,
  cwd: string,
): Promise<string | undefined> => {
  if (executable.length === 0) return undefined
  if (executable.includes("/")) {
    const candidate = isAbsolute(executable) ? executable : resolve(cwd, executable)
    return (await executableAt(candidate)) ? candidate : undefined
  }
  const directories = (pathValue ?? "")
    .split(":")
    .filter((directory) => directory.length > 0)
  for (const directory of directories) {
    const candidate = isAbsolute(directory)
      ? join(directory, executable)
      : resolve(cwd, directory, executable)
    if (await executableAt(candidate)) return candidate
  }
  return undefined
}
