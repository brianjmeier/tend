
import { delegations, type Standing } from "./lib/delegate-requests"
import { PR_REF_KIND } from "./lib/projects"
import type { RequestPass } from "./lib/request-pass"
import type { RosterEntry } from "./lib/worker-roster"
import type { Builders } from "./lanes"
import type { Report, Session, WornRef } from "./memory"
import { managedDefaultBranch, type ManagedRepositories, type ManagedRepository } from "./lib/managed-workspaces"

type BuilderWorld = {
  pass: () => RequestPass
  workers: string
  entries: () => Promise<readonly RosterEntry[]>
  repository: ManagedRepository
  catalog: ManagedRepositories
  now: () => number
}

const isGone = (entry: RosterEntry) => entry.archived === true || entry.departed === true
const isDone = (entry: RosterEntry) => entry.done !== undefined || entry.outcome !== undefined
const isNamed = (entry: RosterEntry): entry is RosterEntry & { sessionId: string } => entry.sessionId !== undefined && !isGone(entry)

const requestIdOf = (ticket: string, now: number, assignmentId: string) => `start-${ticket.toLowerCase()}-${now.toString(36)}-a${assignmentId}`

type Read = { session: Session; failed: string | null } | null

const sessionOf = (id: string, handle: string, running: boolean, now: number): Session => ({ id, handle, running, heldBy: null, checkout: "", startedAt: now, lastActiveAt: now })

const launchedRead = (standing: Extract<Standing, { state: "launched" }>, now: number): Read => {
  const { entry } = standing
  if (entry === null || isGone(entry)) return null
  if (entry.launchFailure !== undefined) return { session: sessionOf(standing.id, standing.id, false, now), failed: `The builder's launch failed: ${entry.launchFailure.message}` }
  if (entry.sessionId === undefined || entry.batch !== undefined) return { session: sessionOf(standing.id, standing.id, !isDone(entry), now), failed: null }
  return { session: sessionOf(entry.sessionId, standing.id, !isDone(entry), now), failed: null }
}

const readOf = (standing: Standing, now: number): Read => {
  switch (standing.state) {
    case "pending":  return { session: sessionOf(standing.id, standing.id, true, now), failed: null }
    case "refused":  return { session: sessionOf(standing.id, standing.id, false, now), failed: `Workers refused the builder: ${standing.refusal}` }
    case "launched": return launchedRead(standing, now)
  }
}

export const buildersOf = (world: BuilderWorld) => {
  const asked = delegations(world.workers, () => new Date(world.now()).toISOString())
  const failures = new Map<string, string>()
  const entries = new Map<string, RosterEntry>()
  const builders: Builders = {
    workerOf: (handle) => [...entries.values()].find((entry) => entry.batch?.queue.some((queued) => queued.requestId === handle) === true)?.sessionId ?? handle,
    delegate: async ({ ticket, goal, instruction, refs, assignmentId, batch }) => {
      const now = world.now()
      const id = requestIdOf(ticket, now, assignmentId)
      await asked.open(world.pass(), id, { role: "frontline", goal, ...(instruction === null ? {} : { instruction }), refs, workspace: { mode: "isolated", repository: world.repository, branch: managedDefaultBranch(world.repository, world.catalog) }, ...(batch === null ? {} : { batch }) })
      return sessionOf(id, id, true, now)
    },
  }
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
  const refsOf = (sessionId: string | null): WornRef[] => {
    const entry = sessionId === null ? undefined : entries.get(sessionId)
    if (entry === undefined) return []
    const pr = entry.done?.pr ?? null
    return [...(entry.launch?.refs ?? entry.recipe?.refs ?? []).map((ref) => ({ kind: ref.kind, id: ref.id, ...(ref.url === undefined ? {} : { url: ref.url }) })), ...(pr === null ? [] : [{ kind: PR_REF_KIND, id: `#${pr}` }])]
  }
  /** The handle a report on any of `tickets` is filed under: the first a batch Worker has queued, else the Worker's own session. */
  const reportingAs = (sessionId: string, tickets: readonly string[]): string => {
    const named = tickets.map((ticket) => ticket.toUpperCase())
    const queued = entries.get(sessionId)?.batch?.queue.find((each) => named.includes(each.ticket))
    if (queued !== undefined) return queued.requestId
    if (entries.get(sessionId)?.batch !== undefined) throw new Error("You work a batch of tickets: name the ticket this report is on, as `ticket`.")
    return sessionId
  }
  const peek = async (session: Session): Promise<{ id: string; report: Report } | null> => {
    const handle = session.handle ?? session.id
    const failed = failures.get(handle)
    if (failed === undefined) return null
    const assignmentId = /-a([1-9]\d*)$/.exec(handle)?.[1]
    return { id: `builder:${handle}`, report: { kind: "failed", reason: failed, ...(assignmentId === undefined ? {} : { assignmentId }) } }
  }
  const ack = async (id: string): Promise<void> => {
    const handle = id.slice("builder:".length)
    if (!id.startsWith("builder:") || !failures.has(handle)) throw new Error(`No failed builder ${id} stands.`)
    failures.delete(handle)
    await asked.forget(world.pass(), handle)
  }
  const take = async (session: Session): Promise<Report | null> => {
    const pending = await peek(session)
    if (pending === null) return null
    await ack(pending.id)
    return pending.report
  }
  return { builders, roster, peek, ack, take, refsOf, reportingAs }
}
