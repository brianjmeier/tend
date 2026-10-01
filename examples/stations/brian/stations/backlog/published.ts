// published.ts — what Backlog publishes for other stations to name things by, in lib/published-items' shape: every ticket its read holds and every project the source lists, each project with the listed tickets inside it, done or not, each in the repository Backlog's builders work in, each ticket with how far its spec stands, whether its spec conversation waits on Brian, and what blocks it; beside them, the spec text of every specced ticket; how Backlog answers a `resolve-name` request with its own source — words that name exactly one project or ticket, by name, id or title in any case, are that item; anything else is none — and how it files a `file-ticket` request's words as a ticket of its source. Every mapping from the source into that shape lives here. Imports memory, rules, lib/errors, lib/published-items, sources/contract.

import { quietly } from "./lib/errors"
import type { Item, Items, ItemTicket, Readiness, Resolved, Specs, SpecState } from "./lib/published-items"
import type { Subject } from "./memory"
import { isSpeccedFor, isSpeccing } from "./rules"
import type { Draft, Facets, Ticket, TicketSource } from "./sources/contract"

type Project = Facets["projects"][number]

const NO_KEY = ""
const NO_URL = ""

const ticketOf = (ticket: Ticket): ItemTicket => ({ id: ticket.id, key: ticket.id, title: ticket.title, isDone: ticket.status === "done" })

const ticketItem = (repository: string) => (ticket: Ticket): Item => ({ kind: "ticket", ...ticketOf(ticket), url: ticket.url ?? NO_URL, repository })

const projectItem = (listed: readonly Ticket[], repository: string) => (project: Project): Item => ({
  kind: "project",
  id: project.id,
  key: NO_KEY,
  title: project.name,
  isDone: false,
  url: NO_URL,
  repository,
  tickets: listed.filter((ticket) => ticket.project === project.name).map(ticketOf),
})

const isListed = (ticket: Ticket): boolean => !ticket.isGone

/** A spec is being written while a conversation stands on the ticket, its spec worker runs, or the spec it held waits for Post. */
const isBeingSpecced = (subject: Subject): boolean =>
  subject.conversation !== undefined || isSpeccing(subject) || subject.memory.draft?.kind === "spec"

const SPEC_STATES: readonly [SpecState, (subject: Subject) => boolean][] = [["specced", isSpeccedFor], ["speccing", isBeingSpecced]]
export const specStateOf = (subject: Subject): SpecState => SPEC_STATES.find(([, holds]) => holds(subject))?.[0] ?? "none"

/** The session the spec is written in: the conversation standing on the ticket, else the spec worker while it is being specced. */
const specSessionOf = (subject: Subject): string | undefined => {
  if (subject.conversation !== undefined) return subject.conversation
  const worker = subject.memory.sessions.spec
  return worker !== undefined && isBeingSpecced(subject) ? worker.id : undefined
}

/** The needs-you rulings: a spec conversation that rests while the ticket is still being specced waits on Brian's reply. */
const isWaitingOn = (subject: Subject, session: string | undefined, resting: ReadonlySet<string>): boolean =>
  session !== undefined && subject.conversation === session && resting.has(session) && specStateOf(subject) === "speccing"

const readinessOf = (subject: Subject, resting: ReadonlySet<string>): Readiness => {
  const session = specSessionOf(subject)
  return { spec: specStateOf(subject), ...(session === undefined ? {} : { specSessionId: session }), ...(isWaitingOn(subject, session, resting) ? { isSpecWaiting: true } : {}), blockedBy: [...subject.ticket.blockedBy] }
}

const publishedTicket = (repository: string, resting: ReadonlySet<string>) => (subject: Subject): Item => ({ ...ticketItem(repository)(subject.ticket), ...readinessOf(subject, resting) })

/** `repository` is the managed repository Backlog's builders clone: every item Backlog publishes is worked there. `resting` names the spec conversations that rest, their turn over. */
export const itemsOf = (subjects: readonly Subject[], projects: readonly Project[], source: string, at: number, repository: string, resting: ReadonlySet<string> = new Set()): Items => {
  const listed = subjects.filter((subject) => isListed(subject.ticket))
  const tickets = listed.map((subject) => subject.ticket)
  return { source, publishedAt: at, items: [...projects.map(projectItem(tickets, repository)), ...listed.map(publishedTicket(repository, resting))] }
}

const hasSpecText = (subject: Subject): boolean => isSpeccedFor(subject) && subject.ticket.body.trim() !== ""

/** The spec text another station reads on demand: a specced ticket's spec is its body. */
export const specsOf = (subjects: readonly Subject[]): Specs => ({
  specs: subjects.filter((subject) => isListed(subject.ticket) && hasSpecText(subject)).map(({ ticket }) => ({ id: ticket.id, key: ticket.id, text: ticket.body, isClipped: false })),
})

export type ResolveWorld = {
  listed: readonly Ticket[]
  projects: readonly Project[]
  source: Pick<TicketSource, "read" | "search">
  label: string
  repository: string
}

const sameWords = (words: string) => (text: string): boolean => text.toLowerCase() === words.toLowerCase()

const onlyOne = <T>(found: readonly T[]): T | null => (found.length === 1 ? found[0]! : null)

const namesTicket = (words: string) => (ticket: Ticket): boolean => [ticket.id, ticket.title].some(sameWords(words))

const ticketNamed = async (words: string, world: ResolveWorld): Promise<Ticket | null> => {
  const listed = onlyOne(world.listed.filter(isListed).filter(namesTicket(words)))
  if (listed !== null) return listed
  const read = await quietly(world.source.read(words))
  if (read !== undefined && sameWords(words)(read.id)) return read
  return onlyOne(((await quietly(world.source.search(words))) ?? []).filter(namesTicket(words)))
}

export const resolveName = async (typed: string, world: ResolveWorld): Promise<Resolved> => {
  const words = typed.trim()
  const project = onlyOne(world.projects.filter((each) => sameWords(words)(each.name)))
  if (project !== null) return { item: projectItem(world.listed.filter(isListed), world.repository)(project), source: world.label }
  const ticket = await ticketNamed(words, world)
  return { item: ticket === null ? null : ticketItem(world.repository)(ticket), source: world.label }
}

export type FileWorld = { create: (draft: Draft) => Promise<string>; label: string; repository: string }

/** Words another station asked Backlog to file, on Brian's press there: a ticket of Backlog's own source, the words its title, answered by the id the source gave it. */
/** A ticket filed: always an item, never none. */
export type Filed = Resolved & { item: Item }

export const fileTicket = async (typed: string, world: FileWorld): Promise<Filed> => {
  const title = typed.trim()
  if (title === "") throw new Error("A ticket's title needs some words.")
  const id = await world.create({ title, body: "" })
  return { item: { kind: "ticket", id, key: id, title, isDone: false, url: NO_URL, repository: world.repository }, source: world.label }
}
