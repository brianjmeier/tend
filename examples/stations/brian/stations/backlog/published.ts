// published.ts — what Backlog publishes for other stations to name things by, in lib/published-items' shape: every ticket its read holds and every project the source lists, each project with the listed tickets inside it, done or not, each in the repository Backlog's builders work in; how Backlog answers a `resolve-name` request with its own source — words that name exactly one project or ticket, by name, id or title in any case, are that item; anything else is none — and how it files a `file-ticket` request's words as a ticket of its source. Every mapping from the source into that shape lives here. Imports lib/errors, lib/published-items, sources/contract.

import { quietly } from "./lib/errors"
import type { Item, Items, ItemTicket, Resolved } from "./lib/published-items"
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

/** `repository` is the managed repository Backlog's builders clone: every item Backlog publishes is worked there. */
export const itemsOf = (tickets: readonly Ticket[], projects: readonly Project[], source: string, at: number, repository: string): Items => {
  const listed = tickets.filter(isListed)
  return { source, publishedAt: at, items: [...projects.map(projectItem(listed, repository)), ...listed.map(ticketItem(repository))] }
}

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
