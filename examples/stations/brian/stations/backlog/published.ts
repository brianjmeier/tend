
import { quietly } from "./lib/errors"
import { prsWorn } from "./lib/projects"
import type { Built, Item, Items, ItemTicket, Readiness, Resolved, Specs, SpecState } from "./lib/published-items"
import { isAwaitingReview, isRevisionDue } from "./loop"
import type { Facts, Subject } from "./memory"
import { isSpeccing } from "./rules"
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
  tickets: listed.filter((ticket) => ticket.project?.id === project.id).map(ticketOf),
})

const isListed = (ticket: Ticket): boolean => !ticket.isGone

const isBeingSpecced = (subject: Subject): boolean =>
  subject.conversation !== undefined || isSpeccing(subject) || subject.memory.draft?.kind === "spec" || isAwaitingReview(subject) || isRevisionDue(subject)

const SPEC_STATES: readonly [SpecState, (facts: Facts) => boolean][] = [["specced", (facts) => facts.isSpecced], ["speccing", isBeingSpecced]]
export const specStateOf = (subject: Facts): SpecState => SPEC_STATES.find(([, holds]) => holds(subject))?.[0] ?? "none"

const specSessionOf = (subject: Subject): string | undefined => {
  if (subject.conversation !== undefined) return subject.conversation
  const worker = subject.memory.sessions.spec
  return worker !== undefined && isBeingSpecced(subject) ? worker.id : undefined
}

const isWaitingOn = (subject: Facts, session: string | undefined, resting: ReadonlySet<string>): boolean =>
  session !== undefined && subject.conversation === session && resting.has(session) && specStateOf(subject) === "speccing"

const readinessOf = (subject: Facts, resting: ReadonlySet<string>): Readiness => {
  const session = specSessionOf(subject)
  return { spec: specStateOf(subject), ...(session === undefined ? {} : { specSessionId: session }), ...(isWaitingOn(subject, session, resting) ? { isSpecWaiting: true } : {}), blockedBy: [...subject.ticket.blockedBy] }
}

const builtOf = (subject: Subject): Built => {
  const prs = prsWorn(subject.memory.refs)
  return { ...(prs.length === 0 ? {} : { prs }), ...(subject.filedAs === undefined ? {} : { filedAs: subject.filedAs }) }
}

const publishedTicket = (repository: string, resting: ReadonlySet<string>) => (subject: Facts): Item => ({ ...ticketItem(repository)(subject.ticket), ...readinessOf(subject, resting), ...builtOf(subject) })

export const itemsOf = (subjects: readonly Facts[], projects: readonly Project[], source: string, at: number, repository: string, resting: ReadonlySet<string> = new Set()): Items => {
  const listed = subjects.filter((subject) => isListed(subject.ticket))
  const tickets = listed.map((subject) => subject.ticket)
  return { source, publishedAt: at, items: [...projects.map(projectItem(tickets, repository)), ...listed.map(publishedTicket(repository, resting))] }
}

const hasSpecText = (subject: Facts): boolean => subject.isSpecced && subject.ticket.body.trim() !== ""

export const specsOf = (subjects: readonly Facts[]): Specs => ({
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

export type Filed = Resolved & { item: Item }

export const fileTicket = async (typed: string, world: FileWorld, relatedTo: string | null): Promise<Filed> => {
  const title = typed.trim()
  if (title === "") throw new Error("A ticket's title needs some words.")
  const id = await world.create({ title, body: "", ...(relatedTo === null ? {} : { relatedTo }) })
  return { item: { kind: "ticket", id, key: id, title, isDone: false, url: NO_URL, repository: world.repository }, source: world.label }
}
