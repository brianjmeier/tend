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
import type { LifeState } from "../kit"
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
}

const isWorker = (value: unknown): value is RosterWorker =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as RosterWorker).slot === "string" &&
  typeof (value as RosterWorker).goal === "string" &&
  typeof (value as RosterWorker).state === "string"

/** '14m' · '2h' · '3d' — the age a row prints beside its word. */
export const ageOf = (iso: string | undefined, now: number): string => {
  if (iso === undefined) return ""
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ""
  const minutes = Math.max(0, Math.round((now - then) / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}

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
}

/** The children delegated by `parentSessionId`, in the roster's order. */
export const childrenOf = (
  draw: unknown,
  parentSessionId: string,
  sessions: ReadonlyMap<string, TendBoardSession>,
  now: number,
): readonly SubagentFacts[] => {
  const workers = (draw as { readonly workers?: unknown } | null)?.workers
  if (!Array.isArray(workers)) return []
  return workers.flatMap((worker): SubagentFacts[] => {
    if (!isWorker(worker) || worker.supervisor !== parentSessionId || worker.state === "archived") return []
    const session = worker.sessionId === null ? undefined : sessions.get(worker.sessionId)
    const state = stateOf(worker, session)
    const named = session !== undefined && session.displayName.length > 0 ? goalOfName(session.displayName) : worker.goal
    const hand = session?.conversation?.statusLine
    return [
      {
        slot: worker.slot,
        sessionId: worker.sessionId,
        name: named,
        state,
        word: WORD[state],
        age: ageOf(worker.outcome?.at ?? worker.createdAt, now),
        ...(hand === undefined || hand.length === 0 ? {} : { hand }),
        ...(worker.outcome === undefined ? {} : { returned: worker.outcome.summary }),
        ...(session === undefined ? {} : { session }),
      },
    ]
  })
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

/** Children by the entry they print under — after the agent's NEXT WORDS
 *  about the delegation (a tool call splits pi's messages, so the sentence
 *  that follows the call is its own entry; page 1 Subagents: 'Delegated
 *  both.' then every row). Every call before those words is claimed by
 *  the same sentence; a turn that ends without words prints them under the
 *  last call. Whatever no entry claims prints after the last turn. */
export const placeChildren = (
  entries: readonly ChatEntry[],
  children: readonly SubagentFacts[],
): { readonly under: ReadonlyMap<string, readonly SubagentFacts[]>; readonly rest: readonly SubagentFacts[] } => {
  const unplaced = [...children]
  const under = new Map<string, SubagentFacts[]>()
  let held: SubagentFacts[] = []
  let anchor: string | null = null
  const settle = () => {
    if (anchor !== null && held.length > 0) under.set(anchor, [...(under.get(anchor) ?? []), ...held])
    held = []
    anchor = null
  }
  for (const entry of entries) {
    if (entry.kind === "user") {
      settle()
      continue
    }
    const slots = delegationsOf(entry)
    if (slots.length > 0) {
      anchor = entry.key
      for (const slot of slots) {
        const at = slot === null ? (unplaced.length > 0 ? 0 : -1) : unplaced.findIndex((child) => child.slot === slot)
        if (at !== -1) held.push(unplaced.splice(at, 1)[0]!)
      }
      continue
    }
    if (held.length > 0 && entry.kind === "assistant" && entry.textParts.some((text) => text.trim() !== "")) {
      anchor = entry.key
      settle()
    }
  }
  settle()
  return { under, rest: unplaced }
}

/** Every child session the roster names, with its parent and whether it is
 *  still at work (running or pending): the sidebar hangs LIVE children under
 *  their parent and drops the rest from its tree (page 1 lists only the live
 *  ones; a returned child keeps its transcript row and its Workers-page row). */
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
