
import type { Io } from "./lanes"
import { sessionsOf } from "./lib/lanes/memory"
import { EMPTY_MEMORY, type LaneName, type Memory, type Session, type Subject, type Write } from "./memory"
import { hasChangedSinceSpec, isMuted, isSpeccedFor } from "./rules"
import { PRIORITIES, STATUSES, type Draft, type Patch, type Priority, type Status, type Ticket } from "./sources/contract"
import type { Store } from "./store"

export type Caller = { kind: "user" } | { kind: "agent"; sessionId: string }

export type World = { store: Store; io: Io; proposesOnly?: (caller: Caller) => boolean }

const laneOf = (store: Store, caller: Caller): { subject: Subject; lane: LaneName } | null => {
  if (caller.kind !== "agent") return null
  const isCaller = ([, session]: [LaneName, Session]) => session.id === caller.sessionId
  return store.read().subjects.flatMap((subject) => sessionsOf(subject.memory).filter(isCaller).map(([lane]) => ({ subject, lane })))[0] ?? null
}

export type Written<T> = { waits: false; result: T } | { waits: true; words: string }

export type Hold = string | undefined

const NO_TICKET = ""
const TICKET_OF_WRITE: { readonly [K in Write["kind"]]: (write: Extract<Write, { kind: K }>) => string } = {
  comment: (write) => write.id,
  update: (write) => write.id,
  create: (write) => write.tickets[0]?.parent ?? NO_TICKET,
}
const ticketOfWrite = (proposal: Write): string => (TICKET_OF_WRITE[proposal.kind] as (write: Write) => string)(proposal)

const PREP_HOLD = "proposed in refinement prep"
const NO_TICKET_TO_WAIT_ON = "A new ticket from refinement waits on a ticket: split the ticket it comes from with `split`, or name it to the person and let them file it."
const isProposingOnly = (world: World, caller: Caller): boolean => world.proposesOnly?.(caller) === true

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
  waiting: subject.stacked ?? [],
  landing: subject.memory.landing,
  muted: isMuted(subject),
  sessions: laneSessions(subject.memory),
})

export const read = async (world: World, id: string) => {
  const subjects = world.store.read().subjects
  const children = subjects.filter((candidate) => candidate.ticket.parent === id).map((candidate) => candidate.ticket.id)
  const standing = world.store.subjectOf(id)
  const subject: Subject = standing ?? { ticket: await world.io.tickets.read(id), memory: EMPTY_MEMORY }
  return { ticket: ticketRead(subject.ticket, children), tend: rememberedRead(subject) }
}

export const search = async (world: World, words: string) => {
  const trimmed = words.trim()
  if (trimmed === "") throw new Error("Search with some words.")
  return (await world.io.tickets.search(trimmed)).map((ticket) => ({ id: ticket.id, title: ticket.title, status: ticket.status, state: ticket.state, priority: ticket.priority, project: ticket.project, url: ticket.url, updatedAt: ticket.updatedAt }))
}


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

const written = (world: World, caller: Caller, hold: Hold, drafts: Draft[]) => write(world, caller, hold, { kind: "create", tickets: drafts }, () => createAll(world, drafts))

export const create = async (world: World, caller: Caller, input: { title: string; body?: string; parent?: string; priority?: string }, hold: Hold = undefined) =>
  written(world, caller, hold, [draftOf(input)])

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

export const update = async (world: World, caller: Caller, id: string, input: PatchInput, hold: Hold = undefined) => {
  const patch = patchOf(input)
  return write(world, caller, hold, { kind: "update", id, patch }, async () => { await world.store.actions.update(id, patch); return { updated: patch } })
}

export type WriteSpecInput = { id?: string; title?: string; body?: string; priority?: string; spec: string }

export const writeSpec = async (world: World, input: WriteSpecInput) => {
  const spec = someText(input.spec, "A spec")
  if (input.id !== undefined && input.title !== undefined) throw new Error("Give the ticket's id to spec one that is filed, or a title to file a new one — not both.")
  const id = input.id ?? (await world.store.actions.create(draftOf({ title: input.title ?? "", body: input.body, priority: input.priority })))
  await world.store.actions.specced(id, spec)
  return { id, specced: true, words: `${id} is specced on ${world.io.tickets.name}: the spec is posted on ${id} as a comment. Tell the person where to read it, and end there.` }
}
