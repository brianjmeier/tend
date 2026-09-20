/**
 * Terminals and machines (§10): the adapter interface anyone can implement,
 * and where a context runs — written explicitly in every context.
 */

import type { Launch } from "./handle"
import { isNonNullObject, refuseUnknownKeys, speakably } from "./refusals"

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

/**
 * The agent program a context's conversations run (chat-surface §5) — the
 * conversation counterpart of `Terminal`, and like it, authoring-side code
 * against a public interface. The daemon owns the session file's path and
 * the child's custody; the program owns only what to run for one file.
 * `id` names a program universe — compared, never interpreted.
 */
export interface AgentProgram {
  readonly id: string
  /** Source data copied to private immutable files for this session's launch. */
  readonly files?: Readonly<Record<string, string>>
  command(input: { sessionFile: string; files?: Readonly<Record<string, string>> }): {
    executable: string
    args: string[]
    env?: Record<string, string>
  }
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
  | {
      readonly transport: "local"
      readonly terminal: Terminal
      readonly agent?: AgentProgram
    }
  | {
      readonly transport: "ssh"
      readonly host: string
      readonly terminal: Terminal
      readonly agent?: AgentProgram
    }

const isTerminal = (value: unknown): value is Terminal =>
  isNonNullObject(value) &&
  typeof value.id === "string" &&
  value.id.length > 0 &&
  typeof value.spawn === "function" &&
  typeof value.alive === "function" &&
  typeof value.kill === "function" &&
  typeof value.attach === "function"

const isAgentProgram = (value: unknown): value is AgentProgram =>
  isNonNullObject(value) &&
  typeof value.id === "string" &&
  value.id.length > 0 &&
  typeof value.command === "function"

const MACHINE_KEYS = ["terminal", "agent"]

/* A machine is proven by where it was made, not by what it looks like:
   only local() and ssh() mint one. */
const declaredMachines = new WeakSet<object>()

const declare = (machine: MachineDeclaration): MachineDeclaration => {
  declaredMachines.add(machine)
  return Object.freeze(machine)
}

export const isMachineDeclaration = (value: unknown): value is MachineDeclaration =>
  typeof value === "object" && value !== null && declaredMachines.has(value)

const machineParts = (
  options: Record<string, unknown>,
  where: string,
): { terminal: Terminal; agent?: AgentProgram } => ({
  terminal: isTerminal(options.terminal)
    ? options.terminal
    : speakably(
        `${where} needs a terminal implementing the Terminal interface — id, spawn, alive, kill, attach.`,
      ),
  ...(options.agent === undefined
    ? {}
    : {
        agent: isAgentProgram(options.agent)
          ? options.agent
          : speakably(
              `${where} needs an agent implementing the AgentProgram interface — id, command.`,
            ),
      }),
})

/** This machine: the user's computer. The terminal is still yours to name;
 *  the agent is optional — a context without one spawns no conversations. */
export const local = (options: {
  terminal: Terminal
  agent?: AgentProgram
}): MachineDeclaration => {
  if (!isNonNullObject(options)) {
    speakably("local(...) needs an options object naming its terminal.")
  }
  refuseUnknownKeys(options, MACHINE_KEYS, "local(...)")
  return declare({
    transport: "local",
    ...machineParts(options, "local(...)"),
  })
}

/** Another machine, reached over ssh. Auth is ~/.ssh/config's business. */
export const ssh = (options: {
  host: string
  terminal: Terminal
  agent?: AgentProgram
}): MachineDeclaration => {
  if (!isNonNullObject(options)) {
    speakably("ssh(...) needs an options object naming its host and terminal.")
  }
  refuseUnknownKeys(options, ["host", ...MACHINE_KEYS], "ssh(...)")
  if (typeof options.host !== "string" || options.host.trim().length === 0) {
    speakably("ssh(...) needs a host.")
  }
  return declare({
    transport: "ssh",
    host: options.host,
    ...machineParts(options, "ssh(...)"),
  })
}
