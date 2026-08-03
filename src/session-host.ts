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

import { narrateCondition } from "./condition-narration"
import type {
  SessionRecord,
  StateDocument,
} from "./state-document"
import type { StateWriter } from "./state-writer"
import { clampDetail, realTimers, type Timers } from "./loop-host"
import {
  toJsonPaint,
  type MutationLease,
  type SessionVerbs,
} from "./tend-handle"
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
  /** The user's card draw lands in the context slot (§5). */
  draw(id: string, card: unknown): Promise<void>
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
  verbsFor(contextId: string, lease?: MutationLease): SessionVerbs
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

  /** Registry reach lasts only while a running context or durable session
   *  record can still name the adapter. In-flight calls retain their own
   *  local reference until completion. */
  const pruneAdapterRegistry = (): void => {
    const referenced = new Set(
      [...byContext.values()].map((terminal) => terminal.id),
    )
    for (const context of writer.current().contexts) {
      for (const session of context.sessions) referenced.add(session.terminal)
    }
    for (const entry of writer.current().archived) {
      referenced.add(entry.session.terminal)
    }
    for (const terminalId of byTerminalId.keys()) {
      if (!referenced.has(terminalId)) byTerminalId.delete(terminalId)
    }
  }

  /** The session and its owner, or the one refusal every verb answers alike. */
  const requireSession = (
    id: string,
  ): { contextId: string; session: SessionRecord } => {
    for (const context of writer.current().contexts) {
      const session = context.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return { contextId: context.id, session }
    }
    return speakably(`The session "${id}" does not exist.`)
  }

  /** §5's wall: a context reaches only its own sessions; the user (no
   *  withinContextId) reaches every one. The clause is the verb's own law. */
  const requireOwnership = (
    id: string,
    ownerContextId: string,
    withinContextId: string | undefined,
    clause: string,
  ): void => {
    if (withinContextId !== undefined && ownerContextId !== withinContextId) {
      speakably(`The session "${id}" belongs to "${ownerContextId}" — ${clause}.`)
    }
  }

  type SessionIncarnation = Pick<
    SessionRecord,
    "terminalSessionId" | "alive"
  >

  const incarnationOf = (session: SessionRecord): SessionIncarnation => ({
    terminalSessionId: session.terminalSessionId,
    alive: session.alive,
  })

  const isIncarnation = (
    session: SessionRecord,
    expected: SessionIncarnation,
  ): boolean =>
    session.terminalSessionId === expected.terminalSessionId &&
    session.alive === expected.alive

  /** Kill and archive judge one notch wider: their own adapter.kill races
   *  the alive-poll, so a record still wearing the judged terminalSessionId
   *  but freshly dead is the verb's own fact converged — the terminal
   *  session is gone either way. A changed terminalSessionId still refuses:
   *  that is a revive this commit never judged. */
  const isIncarnationOrItsDeath = (
    session: SessionRecord,
    expected: SessionIncarnation,
  ): boolean =>
    session.terminalSessionId === expected.terminalSessionId &&
    (session.alive === expected.alive || (expected.alive && !session.alive))

  /** Move's width: ownership never judges `alive` — §5 keeps a dead session
   *  owned and movable — but a revive mid-move re-spawns under a new
   *  terminalSessionId, a world the commit never judged. */
  const isSameTerminalIncarnation = (
    session: SessionRecord,
    expected: SessionIncarnation,
  ): boolean => session.terminalSessionId === expected.terminalSessionId

  /** The record as it stands at commit, or the refusal when it left the
   *  canvas while the verb was queued. Rename and the card draw need no
   *  more: they touch neither the terminal nor `alive`, so identity — with
   *  the ownership wall re-checked beside this — is their whole width. */
  const requireSessionAtCommit = (
    document: StateDocument,
    id: string,
    refusal: string,
  ): { contextId: string; session: SessionRecord } => {
    for (const context of document.contexts) {
      const session = context.sessions.find((candidate) => candidate.id === id)
      if (session !== undefined) return { contextId: context.id, session }
    }
    return speakably(refusal)
  }

  /** The session as it stands at commit — refused unless it still wears the
   *  incarnation the caller judged before awaiting external work. `matches`
   *  is the verb's CAS width over {terminalSessionId, alive}: revive demands
   *  both exactly; kill and archive tolerate the one convergent drift; move
   *  pins the terminalSessionId alone. */
  const requireCurrentIncarnation = (
    document: StateDocument,
    id: string,
    expected: SessionIncarnation,
    refusal: string,
    matches: (
      session: SessionRecord,
      expected: SessionIncarnation,
    ) => boolean = isIncarnation,
  ): { contextId: string; session: SessionRecord } => {
    const found = requireSessionAtCommit(document, id, refusal)
    if (!matches(found.session, expected)) speakably(refusal)
    return found
  }

  const adapterFor = (
    contextId: string,
    terminalId: string,
  ): Terminal | undefined => {
    /* The context's registered adapter answers only for sessions recorded
       in ITS universe: a context reloaded onto a different terminal must
       not answer its old sessions' verbs from the wrong one — the recorded
       Terminal.id is the arbiter, the instance registry just the reach. */
    const contextAdapter = byContext.get(contextId)
    if (contextAdapter?.id === terminalId) return contextAdapter
    return byTerminalId.get(terminalId)
  }

  const mintToken = (): string => crypto.randomUUID().replaceAll("-", "")

  /** The credential, laid over the recorded launch: minted at spawn,
   *  re-minted at revive, never part of the record itself. */
  const withCredential = (launch: Launch, token: string): Launch => ({
    ...launch,
    env: {
      ...launch.env,
      TEND_SOCKET: socketPath,
      TEND_SESSION_TOKEN: token,
    },
  })

  /** This host's own kind on the shared condition list — nobody else's. */
  const narrateAdapter = (
    contextId: string,
    failure: string | null,
    lease?: MutationLease,
  ) =>
    narrateCondition(
      writer,
      contextId,
      "adapter-failing",
      failure,
      lease?.assertLive,
    )

  /** Run one adapter call under the frame contract: failure narrates and
   *  rethrows speakably; success clears the narration. */
  const throughAdapter = async <Result>(
    contextId: string,
    call: () => Promise<Result>,
    options: {
      lease?: MutationLease
      compensate?: (result: Result) => Promise<void>
    } = {},
  ): Promise<Result> => {
    let result: Result
    try {
      result = await call()
    } catch (error) {
      try {
        options.lease?.assertLive()
      } catch (leaseError) {
        /* The frame belongs to the living activation, but the adapter's own
           complaint must still land somewhere before the lease error buries
           it — the console is that somewhere. */
        console.error("[tend] a retired adapter call failed:", messageOf(error))
        throw leaseError
      }
      await narrateAdapter(
        contextId,
        clampDetail(messageOf(error), "The adapter call failed."),
        options.lease,
      )
      throw new Error(messageOf(error))
    }
    try {
      options.lease?.assertLive()
      await narrateAdapter(contextId, null, options.lease)
      return result
    } catch (error) {
      await options.compensate?.(result).catch((cleanupError) => {
        console.error(
          "[tend] a retired adapter call could not be reconciled:",
          cleanupError,
        )
      })
      throw error
    }
  }

  /** An external kill cannot be undone. When the commit that would record
   *  it is refused — a revoked lease, a changed world — the record must
   *  still absorb the irreversible fact: that terminal session is gone, so
   *  the incarnation still wearing it flips to alive: false. */
  const markTerminalDead = async (
    id: string,
    terminalSessionId: string,
  ): Promise<void> => {
    await writer.write((document: StateDocument) => ({
      ...document,
      contexts: document.contexts.map((context) => ({
        ...context,
        sessions: context.sessions.map((session) =>
          session.id === id &&
          session.terminalSessionId === terminalSessionId &&
          session.alive
            ? { ...session, alive: false }
            : session,
        ),
      })),
    }))
  }

  const spawnInto = async (
    contextId: string,
    rawInput: { displayName: string; launch: Launch },
    lease?: MutationLease,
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
    const token = mintToken()
    const terminalSessionId = await throughAdapter(
      contextId,
      () => terminal.spawn(withCredential(launch, token)),
      {
        lease,
        compensate: async (spawnedId) => {
          await terminal.kill(spawnedId)
        },
      },
    )
    const commit = writer.write((document: StateDocument) => {
      lease?.assertLive()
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
    /* A refused commit must not orphan the terminal session it already
       spawned — with credentials injected, nothing else would ever know
       to kill it. */
    try {
      await commit
    } catch (error) {
      await terminal.kill(terminalSessionId).catch((cleanupError) => {
        console.error("[tend] a refused spawn's terminal session could not be cleaned:", cleanupError)
      })
      throw error
    }
    return { id }
  }

  const killSession = async (
    id: string,
    withinContextId?: string,
    lease?: MutationLease,
  ) => {
    const found = requireSession(id)
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context kills only its own sessions",
    )
    const adapter = adapterFor(found.contextId, found.session.terminal)
    const terminalSessionId = found.session.terminalSessionId
    const expected = incarnationOf(found.session)
    let killedExternally = false
    /* §11: the user must be able to kill what a removed context left
       behind. A gone adapter means the terminal side is beyond reach —
       the record still leaves, loudly noted, like archive's stance. */
    if (adapter === undefined) {
      console.error(
        `[tend] the "${found.session.terminal}" adapter behind "${id}" is gone; removing the record — its terminal session, if any, is beyond reach.`,
      )
    } else if (terminalSessionId !== null) {
      await throughAdapter(
        found.contextId,
        () => adapter.kill(terminalSessionId),
        {
          lease,
          compensate: async () => markTerminalDead(id, terminalSessionId),
        },
      )
      killedExternally = true
    }
    try {
      await writer.write((document: StateDocument) => {
        lease?.assertLive()
        const current = requireCurrentIncarnation(
          document,
          id,
          expected,
          `The session "${id}" left the canvas mid-kill.`,
          isIncarnationOrItsDeath,
        )
        requireOwnership(
          id,
          current.contextId,
          withinContextId,
          "a context kills only its own sessions",
        )
        return {
          ...document,
          contexts: document.contexts.map((candidate) => ({
            ...candidate,
            sessions: candidate.sessions.filter(
              (session) => session.id !== id,
            ),
          })),
        }
      })
    } catch (error) {
      if (killedExternally && terminalSessionId !== null) {
        await markTerminalDead(id, terminalSessionId)
      }
      throw error
    }
    pruneAdapterRegistry()
  }

  const reviveSession = async (
    id: string,
    withinContextId?: string,
    lease?: MutationLease,
  ) => {
    const found = requireSession(id)
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context revives only its own sessions",
    )
    if (found.session.alive) return
    const expected = incarnationOf(found.session)
    const adapter = adapterFor(found.contextId, found.session.terminal)
    if (adapter === undefined) {
      speakably(
        `The "${found.session.terminal}" adapter that held "${id}" is gone; restore its context to revive the session.`,
      )
    }
    const token = mintToken()
    const terminalSessionId = await throughAdapter(
      found.contextId,
      async () => {
        /* Clear the terminal's remnant first (§5) — an attach against a corpse
           resurrects the suspended layout instead of running the launch. */
        if (found.session.terminalSessionId !== null) {
          await adapter.kill(found.session.terminalSessionId)
        }
        return adapter.spawn(withCredential(found.session.launch, token))
      },
      {
        lease,
        compensate: async (spawnedId) => {
          await adapter.kill(spawnedId)
        },
      },
    )
    try {
      await writer.write((document: StateDocument) => {
        lease?.assertLive()
        const current = requireCurrentIncarnation(
          document,
          id,
          expected,
          `The session "${id}" left the canvas mid-revive.`,
        )
        requireOwnership(
          id,
          current.contextId,
          withinContextId,
          "a context revives only its own sessions",
        )
        return {
          ...document,
          contexts: document.contexts.map((candidate) => ({
            ...candidate,
            sessions: candidate.sessions.map((session) =>
              session.id === id
                ? { ...session, alive: true, terminalSessionId, token }
                : session,
            ),
          })),
        }
      })
    } catch (error) {
      /* The revived process exists but nothing on the canvas names it —
         kill it before answering, or nothing ever could. */
      await adapter.kill(terminalSessionId).catch((cleanupError) => {
        console.error("[tend] a refused revive's terminal session could not be cleaned:", cleanupError)
      })
      throw error
    }
  }

  const moveSession = async (
    id: string,
    targetContextId: string,
    withinContextId?: string,
    lease?: MutationLease,
  ): Promise<void> => {
    const found = requireSession(id)
    const expected = incarnationOf(found.session)
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "move belongs to the current owner, and to the user",
    )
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
      lease?.assertLive()
      const current = requireCurrentIncarnation(
        document,
        id,
        expected,
        `The move of "${id}" could not commit.`,
        isSameTerminalIncarnation,
      )
      if (
        !document.contexts.some((context) => context.id === targetContextId)
      ) {
        speakably(`The move of "${id}" could not commit.`)
      }
      /* §5: move belongs to the CURRENT owner — checked again at commit,
         because another move may have won the queue since the precheck. */
      if (
        withinContextId !== undefined &&
        current.contextId !== withinContextId
      ) {
        speakably(
          `The session "${id}" changed owners mid-move; it now belongs to "${current.contextId}".`,
        )
      }
      const moving = current.session
      const currentDestination = hostingPort?.declaredFacts(targetContextId)
      if (currentDestination === undefined) {
        speakably(`The context "${targetContextId}" is not running.`)
      }
      if (
        currentDestination.machine !== moving.machine ||
        currentDestination.terminal !== moving.terminal
      ) {
        speakably(
          `The session "${id}" lives on ${moving.machine}/${moving.terminal}; ` +
            `"${targetContextId}" declares ${currentDestination.machine}/${currentDestination.terminal} — ` +
            `a move is legal only between contexts declaring the same machine and terminal.`,
        )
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
    const found = requireSession(id)
    if (!found.session.alive) {
      /* An attach against a dead session hands zellij a corpse, which
         resurrects the launch outside Tend's knowledge (the salvaged
         lesson above) — revive is the honest door. */
      speakably(`The session "${id}" is not running — revive it first.`)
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

  const archiveSession = async (
    id: string,
    withinContextId?: string,
    lease?: MutationLease,
  ) => {
    const found = requireSession(id)
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context archives only its own sessions",
    )
    /* The record survives; the terminal's session does not. A gone adapter
       still archives — the record is the point, and the terminal side is
       already beyond reach. */
    const adapter = adapterFor(found.contextId, found.session.terminal)
    const terminalSessionId = found.session.terminalSessionId
    const expected = incarnationOf(found.session)
    let killedExternally = false
    if (adapter !== undefined && terminalSessionId !== null) {
      await throughAdapter(
        found.contextId,
        () => adapter.kill(terminalSessionId),
        {
          lease,
          compensate: async () => markTerminalDead(id, terminalSessionId),
        },
      )
      killedExternally = true
    }
    try {
      await writer.write((document: StateDocument) => {
        lease?.assertLive()
        /* The world may have moved while the adapter call was in flight — a
           kill, a move, a rename. The commit archives what stands NOW, or
           refuses when nothing does; the outer capture is only the wall's
           precheck. */
        const current = requireCurrentIncarnation(
          document,
          id,
          expected,
          `The session "${id}" left the canvas mid-archive.`,
          isIncarnationOrItsDeath,
        )
        if (
          withinContextId !== undefined &&
          current.contextId !== withinContextId
        ) {
          speakably(
            `The session "${id}" changed owners mid-archive; it now belongs to "${current.contextId}".`,
          )
        }
        const fresh = current.session
        return {
          ...document,
          contexts: document.contexts.map((candidate) => ({
            ...candidate,
            sessions: candidate.sessions.filter((session) => session.id !== id),
          })),
          archived: [
            ...document.archived,
            {
              contextId: current.contextId,
              session: { ...fresh, alive: false },
            },
          ],
        }
      })
    } catch (error) {
      if (killedExternally && terminalSessionId !== null) {
        await markTerminalDead(id, terminalSessionId)
      }
      throw error
    }
  }

  const restoreSession = async (
    id: string,
    withinContextId?: string,
    lease?: MutationLease,
  ) => {
    const entry = writer
      .current()
      .archived.find((candidate) => candidate.session.id === id)
    if (entry === undefined) {
      speakably(`The session "${id}" is not in the archive.`)
    }
    const expected = incarnationOf(entry.session)
    requireOwnership(
      id,
      entry.contextId,
      withinContextId,
      "a context restores only its own sessions",
    )
    await writer.write((document: StateDocument) => {
      lease?.assertLive()
      /* Authority lives at commit: a concurrent restore already took the
         entry, or already put the id back on the canvas — both refuse
         rather than duplicate. */
      const committed = document.archived.find(
        (candidate) => candidate.session.id === id,
      )
      if (committed === undefined) {
        speakably(`The session "${id}" is not in the archive.`)
      }
      if (!isIncarnation(committed.session, expected)) {
        speakably(`The session "${id}" is not in the archive.`)
      }
      requireOwnership(
        id,
        committed.contextId,
        withinContextId,
        "a context restores only its own sessions",
      )
      if (
        document.contexts.some((candidate) =>
          candidate.sessions.some((session) => session.id === id),
        )
      ) {
        speakably(`The session "${id}" is already on the canvas.`)
      }
      if (
        !document.contexts.some(
          (candidate) => candidate.id === committed.contextId,
        )
      ) {
        speakably(
          `The context "${committed.contextId}" is not on the canvas; restore after it returns.`,
        )
      }
      return {
        ...document,
        contexts: document.contexts.map((candidate) =>
          candidate.id === committed.contextId
            ? {
                ...candidate,
                sessions: [
                  ...candidate.sessions,
                  { ...committed.session, alive: false },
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
    lease?: MutationLease,
  ) => {
    if (!isSessionDisplayName(displayName)) {
      speakably(
        "The display name must be one trimmed line, at most 80 characters.",
      )
    }
    const found = requireSession(id)
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context renames only its own sessions",
    )
    await writer.write((document: StateDocument) => {
      lease?.assertLive()
      const current = requireSessionAtCommit(
        document,
        id,
        `The session "${id}" left the canvas mid-rename.`,
      )
      requireOwnership(
        id,
        current.contextId,
        withinContextId,
        "a context renames only its own sessions",
      )
      return {
        ...document,
        contexts: document.contexts.map((candidate) => ({
          ...candidate,
          sessions: candidate.sessions.map((session) =>
            session.id === id ? { ...session, displayName } : session,
          ),
        })),
      }
    })
  }

  /** §5: update a session's card UI — the CALLER's slot on that card.
   *  Contexts and the user speak into the context slot; agents get the
   *  agent slot when they hold the SDK. */
  const drawCard = async (
    id: string,
    card: unknown,
    slot: "context" | "agent",
    withinContextId?: string,
    lease?: MutationLease,
  ): Promise<void> => {
    const found = requireSession(id)
    requireOwnership(
      id,
      found.contextId,
      withinContextId,
      "a context draws only on its own sessions' cards",
    )
    const carried =
      card === null ? null : toJsonPaint(card, "the card draw")
    await writer.write((document: StateDocument) => {
      lease?.assertLive()
      const current = requireSessionAtCommit(
        document,
        id,
        `The session "${id}" left the canvas mid-draw.`,
      )
      requireOwnership(
        id,
        current.contextId,
        withinContextId,
        "a context draws only on its own sessions' cards",
      )
      return {
        ...document,
        contexts: document.contexts.map((candidate) => ({
          ...candidate,
          sessions: candidate.sessions.map((session) =>
            session.id === id
              ? { ...session, card: { ...session.card, [slot]: carried } }
              : session,
          ),
        })),
      }
    })
  }

  const pollOnce = async (): Promise<void> => {
    const document = writer.current()
    for (const context of document.contexts) {
      const failures: string[] = []
      const deaths = new Map<string, SessionIncarnation>()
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
            deaths.set(session.id, incarnationOf(session))
          }
        } catch (error) {
          failures.push(clampDetail(messageOf(error), "The adapter call failed."))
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
                    deaths.has(session.id) &&
                    isIncarnation(session, deaths.get(session.id)!)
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
    verbsFor: (contextId, lease): SessionVerbs => ({
      spawn: (input) => spawnInto(contextId, input, lease),
      kill: (id) => killSession(id, contextId, lease),
      revive: (id) => reviveSession(id, contextId, lease),
      move: (id, targetContextId) =>
        moveSession(id, targetContextId, contextId, lease),
      archive: (id) => archiveSession(id, contextId, lease),
      restore: (id) => restoreSession(id, contextId, lease),
      rename: (id, displayName) =>
        renameSession(id, displayName, contextId, lease),
      draw: (id, card) =>
        drawCard(id, card, "context", contextId, lease),
    }),
    userVerbs: (): UserSessionVerbs => ({
      spawnInto: (contextId, input) => spawnInto(contextId, input),
      kill: (id) => killSession(id),
      revive: (id) => reviveSession(id),
      move: (id, contextId) => moveSession(id, contextId),
      archive: (id) => archiveSession(id),
      restore: (id) => restoreSession(id),
      rename: (id, displayName) => renameSession(id, displayName),
      draw: (id, card) => drawCard(id, card, "context"),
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
      pruneAdapterRegistry()
    },
    unregisterAdapter: (contextId) => {
      byContext.delete(contextId)
      pruneAdapterRegistry()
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
