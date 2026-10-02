// builders.ts — how the Backlog asks Workers for a builder and reads where it stands: a `delegate` request to Workers (lib/delegate-requests over tend.requests), the session found through Workers' roster by the slot the request settled to. The builder is Workers' — never spoken to, stopped or reaped here; a refusal or a failed launch reaches the lane as a `failed` report, and a builder Workers dismissed is forgotten. Imports lanes (Builders, a type), memory, lib/delegate-requests, lib/request-pass and lib/worker-roster (types).

import { delegations, type Standing } from "./lib/delegate-requests"
import type { RequestPass } from "./lib/request-pass"
import type { RosterEntry, WorkerLaunchRef } from "./lib/worker-roster"
import type { Builders } from "./lanes"
import type { Report, Session, WornRef } from "./memory"
import { managedDefaultBranch, type ManagedRepositories, type ManagedRepository } from "./lib/managed-workspaces"

type BuilderWorld = {
  /** The pass the Backlog is in — its hand on the request verbs and its props — read at each call. */
  pass: () => RequestPass
  /** Workers' station id: where the request goes. */
  workers: string
  /** This station's id: where the ticket ref's desk is. */
  me: string
  /** Workers' roster, read for the slot the request settled to. */
  entries: () => Promise<readonly RosterEntry[]>
  repository: ManagedRepository
  catalog: ManagedRepositories
  now: () => number
}

const isGone = (entry: RosterEntry) => entry.archived === true || entry.departed === true
const isDone = (entry: RosterEntry) => entry.done !== undefined || entry.outcome !== undefined
/** A session Workers names and still lists. */
const isNamed = (entry: RosterEntry): entry is RosterEntry & { sessionId: string } => entry.sessionId !== undefined && !isGone(entry)

/** The request's id: one per ask, so a builder asked for again after `unclear` never answers to the old request. */
const requestIdOf = (ticket: string, now: number) => `start-${ticket.toLowerCase()}-${now.toString(36)}`

/** The ref wearing this station's desk as its target: the sidebar nests the session under the ticket's row, and an ask that names no `about` is about the ticket. */
export const withTarget = (ref: WornRef, station: string): WorkerLaunchRef => ({ ...ref, target: { station, desk: ref.id } })

/** One request as the store reads it: the session on it (by the request's handle until Workers names its id), a failure to file once, or nothing — the request is spent. */
type Read = { session: Session; failed: string | null } | null

const sessionOf = (id: string, handle: string, running: boolean, now: number): Session => ({ id, handle, running, checkout: "", startedAt: now, lastActiveAt: now })

const launchedRead = (standing: Extract<Standing, { state: "launched" }>, now: number): Read => {
  const { entry } = standing
  if (entry === null || isGone(entry)) return null
  if (entry.launchFailure !== undefined) return { session: sessionOf(standing.id, standing.id, false, now), failed: `The builder's launch failed: ${entry.launchFailure.message}` }
  if (entry.sessionId === undefined) return { session: sessionOf(standing.id, standing.id, true, now), failed: null }
  return { session: sessionOf(entry.sessionId, standing.id, !isDone(entry), now), failed: null }
}

const readOf = (standing: Standing, now: number): Read => {
  switch (standing.state) {
    case "pending":  return { session: sessionOf(standing.id, standing.id, true, now), failed: null }
    case "refused":  return { session: sessionOf(standing.id, standing.id, false, now), failed: `Workers refused the builder: ${standing.refusal}` }
    case "launched": return launchedRead(standing, now)
  }
}

/** The builders as the lane store's Io sees them: `delegate` opens the request, `roster` lists what stands, `take` files a refusal or a failed launch as the builder's report — once, and the request is forgotten with it. */
export const buildersOf = (world: BuilderWorld) => {
  const asked = delegations(world.workers, () => new Date(world.now()).toISOString())
  const failures = new Map<string, string>()
  const builders: Builders = {
    delegate: async ({ ticket, goal, refs }) => {
      const now = world.now()
      const id = requestIdOf(ticket, now)
      await asked.open(world.pass(), id, { role: "frontline", goal, refs: refs.map((ref) => withTarget(ref, world.me)), workspace: { mode: "isolated", repository: world.repository, branch: managedDefaultBranch(world.repository, world.catalog) } })
      return sessionOf(id, id, true, now)
    },
  }
  // A request whose builder Workers no longer lists is spent and forgotten here; a failure is listed resting until the store takes it.
  const entries = new Map<string, RosterEntry>()
  const roster = async (): Promise<Session[]> => {
    const now = world.now()
    const read = await world.entries()
    entries.clear()
    for (const entry of read.filter(isNamed)) entries.set(entry.sessionId, entry)
    const pass = world.pass()
    const spent: string[] = []
    const sessions = asked.standing(pass, read).flatMap((standing) => {
      const read = readOf(standing, now)
      if (read === null) { spent.push(standing.id); return [] }
      if (read.failed !== null) failures.set(standing.id, read.failed)
      return [read.session]
    })
    for (const id of spent) await asked.forget(pass, id)
    return sessions
  }
  /** What the builder's session wears: the ticket it was delegated with, and the pull request it said it was done with. */
  const refsOf = (sessionId: string | null): WornRef[] => {
    const entry = sessionId === null ? undefined : entries.get(sessionId)
    if (entry === undefined) return []
    const pr = entry.done?.pr ?? null
    return [...(entry.launch?.refs ?? entry.recipe?.refs ?? []).map((ref) => ({ kind: ref.kind, id: ref.id, ...(ref.url === undefined ? {} : { url: ref.url }) })), ...(pr === null ? [] : [{ kind: "pr", id: `#${pr}` }])]
  }
  const take = async (session: Session): Promise<Report | null> => {
    const handle = session.handle ?? session.id
    const failed = failures.get(handle)
    if (failed === undefined) return null
    failures.delete(handle)
    await asked.forget(world.pass(), handle)
    return { kind: "failed", reason: failed }
  }
  return { builders, roster, take, refsOf }
}
