// actions.ts — the agents' verbs over the ticket source, as pure functions over the store, the Io and the caller: read · search · comment · create · split · update · writeSpec. A write lands on the source at once; a session of one of the Backlog's own lanes may hold one for Brian's eyes (`hold`: its one-sentence why), and it waits on the caller's ticket as its one proposal until he posts or discards it. Any other caller — Brian, PRs' babysitter, a Workers session on the ticket — has no ticket to hold on and writes straight through. Imports store, lanes, memory, rules, sources/contract. No Tend import.

import type { Io } from "./lanes"
import { sessionsOf } from "./lib/lanes/memory"
import { EMPTY_MEMORY, type LaneName, type Memory, type Session, type Subject, type Write } from "./memory"
import { hasChangedSinceSpec, isMuted, isSpeccedFor } from "./rules"
import { PRIORITIES, STATUSES, type Draft, type Patch, type Priority, type Status, type Ticket } from "./sources/contract"
import type { Store } from "./store"

/** Who calls, as the wire says it: Brian, or an agent's session. The same two arms as lib/caller's, spelled here so nothing Tend is imported. */
export type Caller = { kind: "user" } | { kind: "agent"; sessionId: string }

/** `proposesOnly`: the callers whose every write waits for Brian — the refinement agents (DAY-03); none where it is absent. */
export type World = { store: Store; io: Io; proposesOnly?: (caller: Caller) => boolean }

/** The lane whose session the caller is, and its ticket — null for Brian and for a session of no lane of ours. */
const laneOf = (store: Store, caller: Caller): { subject: Subject; lane: LaneName } | null => {
  if (caller.kind !== "agent") return null
  const isCaller = ([, session]: [LaneName, Session]) => session.id === caller.sessionId
  return store.read().subjects.flatMap((subject) => sessionsOf(subject.memory).filter(isCaller).map(([lane]) => ({ subject, lane })))[0] ?? null
}

export type Written<T> = { waits: false; result: T } | { waits: true; words: string }

/** The caller's word on holding a write: the one-sentence why, or nothing — it lands. */
export type Hold = string | undefined

/** A write to the source: applied at once, unless a session of ours holds it — then it waits on the caller's ticket as its one proposal, with the reason. */
const NO_TICKET = ""
/** The ticket a write is on: a comment's or an update's, a split's parent; a new ticket of its own is on none. */
const TICKET_OF_WRITE: { readonly [K in Write["kind"]]: (write: Extract<Write, { kind: K }>) => string } = {
  comment: (write) => write.id,
  update: (write) => write.id,
  create: (write) => write.tickets[0]?.parent ?? NO_TICKET,
}
const ticketOfWrite = (proposal: Write): string => (TICKET_OF_WRITE[proposal.kind] as (write: Write) => string)(proposal)

const PREP_HOLD = "proposed in refinement prep"
const NO_TICKET_TO_WAIT_ON = "A new ticket from refinement waits on a ticket: split the ticket it comes from with `split`, or name it to the person and let them file it."
const isProposingOnly = (world: World, caller: Caller): boolean => world.proposesOnly?.(caller) === true

/** A refinement agent's write waits on its ticket as the one proposal there, with its why or the prep's. */
const proposed = async (world: World, hold: Hold, proposal: Write): Promise<Written<never>> => {
  const id = ticketOfWrite(proposal)
  if (id === NO_TICKET) throw new Error(NO_TICKET_TO_WAIT_ON)
  await world.store.actions.propose(id, { ...proposal, why: hold ?? PREP_HOLD })
  return { waits: true, words: `Proposed on ${id}: it waits for the person on Backlog's desk, who posts or discards it.` }
}

const write = async <T>(world: World, caller: Caller, hold: Hold, proposal: Write, apply: () => Promise<T>): Promise<Written<T>> => {
  if (isProposingOnly(world, caller)) return proposed(world, hold, proposal)
  const at = laneOf(world.store, caller)
  if (hold === undefined || at === null) return { waits: false, result: await apply() }
  await world.store.actions.propose(at.subject.ticket.id, { ...proposal, why: hold, by: at.lane })
  return { waits: true, words: `Proposed on ${at.subject.ticket.id}: it waits for a person on the desk, who posts or discards it. End your turn.` }
}

/* ——— read ——— */

const laneSessions = (memory: Memory) => Object.fromEntries(sessionsOf(memory).map(([lane, session]) => [lane, { id: session.id, running: session.running }]))

const ticketRead = (ticket: Ticket, children: readonly string[]) => ({
  id: ticket.id, title: ticket.title, body: ticket.body, url: ticket.url, project: ticket.project, parent: ticket.parent, children,
  priority: ticket.priority, status: ticket.status, state: ticket.state, assignee: ticket.assignee, blockedBy: ticket.blockedBy, updatedAt: ticket.updatedAt,
  comments: ticket.comments ?? [],
})

const rememberedRead = (subject: Subject) => ({
  specced: isSpeccedFor(subject),
  changedSinceSpec: hasChangedSinceSpec(subject),
  proposal: subject.memory.draft,
  landing: subject.memory.landing,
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

export const comment = async (world: World, caller: Caller, id: string, text: string, hold: Hold = undefined) => {
  const words = someText(text, "A comment")
  return write(world, caller, hold, { kind: "comment", id, text: words }, async () => ({ commentId: (await world.io.tickets.comment(id, words)) ?? null }))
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

/** The tickets written, one by one, or held together as one proposal. */
const written = (world: World, caller: Caller, hold: Hold, drafts: Draft[]) => write(world, caller, hold, { kind: "create", tickets: drafts }, () => createAll(world, drafts))

/** A ticket Tend creates is Brian's; a status is a follow-up `update`. */
export const create = async (world: World, caller: Caller, input: { title: string; body?: string; parent?: string; priority?: string }, hold: Hold = undefined) =>
  written(world, caller, hold, [draftOf(input)])

/** One sub-issue per pull request, each under the ticket. */
export const split = async (world: World, caller: Caller, id: string, children: { title: string; body?: string }[], hold: Hold = undefined) => {
  if (children.length === 0) throw new Error("Split into at least one sub-issue.")
  return written(world, caller, hold, children.map((child) => draftOf({ ...child, parent: id })))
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

export type PatchInput = { status?: string; priority?: string; assignee?: string; parent?: string; title?: string; body?: string; project?: string; cycle?: number; estimate?: number }

const estimateOf = (value: number): number => {
  if (!Number.isInteger(value) || value < 0) throw new Error("An estimate is a whole number of points, 0 or more.")
  return value
}
const cycleOf = (value: number): number => {
  if (!Number.isInteger(value) || value <= 0) throw new Error("A cycle is its number, as the source names it.")
  return value
}

/** The patch as the page and the agents send it, every field checked by name; an empty patch is refused. */
const patchOf = (input: PatchInput): Patch => {
  const patch: Patch = {
    ...(input.status === undefined ? {} : { status: statusOf(input.status) }),
    ...(input.priority === undefined ? {} : { priority: priorityOf(input.priority) }),
    ...(input.assignee === undefined ? {} : { assignee: orNull(input.assignee) }),
    ...(input.parent === undefined ? {} : { parent: orNull(input.parent) }),
    ...(input.title === undefined ? {} : { title: someText(input.title, "The title") }),
    ...(input.body === undefined ? {} : { body: input.body }),
    ...(input.project === undefined ? {} : { project: orNull(input.project) }),
    ...(input.cycle === undefined ? {} : { cycle: cycleOf(input.cycle) }),
    ...(input.estimate === undefined ? {} : { estimate: estimateOf(input.estimate) }),
  }
  if (Object.keys(patch).length === 0) throw new Error("An update changes at least one of status, priority, assignee, parent, title, body, project, cycle, estimate.")
  return patch
}

/** One write for status, priority, assignee, parent, title and body: a drag between plates, the priority menu, PRs' `done` on merge, a spec that settles a field. */
export const update = async (world: World, caller: Caller, id: string, input: PatchInput, hold: Hold = undefined) => {
  const patch = patchOf(input)
  return write(world, caller, hold, { kind: "update", id, patch }, async () => { await world.store.actions.update(id, patch); return { updated: patch } })
}

export type WriteSpecInput = { id?: string; title?: string; body?: string; priority?: string; spec: string }

/** A spec conversation's one write, once Brian agreed: the ticket filed when there is none yet, then the spec posted on it and the ticket specced — never held, he is the one who said yes. */
export const writeSpec = async (world: World, input: WriteSpecInput) => {
  const spec = someText(input.spec, "A spec")
  if (input.id !== undefined && input.title !== undefined) throw new Error("Give the ticket's id to spec one that is filed, or a title to file a new one — not both.")
  const id = input.id ?? (await world.store.actions.create(draftOf({ title: input.title ?? "", body: input.body, priority: input.priority })))
  await world.store.actions.specced(id, spec)
  return { id, specced: true, words: `${id} is specced on ${world.io.tickets.name}: the spec is posted on ${id} as a comment. Tell the person where to read it, and end there.` }
}

/** A refinement agent's spec (DAY-03): it waits on the ticket as a drafted spec, and Post puts it on the ticket as a comment, specced. */
export const proposeSpec = async (world: World, id: string, text: string): Promise<Written<never>> => {
  const body = someText(text, "A spec")
  await world.store.actions.propose(id, { kind: "spec", body, land: false, why: PREP_HOLD })
  return { waits: true, words: `The spec waits on ${id} for the person to post from Backlog's desk; it lands on the ticket as a comment when they do.` }
}
