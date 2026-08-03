/**
 * Sessions (§5): spawn, kill, revive — the verbs, the credential, and the
 * poll that keeps `alive` honest.
 *
 * The host knows terminals only through the §10 interface, and it reaches
 * an instance through a registry hosting fills at activation: a context's
 * declared adapter is registered under its id, and remembered under its
 * `Terminal.id` too, so a session can outlive its context's code (§11 keeps
 * the record; the daemon-lifetime instance keeps the reach). A session
 * whose adapter is gone entirely — user-written, daemon restarted, context
 * removed — keeps its last-known facts and answers verbs with the one
 * honest sentence there is.
 *
 * The credential (§5): every spawn injects `TEND_SOCKET` and a fresh
 * `TEND_SESSION_TOKEN` into the terminal's environment. The token is
 * minted at spawn and re-minted at revive, lives in the state document,
 * and never appears in the *recorded* launch — the record is the author's
 * launch verbatim, so a revive re-runs exactly what was asked and injects
 * fresh credentials on top.
 *
 * Scope rides the verbs (§5): a context's verbs reach its own sessions; the
 * user's reach every session. Both are this one implementation behind two
 * facades — same writer, same rules, different walls.
 *
 * `adapter-failing` is this host's condition: a failing adapter call lands
 * it on the owning context's frame, and the next call that succeeds takes
 * it back off (§7's re-derivation: the condition ended).
 */

import type {
  SessionRecord,
  StateDocument,
} from "./state-document"
import type { StateWriter } from "./state-writer"
import { realTimers, type Timers } from "./loop-host"
import type { SessionVerbs } from "./tend-handle"
import { isSessionDisplayName } from "./wire-vocabulary"
import type { Launch, Terminal } from "./tend/index"

/** §10: Machine.id is "local" on the user's computer; 17 threads the rest. */
const LOCAL_MACHINE_ID = "local"

const ALIVE_POLL_MS = 2_000

/* The explicit annotation lets a `speakably(...)` branch end control flow
   for the checker — the guards after it narrow on their own. */
const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** The §5 spawn input, strictly: exactly these keys, exactly these shapes. */
const validateSpawnInput = (input: {
  displayName: string
  launch: Launch
}): { displayName: string; launch: Launch } => {
  if (typeof input !== "object" || input === null) {
    speakably("spawn needs { displayName, launch }.")
  }
  for (const key of Object.keys(input)) {
    if (key !== "displayName" && key !== "launch") {
      speakably(`spawn does not know the key "${key}".`)
    }
  }
  if (!isSessionDisplayName(input.displayName)) {
    speakably(
      "The display name must be one trimmed line, at most 80 characters.",
    )
  }
  const launch = input.launch as Launch | undefined
  if (typeof launch !== "object" || launch === null) {
    speakably("spawn needs its launch: { executable, args?, cwd?, env? }.")
  }
  for (const key of Object.keys(launch)) {
    if (!["executable", "args", "cwd", "env"].includes(key)) {
      speakably(`The launch does not know the key "${key}".`)
    }
  }
  if (typeof launch.executable !== "string" || launch.executable.length === 0) {
    speakably("The launch needs a non-empty executable.")
  }
  if (
    launch.args !== undefined &&
    (!Array.isArray(launch.args) ||
      launch.args.some((argument) => typeof argument !== "string"))
  ) {
    speakably("The launch args must be an array of strings.")
  }
  if (launch.cwd !== undefined && typeof launch.cwd !== "string") {
    speakably("The launch cwd must be a string.")
  }
  if (launch.env !== undefined) {
    if (typeof launch.env !== "object" || launch.env === null) {
      speakably("The launch env must be an object of strings.")
    }
    for (const [name, value] of Object.entries(launch.env)) {
      if (typeof value !== "string") {
        speakably(`The launch env value for "${name}" must be a string.`)
      }
    }
  }
  const copy: Launch = { executable: launch.executable }
  if (launch.args !== undefined) copy.args = [...launch.args]
  if (launch.cwd !== undefined) copy.cwd = launch.cwd
  if (launch.env !== undefined) copy.env = { ...launch.env }
  return { displayName: input.displayName, launch: copy }
}

export type UserSessionVerbs = {
  spawnInto(
    contextId: string,
    input: { displayName: string; launch: Launch },
  ): Promise<{ id: string }>
  kill(id: string): Promise<void>
  revive(id: string): Promise<void>
  move(id: string, contextId: string): Promise<void>
  archive(id: string): Promise<void>
  restore(id: string): Promise<void>
  rename(id: string, displayName: string): Promise<void>
  /** The Session-history drawer's read: the archived records. */
  archived(): Array<{ contextId: string; id: string; displayName: string }>
}

/** What move and arrival need from hosting — wired by the daemon entry. */
export type HostingPort = {
  /** The destination's declared facts, when it is running. */
  declaredFacts(
    contextId: string,
  ): { machine: string; terminal: string } | undefined
  /** Fire the destination's arrival (§6) — after the move commits. */
  runArrival(
    contextId: string,
    session: { id: string; displayName: string; alive: boolean },
  ): Promise<void>
}

export type SessionHost = {
  /** Hosting's surface for move legality and arrivals. */
  wireHosting(port: HostingPort): void
  /** §7's read procedure: the AttachCommand take-over runs, from the
   *  session's own recorded terminal. */
  attachCommandFor(id: string): { argv: string[]; env?: Record<string, string> }
  /** The context-scoped implementation the tend handle delegates to. */
  verbsFor(contextId: string): SessionVerbs
  /** The user's reach: every verb on every context (§5). */
  userVerbs(): UserSessionVerbs
  /** Hosting calls this at activation; the instance is remembered by
   *  Terminal.id too, so sessions outlive their context's code. */
  registerAdapter(contextId: string, terminal: Terminal): void
  unregisterAdapter(contextId: string): void
  /** One alive pass — the poll's tick, and boot reconciliation's whole. */
  pollOnce(): Promise<void>
  /** The poll on its own tick (seconds, not configurable). */
  startPolling(): void
  stop(): Promise<void>
}

export const createSessionHost = (options: {
  writer: StateWriter
  socketPath: string
  timers?: Timers
}): SessionHost => {
  const { writer, socketPath } = options
  const timers = options.timers ?? realTimers
  const byContext = new Map<string, Terminal>()
  const byTerminalId = new Map<string, Terminal>()
  let hostingPort: HostingPort | undefined
  let pollTimer: unknown
  let stopped = false
  let inFlightPoll: Promise<void> | null = null

  const findSession = (
    id: string,
  ): { contextId: string; session: SessionRecord } | undefined => {
    for (const context of writer.current().contexts) {
      const session = context.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return { contextId: context.id, session }
    }
    return undefined
  }

  const adapterFor = (
    contextId: string,
    terminalId: string,
  ): Terminal | undefined =>
    byContext.get(contextId) ?? byTerminalId.get(terminalId)

  /** Replace this host's narration on a context, leaving other kinds alone. */
  const narrateAdapter = async (contextId: string, failure: string | null) => {
    const context = writer
      .current()
      .contexts.find((candidate) => candidate.id === contextId)
    if (context === undefined) return
    const standing = context.conditions.find(
      (condition) => condition.kind === "adapter-failing",
    )
    if (
      failure === null ? standing === undefined : standing?.detail === failure
    ) {
      return
    }
    await writer.write((document: StateDocument) => ({
      ...document,
      contexts: document.contexts.map((candidate) =>
        candidate.id === contextId
          ? {
              ...candidate,
              conditions: [
                ...candidate.conditions.filter(
                  (condition) => condition.kind !== "adapter-failing",
                ),
                ...(failure === null
                  ? []
                  : [{ kind: "adapter-failing" as const, detail: failure }]),
              ],
            }
          : candidate,
      ),
    }))
  }

  /** Run one adapter call under the frame contract: failure narrates and
   *  rethrows speakably; success clears the narration. */
  const throughAdapter = async <Result>(
    contextId: string,
    call: () => Promise<Result>,
  ): Promise<Result> => {
    try {
      const result = await call()
      await narrateAdapter(contextId, null)
      return result
    } catch (error) {
      await narrateAdapter(contextId, messageOf(error))
      throw new Error(messageOf(error))
    }
  }

  const spawnInto = async (
    contextId: string,
    rawInput: { displayName: string; launch: Launch },
  ): Promise<{ id: string }> => {
    const { displayName, launch } = validateSpawnInput(rawInput)
    const context = writer
      .current()
      .contexts.find((candidate) => candidate.id === contextId)
    if (context === undefined) {
      speakably(`The context "${contextId}" is not on the canvas.`)
    }
    const terminal = byContext.get(contextId)
    if (terminal === undefined) {
      speakably(
        `The context "${contextId}" has no running adapter to spawn into.`,
      )
    }
    const id = `sess-${crypto.randomUUID().slice(0, 13)}`
    const token = crypto.randomUUID().replaceAll("-", "")
    const terminalSessionId = await throughAdapter(contextId, () =>
      terminal.spawn({
        ...launch,
        env: {
          ...launch.env,
          TEND_SOCKET: socketPath,
          TEND_SESSION_TOKEN: token,
        },
      }),
    )
    await writer.write((document: StateDocument) => {
      if (!document.contexts.some((candidate) => candidate.id === contextId)) {
        speakably(`The context "${contextId}" left the canvas mid-spawn.`)
      }
      return {
        ...document,
        contexts: document.contexts.map((candidate) =>
          candidate.id === contextId
            ? {
                ...candidate,
                sessions: [
                  ...candidate.sessions,
                  {
                    id,
                    displayName,
                    alive: true,
                    machine: LOCAL_MACHINE_ID,
                    terminal: terminal.id,
                    terminalSessionId,
                    token,
                    launch,
                    card: { context: null, agent: null },
                  },
                ],
              }
            : candidate,
        ),
      }
    })
    return { id }
  }

  const killSession = async (id: string, withinContextId?: string) => {
    const found = findSession(id)
    if (found === undefined) {
      speakably(`The session "${id}" does not exist.`)
    }
    if (withinContextId !== undefined && found.contextId !== withinContextId) {
      speakably(
        `The session "${id}" belongs to "${found.contextId}" — a context kills only its own sessions.`,
      )
    }
    const adapter = adapterFor(found.contextId, found.session.terminal)
    if (adapter === undefined) {
      speakably(
        `The "${found.session.terminal}" adapter that held "${id}" is gone; restore its context to reach the session again.`,
      )
    }
    if (found.session.terminalSessionId !== null) {
      await throughAdapter(found.contextId, () =>
        adapter.kill(found.session.terminalSessionId!),
      )
    }
    await writer.write((document: StateDocument) => ({
      ...document,
      contexts: document.contexts.map((candidate) => ({
        ...candidate,
        sessions: candidate.sessions.filter(
          (session) => session.id !== id,
        ),
      })),
    }))
  }

  const reviveSession = async (id: string, withinContextId?: string) => {
    const found = findSession(id)
    if (found === undefined) {
      speakably(`The session "${id}" does not exist.`)
    }
    if (withinContextId !== undefined && found.contextId !== withinContextId) {
      speakably(
        `The session "${id}" belongs to "${found.contextId}" — a context revives only its own sessions.`,
      )
    }
    if (found.session.alive) return
    const adapter = adapterFor(found.contextId, found.session.terminal)
    if (adapter === undefined) {
      speakably(
        `The "${found.session.terminal}" adapter that held "${id}" is gone; restore its context to revive the session.`,
      )
    }
    const token = crypto.randomUUID().replaceAll("-", "")
    const terminalSessionId = await throughAdapter(found.contextId, async () => {
      /* Clear the terminal's remnant first (§5) — an attach against a corpse
         resurrects the suspended layout instead of running the launch. */
      if (found.session.terminalSessionId !== null) {
        await adapter.kill(found.session.terminalSessionId)
      }
      return adapter.spawn({
        ...found.session.launch,
        env: {
          ...found.session.launch.env,
          TEND_SOCKET: socketPath,
          TEND_SESSION_TOKEN: token,
        },
      })
    })
    await writer.write((document: StateDocument) => ({
      ...document,
      contexts: document.contexts.map((candidate) => ({
        ...candidate,
        sessions: candidate.sessions.map((session) =>
          session.id === id
            ? { ...session, alive: true, terminalSessionId, token }
            : session,
        ),
      })),
    }))
  }

  const moveSession = async (
    id: string,
    targetContextId: string,
    withinContextId?: string,
  ): Promise<void> => {
    const found = findSession(id)
    if (found === undefined) {
      speakably(`The session "${id}" does not exist.`)
    }
    if (withinContextId !== undefined && found.contextId !== withinContextId) {
      speakably(
        `The session "${id}" belongs to "${found.contextId}" — move belongs to the current owner, and to the user.`,
      )
    }
    const destination = hostingPort?.declaredFacts(targetContextId)
    if (destination === undefined) {
      speakably(`The context "${targetContextId}" is not running.`)
    }
    /* §5: legal only between like homes. The session's recorded facts are
       compared to the destination's declaration — which also covers a
       session whose own context left the canvas. */
    if (
      destination.machine !== found.session.machine ||
      destination.terminal !== found.session.terminal
    ) {
      speakably(
        `The session "${id}" lives on ${found.session.machine}/${found.session.terminal}; ` +
          `"${targetContextId}" declares ${destination.machine}/${destination.terminal} — ` +
          `a move is legal only between contexts declaring the same machine and terminal.`,
      )
    }
    await writer.write((document: StateDocument) => {
      const moving = document.contexts
        .flatMap((context) => context.sessions)
        .find((session) => session.id === id)
      if (
        moving === undefined ||
        !document.contexts.some((context) => context.id === targetContextId)
      ) {
        speakably(`The move of "${id}" could not commit.`)
      }
      return {
        ...document,
        contexts: document.contexts.map((context) =>
          context.id === targetContextId
            ? {
                ...context,
                sessions: [
                  ...context.sessions,
                  /* Ownership only: the new owner has not spoken, so the
                     context slot clears; the agent's slot rides along. */
                  { ...moving, card: { ...moving.card, context: null } },
                ],
              }
            : {
                ...context,
                sessions: context.sessions.filter(
                  (session) => session.id !== id,
                ),
              },
        ),
      }
    })
    /* The move resolved on accept; the arrival runs after the commit and
       its failure lands on the frame (§6), never on this caller. */
    void hostingPort?.runArrival(targetContextId, {
      id,
      displayName: found.session.displayName,
      alive: found.session.alive,
    })
  }

  const attachCommandFor = (
    id: string,
  ): { argv: string[]; env?: Record<string, string> } => {
    const found = findSession(id)
    if (found === undefined) {
      speakably(`The session "${id}" does not exist.`)
    }
    if (found.session.terminalSessionId === null) {
      speakably(`The session "${id}" has no terminal to attach to.`)
    }
    const adapter = adapterFor(found.contextId, found.session.terminal)
    if (adapter === undefined) {
      speakably(
        `The "${found.session.terminal}" adapter that held "${id}" is gone; restore its context to attach.`,
      )
    }
    const command = adapter.attach(found.session.terminalSessionId)
    if (
      !Array.isArray(command?.argv) ||
      command.argv.length === 0 ||
      command.argv.some((part) => typeof part !== "string" || part.length === 0)
    ) {
      speakably(
        `The "${found.session.terminal}" adapter answered a malformed attach command.`,
      )
    }
    return {
      argv: [...command.argv],
      ...(command.env === undefined ? {} : { env: { ...command.env } }),
    }
  }

  const archiveSession = async (id: string, withinContextId?: string) => {
    const found = findSession(id)
    if (found === undefined) {
      speakably(`The session "${id}" does not exist.`)
    }
    if (withinContextId !== undefined && found.contextId !== withinContextId) {
      speakably(
        `The session "${id}" belongs to "${found.contextId}" — a context archives only its own sessions.`,
      )
    }
    /* The record survives; the terminal's session does not. A gone adapter
       still archives — the record is the point, and the terminal side is
       already beyond reach. */
    const adapter = adapterFor(found.contextId, found.session.terminal)
    if (adapter !== undefined && found.session.terminalSessionId !== null) {
      await throughAdapter(found.contextId, () =>
        adapter.kill(found.session.terminalSessionId!),
      )
    }
    await writer.write((document: StateDocument) => ({
      ...document,
      contexts: document.contexts.map((candidate) => ({
        ...candidate,
        sessions: candidate.sessions.filter((session) => session.id !== id),
      })),
      archived: [
        ...document.archived,
        {
          contextId: found.contextId,
          session: { ...found.session, alive: false },
        },
      ],
    }))
  }

  const restoreSession = async (id: string, withinContextId?: string) => {
    const entry = writer
      .current()
      .archived.find((candidate) => candidate.session.id === id)
    if (entry === undefined) {
      speakably(`The session "${id}" is not in the archive.`)
    }
    if (withinContextId !== undefined && entry.contextId !== withinContextId) {
      speakably(
        `The session "${id}" belongs to "${entry.contextId}" — a context restores only its own sessions.`,
      )
    }
    await writer.write((document: StateDocument) => {
      if (
        !document.contexts.some(
          (candidate) => candidate.id === entry.contextId,
        )
      ) {
        speakably(
          `The context "${entry.contextId}" is not on the canvas; restore after it returns.`,
        )
      }
      return {
        ...document,
        contexts: document.contexts.map((candidate) =>
          candidate.id === entry.contextId
            ? {
                ...candidate,
                sessions: [
                  ...candidate.sessions,
                  { ...entry.session, alive: false },
                ],
              }
            : candidate,
        ),
        archived: document.archived.filter(
          (candidate) => candidate.session.id !== id,
        ),
      }
    })
  }

  const renameSession = async (
    id: string,
    displayName: string,
    withinContextId?: string,
  ) => {
    if (!isSessionDisplayName(displayName)) {
      speakably(
        "The display name must be one trimmed line, at most 80 characters.",
      )
    }
    const found = findSession(id)
    if (found === undefined) {
      speakably(`The session "${id}" does not exist.`)
    }
    if (withinContextId !== undefined && found.contextId !== withinContextId) {
      speakably(
        `The session "${id}" belongs to "${found.contextId}" — a context renames only its own sessions.`,
      )
    }
    await writer.write((document: StateDocument) => ({
      ...document,
      contexts: document.contexts.map((candidate) => ({
        ...candidate,
        sessions: candidate.sessions.map((session) =>
          session.id === id ? { ...session, displayName } : session,
        ),
      })),
    }))
  }

  const pollOnce = async (): Promise<void> => {
    const document = writer.current()
    for (const context of document.contexts) {
      const failures: string[] = []
      const deaths = new Set<string>()
      let sawAdapter = false
      for (const session of context.sessions) {
        if (!session.alive || session.terminalSessionId === null) continue
        const adapter = adapterFor(context.id, session.terminal)
        /* No adapter, no answer: the last-known fact stands, quietly — the
           record's owner already wears context-unavailable if its code left. */
        if (adapter === undefined) continue
        sawAdapter = true
        try {
          if (!(await adapter.alive(session.terminalSessionId))) {
            deaths.add(session.id)
          }
        } catch (error) {
          failures.push(messageOf(error))
        }
      }
      if (deaths.size > 0) {
        await writer.write((current: StateDocument) => ({
          ...current,
          contexts: current.contexts.map((candidate) =>
            candidate.id === context.id
              ? {
                  ...candidate,
                  sessions: candidate.sessions.map((session) =>
                    deaths.has(session.id)
                      ? { ...session, alive: false }
                      : session,
                  ),
                }
              : candidate,
          ),
        }))
      }
      if (failures.length > 0) {
        await narrateAdapter(context.id, failures[0]!)
      } else if (sawAdapter) {
        await narrateAdapter(context.id, null)
      }
    }
  }

  const schedulePoll = () => {
    if (stopped) return
    pollTimer = timers.setTimeout(() => {
      inFlightPoll = pollOnce().finally(() => {
        inFlightPoll = null
        schedulePoll()
      })
    }, ALIVE_POLL_MS)
  }

  return {
    verbsFor: (contextId): SessionVerbs => ({
      spawn: (input) => spawnInto(contextId, input),
      kill: (id) => killSession(id, contextId),
      revive: (id) => reviveSession(id, contextId),
      move: (id, targetContextId) =>
        moveSession(id, targetContextId, contextId),
      archive: (id) => archiveSession(id, contextId),
      restore: (id) => restoreSession(id, contextId),
      rename: (id, displayName) => renameSession(id, displayName, contextId),
      draw: () =>
        Promise.reject(new Error("The verb sessions.draw is not built yet.")),
    }),
    userVerbs: (): UserSessionVerbs => ({
      spawnInto: (contextId, input) => spawnInto(contextId, input),
      kill: (id) => killSession(id),
      revive: (id) => reviveSession(id),
      move: (id, contextId) => moveSession(id, contextId),
      archive: (id) => archiveSession(id),
      restore: (id) => restoreSession(id),
      rename: (id, displayName) => renameSession(id, displayName),
      archived: () =>
        writer.current().archived.map((entry) => ({
          contextId: entry.contextId,
          id: entry.session.id,
          displayName: entry.session.displayName,
        })),
    }),
    wireHosting: (port) => {
      hostingPort = port
    },
    attachCommandFor,
    registerAdapter: (contextId, terminal) => {
      byContext.set(contextId, terminal)
      byTerminalId.set(terminal.id, terminal)
    },
    unregisterAdapter: (contextId) => {
      byContext.delete(contextId)
    },
    pollOnce,
    startPolling: () => {
      schedulePoll()
    },
    stop: async () => {
      stopped = true
      timers.clearTimeout(pollTimer)
      await (inFlightPoll ?? Promise.resolve())
    },
  }
}
