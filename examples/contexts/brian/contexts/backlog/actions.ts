// actions.ts — the agents' verbs over the ticket source, as pure functions over the store, the Io and the caller: read · search · comment · create · split · update. The one ask-mode rule lives here: a write by a session of one of the Backlog's own lanes, while that lane is not in auto, waits on the caller's ticket as its one proposal; any other caller — Brian, PRs' babysitter, a Workers session on the ticket — writes straight through. Imports store, lanes, memory, rules, sources/contract. No Tend import.

import { specModeOf, type Io } from "./lanes"
import { EMPTY_MEMORY, type LaneName, type Memory, type Mode, type Proposal, type Subject, type Switches } from "./memory"
import { hasChangedSinceSpec, isMuted, isSpeccedFor } from "./rules"
import { PRIORITIES, STATUSES, type Draft, type Patch, type Priority, type Status, type Ticket } from "./sources/contract"
import type { Store } from "./store"

/** Who calls, as the wire says it: Brian, or an agent's session. The same two arms as lib/caller's, spelled here so nothing Tend is imported. */
export type Caller = { kind: "user" } | { kind: "agent"; sessionId: string }

export type World = { store: Store; io: Io }

/** The lane whose session the caller is, and its ticket — null for Brian and for a session of no lane of ours. */
export const laneOf = (store: Store, caller: Caller): { subject: Subject; lane: LaneName } | null => {
  if (caller.kind !== "agent") return null
  const isCaller = ([, session]: [LaneName, { id: string }]) => session.id === caller.sessionId
  return store.read().subjects.flatMap((subject) => {
    const held = (Object.entries(subject.memory.sessions) as [LaneName, { id: string }][]).find(isCaller)
    return held === undefined ? [] : [{ subject, lane: held[0] }]
  })[0] ?? null
}

const MODE_OF_LANE: Readonly<Record<LaneName, (switches: Switches, subject: Subject) => Mode>> = {
  spec: specModeOf,
  start: (switches) => switches.starting,
  cleanup: () => "off",
}

/** Whether the caller's writes wait for Brian: its lane is one of ours and not in auto (off is a pressed lane; it waits like ask). */
export const isLeashed = (store: Store, caller: Caller): boolean => {
  const at = laneOf(store, caller)
  return at !== null && MODE_OF_LANE[at.lane](store.read().switches, at.subject) !== "auto"
}

export type Written<T> = { waits: false; result: T } | { waits: true; words: string }

/** A write to the source: proposed on the caller's ticket while its lane is leashed, applied at once otherwise. */
const write = async <T>(world: World, caller: Caller, proposal: Proposal, apply: () => Promise<T>): Promise<Written<T>> => {
  if (!isLeashed(world.store, caller)) return { waits: false, result: await apply() }
  const at = laneOf(world.store, caller)!
  await world.store.actions.propose(at.subject.ticket.id, { ...proposal, by: at.lane })
  return { waits: true, words: `Proposed on ${at.subject.ticket.id}: it waits for Brian on the desk, who posts or discards it. End your turn.` }
}

/* ——— read ——— */

const laneSessions = (memory: Memory) => Object.fromEntries((Object.entries(memory.sessions) as [LaneName, { id: string; running: boolean }][]).map(([lane, session]) => [lane, { id: session.id, running: session.running }]))

const ticketRead = (ticket: Ticket, children: readonly string[]) => ({
  id: ticket.id, title: ticket.title, body: ticket.body, url: ticket.url, project: ticket.project, parent: ticket.parent, children,
  priority: ticket.priority, status: ticket.status, state: ticket.state, assignee: ticket.assignee, blockedBy: ticket.blockedBy, updatedAt: ticket.updatedAt,
  comments: ticket.comments ?? [],
})

const rememberedRead = (subject: Subject) => ({
  specced: isSpeccedFor(subject),
  changedSinceSpec: hasChangedSinceSpec(subject),
  proposal: subject.memory.draft,
  wants: subject.memory.wants,
  muted: isMuted(subject),
  sessions: laneSessions(subject.memory),
})

/** The ticket with its comments, status, priority, project, parent, children and blockers, and what Tend remembers of it. A ticket the page does not list is read from the source alone. */
export const read = async (world: World, id: string) => {
  const subjects = world.store.read().subjects
  const children = subjects.filter((candidate) => candidate.ticket.parent === id).map((candidate) => candidate.ticket.id)
  const standing = world.store.subjectOf(id)
  const subject: Subject = standing ?? { ticket: await world.io.tickets.read(id), memory: EMPTY_MEMORY }
  return { ticket: ticketRead(subject.ticket, children), tend: rememberedRead(subject) }
}

/** The source's own search over every state, compact: a duplicate is usually Done. */
export const search = async (world: World, words: string) => {
  const trimmed = words.trim()
  if (trimmed === "") throw new Error("Search with some words.")
  return (await world.io.tickets.search(trimmed)).map((ticket) => ({ id: ticket.id, title: ticket.title, status: ticket.status, state: ticket.state, priority: ticket.priority, project: ticket.project, url: ticket.url, updatedAt: ticket.updatedAt }))
}

/* ——— write ——— */

const someText = (value: string, what: string): string => {
  const trimmed = value.trim()
  if (trimmed === "") throw new Error(`${what} needs some words.`)
  return trimmed
}

export const comment = async (world: World, caller: Caller, id: string, text: string) => {
  const words = someText(text, "A comment")
  return write(world, caller, { kind: "comment", id, text: words }, async () => ({ commentId: (await world.io.tickets.comment(id, words)) ?? null }))
}

const draftOf = (input: { title: string; body?: string; parent?: string; priority?: string }): Draft => ({
  title: someText(input.title, "A ticket's title"),
  body: input.body ?? "",
  ...(input.parent === undefined ? {} : { parent: input.parent }),
  ...(input.priority === undefined ? {} : { priority: priorityOf(input.priority) }),
})

const createAll = async (world: World, drafts: Draft[]) => {
  const ids: string[] = []
  for (const draft of drafts) ids.push(await world.store.actions.create(draft))
  return { ids }
}

/** A ticket Tend creates is Brian's; a status is a follow-up `update`. */
export const create = async (world: World, caller: Caller, input: { title: string; body?: string; parent?: string; priority?: string }) => {
  const draft = draftOf(input)
  return write(world, caller, { kind: "create", tickets: [draft] }, () => createAll(world, [draft]))
}

/** One sub-issue per pull request, each under the ticket. */
export const split = async (world: World, caller: Caller, id: string, children: { title: string; body?: string }[]) => {
  if (children.length === 0) throw new Error("Split into at least one sub-issue.")
  const drafts = children.map((child) => draftOf({ ...child, parent: id }))
  return write(world, caller, { kind: "create", tickets: drafts }, () => createAll(world, drafts))
}

const isStatus = (value: string): value is Status => (STATUSES as readonly string[]).includes(value)
const isPriority = (value: string): value is Priority => (PRIORITIES as readonly string[]).includes(value)
const priorityOf = (value: string): Priority => {
  if (!isPriority(value)) throw new Error(`The priority is one of ${PRIORITIES.join(", ")}, not "${value}".`)
  return value
}
const statusOf = (value: string): Status => {
  if (!isStatus(value)) throw new Error(`The status is one of ${STATUSES.join(", ")}, not "${value}".`)
  return value
}
/** An empty string clears the field: nobody, no parent. */
const orNull = (value: string): string | null => (value === "" ? null : value)

export type PatchInput = { status?: string; priority?: string; assignee?: string; parent?: string; title?: string; body?: string }

/** The patch as the page and the agents send it, every field checked by name; an empty patch is refused. */
export const patchOf = (input: PatchInput): Patch => {
  const patch: Patch = {
    ...(input.status === undefined ? {} : { status: statusOf(input.status) }),
    ...(input.priority === undefined ? {} : { priority: priorityOf(input.priority) }),
    ...(input.assignee === undefined ? {} : { assignee: orNull(input.assignee) }),
    ...(input.parent === undefined ? {} : { parent: orNull(input.parent) }),
    ...(input.title === undefined ? {} : { title: someText(input.title, "The title") }),
    ...(input.body === undefined ? {} : { body: input.body }),
  }
  if (Object.keys(patch).length === 0) throw new Error("An update changes at least one of status, priority, assignee, parent, title, body.")
  return patch
}

/** One write for status, priority, assignee, parent, title and body: a drag between plates, the priority menu, PRs' `done` on merge, a spec that settles a field. */
export const update = async (world: World, caller: Caller, id: string, input: PatchInput) => {
  const patch = patchOf(input)
  return write(world, caller, { kind: "update", id, patch }, async () => { await world.store.actions.update(id, patch); return { updated: patch } })
}
