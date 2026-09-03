/**
 * A session's background workers (h3 SUBAGENTS), read off the wire as it
 * stands: the Workers context publishes its roster as the context draw
 * (`WorkersProjection.workers`, each with its `supervisor` session id), and
 * a delegation prints in the transcript as a `tend` tool call whose command
 * is `actions.<context>.delegate`. Children ride under the assistant entry
 * that delegated them, in order; whatever the transcript cannot place
 * prints after the last turn. Pure.
 */

import type { ChatEntry } from "../chat/chat-session"
import type { TendBoardSession } from "../client"
import { ageOf, type LifeState } from "../kit"
import { sessionState } from "../shell/sidebar-model"
import { goalOfName } from "./names"

/** The roster's shape as far as this reads it — every other field is the
 *  context's own. */
type RosterWorker = {
  readonly slot: string
  readonly sessionId: string | null
  readonly supervisor: string | null
  readonly goal: string
  readonly state: string
  readonly createdAt?: string
  readonly outcome?: { readonly at: string; readonly summary: string }
  readonly launch?: { readonly model?: string }
}

export type SubagentFacts = {
  readonly slot: string
  readonly sessionId: string | null
  readonly name: string
  readonly state: LifeState
  readonly word: string
  readonly age: string
  readonly hand?: string
  /** The report's summary once the child returned. */
  readonly returned?: string
  /** The child's own session, when it is on the snapshot. */
  readonly session?: TendBoardSession
  /** The model on the child's conversation (what the crumb prints, ledger
   *  248); the roster's launch model until the wire carries it. */
  readonly model?: string
}

const isWorker = (value: unknown): value is RosterWorker =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as RosterWorker).slot === "string" &&
  typeof (value as RosterWorker).goal === "string" &&
  typeof (value as RosterWorker).state === "string"

export { ageOf }

const stateOf = (worker: RosterWorker, session: TendBoardSession | undefined): LifeState => {
  switch (worker.state) {
    case "running":
      return session === undefined ? "working" : sessionState(session)
    case "returned":
      return "returned"
    case "pending":
      return "queued"
    case "failed":
      return "broken"
    case "departed":
      return "gone"
    default:
      return "resting"
  }
}

const WORD: Readonly<Record<LifeState, string>> = {
  working: "working",
  settled: "settled",
  queued: "queued",
  needs: "needs you",
  returned: "returned",
  resting: "resting",
  gone: "gone",
  broken: "failed",
  lost: "lost",
}

/** The children delegated by `parentSessionId`: the roster's rows (they
 *  carry the goal, the outcome and the report) and, after them, every
 *  session the WIRE tethers to the parent (`parentId`, ledger 18 a / 57)
 *  the roster does not name — a child of any context, not only Workers. */
export const childrenOf = (
  draw: unknown,
  parentSessionId: string,
  sessions: ReadonlyMap<string, TendBoardSession>,
  now: number,
): readonly SubagentFacts[] => {
  const workers = (draw as { readonly workers?: unknown } | null)?.workers
  const placed = new Set<string>()
  const fromRoster = !Array.isArray(workers)
    ? []
    : workers.flatMap((worker): SubagentFacts[] => {
        if (!isWorker(worker) || worker.supervisor !== parentSessionId || worker.state === "archived") return []
        const session = worker.sessionId === null ? undefined : sessions.get(worker.sessionId)
        if (worker.sessionId !== null) placed.add(worker.sessionId)
        const state = stateOf(worker, session)
        const named = session !== undefined && session.displayName.length > 0 ? goalOfName(session.displayName) : worker.goal
        const hand = session?.conversation?.statusLine
        const model = session?.conversation?.model ?? worker.launch?.model
        return [
          {
            slot: worker.slot,
            sessionId: worker.sessionId,
            name: named,
            state,
            word: WORD[state],
            age: ageOf(worker.outcome?.at ?? worker.createdAt ?? session?.createdAt, now),
            ...(hand === undefined || hand.length === 0 ? {} : { hand }),
            ...(worker.outcome === undefined ? {} : { returned: worker.outcome.summary }),
            ...(session === undefined ? {} : { session }),
            ...(model === undefined ? {} : { model }),
          },
        ]
      })
  const fromWire = [...sessions.values()].flatMap((session): SubagentFacts[] => {
    if (session.parentId !== parentSessionId || placed.has(session.id)) return []
    const state = session.alive ? sessionState(session) : "returned"
    const hand = session.conversation?.statusLine
    return [
      {
        slot: `session:${session.id}`,
        sessionId: session.id,
        name: session.displayName.length > 0 ? goalOfName(session.displayName) : session.id,
        state,
        word: WORD[state],
        age: ageOf(session.createdAt, now),
        ...(hand === undefined || hand.length === 0 ? {} : { hand }),
        session,
        ...(session.conversation?.model === undefined ? {} : { model: session.conversation.model }),
      },
    ]
  })
  return [...fromRoster, ...fromWire]
}

/* ——— where a delegation happened ——— */

const DELEGATE = /^actions\.[^.]+\.delegate$/

/** The slots a `tend … delegate` call answered with, in call order; a call
 *  whose answer names no slot counts as one unnamed delegation (null). */
export const delegationsOf = (entry: ChatEntry): readonly (string | null)[] => {
  if (entry.kind !== "assistant") return []
  return entry.tools.flatMap((tool) => {
    if (tool.toolName !== "tend") return []
    const command = tool.args.command
    if (typeof command !== "string" || !DELEGATE.test(command)) return []
    const slot = (tool.details as { readonly slot?: unknown } | null)?.slot
    if (typeof slot === "string") return [slot]
    try {
      const parsed = JSON.parse(tool.resultText ?? "") as { readonly slot?: unknown }
      return [typeof parsed.slot === "string" ? parsed.slot : null]
    } catch {
      return [null]
    }
  })
}

/** Where child rows print: ALWAYS at the transcript's end, in roster order
 *  (Brian's ruling on ledger 56 — (c); page 1 Subagents draws them after
 *  'Delegated both.'). Nothing hangs under an entry any more; the shape
 *  stays so the surface's rendering needs no change. */
export const placeChildren = (
  _entries: readonly ChatEntry[],
  children: readonly SubagentFacts[],
): { readonly under: ReadonlyMap<string, readonly SubagentFacts[]>; readonly rest: readonly SubagentFacts[] } => ({
  under: new Map(),
  rest: [...children],
})

/** Every child session the roster names, with its parent and whether it is
 *  still at work (running or pending). The wire's `parentId` (ledger 18 a)
 *  is the tether now; the roster stands in for sessions spawned before it
 *  and says 'live' when it knows a state the wire does not. */
export const rosterChildrenOf = (draw: unknown): ReadonlyMap<string, { readonly parent: string; readonly live: boolean }> => {
  const workers = (draw as { readonly workers?: unknown } | null)?.workers
  if (!Array.isArray(workers)) return new Map()
  return new Map(
    workers.flatMap((worker) =>
      isWorker(worker) && worker.sessionId !== null && worker.supervisor !== null && worker.state !== "archived"
        ? [[worker.sessionId, { parent: worker.supervisor, live: worker.state === "running" || worker.state === "pending" }] as const]
        : [],
    ),
  )
}

/** The tree the sidebar and the header count: the wire's `parentId` first,
 *  the roster for sessions from before the wire carried it. A child is
 *  live while it is alive (wire) — the roster's word when it has one. */
export const childrenIndexOf = (
  draw: unknown,
  sessions: readonly TendBoardSession[],
): ReadonlyMap<string, { readonly parent: string; readonly live: boolean }> => {
  const roster = rosterChildrenOf(draw)
  const index = new Map<string, { readonly parent: string; readonly live: boolean }>()
  for (const session of sessions) {
    const fromRoster = roster.get(session.id)
    if (session.parentId !== undefined) {
      index.set(session.id, { parent: session.parentId, live: fromRoster?.live ?? session.alive })
    } else if (fromRoster !== undefined) {
      index.set(session.id, fromRoster)
    }
  }
  return index
}
