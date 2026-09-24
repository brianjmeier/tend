// published.ts — what Backlog publishes for other stations to name things by, in lib/published-items' shape: every ticket its read holds and every project the source lists, each project with the listed tickets inside it, done or not; and how Backlog answers a `resolve-name` request with its own source — words that name exactly one project or ticket, by name, id or title in any case, are that item; anything else is none. Every mapping from the source into that shape lives here. Imports lib/errors, lib/published-items, sources/contract.

import { quietly } from "./lib/errors"
import type { Item, Items, ItemTicket, Resolved } from "./lib/published-items"
import type { Facets, Ticket, TicketSource } from "./sources/contract"

type Project = Facets["projects"][number]

const NO_KEY = ""

const ticketOf = (ticket: Ticket): ItemTicket => ({ id: ticket.id, key: ticket.id, title: ticket.title, isDone: ticket.status === "done" })

const ticketItem = (ticket: Ticket): Item => ({ kind: "ticket", ...ticketOf(ticket) })

const projectItem = (listed: readonly Ticket[]) => (project: Project): Item => ({
  kind: "project",
  id: project.id,
  key: NO_KEY,
  title: project.name,
  isDone: false,
  tickets: listed.filter((ticket) => ticket.project === project.name).map(ticketOf),
})

const isListed = (ticket: Ticket): boolean => !ticket.isGone

export const itemsOf = (tickets: readonly Ticket[], projects: readonly Project[], source: string, at: number): Items => {
  const listed = tickets.filter(isListed)
  return { source, publishedAt: at, items: [...projects.map(projectItem(listed)), ...listed.map(ticketItem)] }
}

export type ResolveWorld = {
  listed: readonly Ticket[]
  projects: readonly Project[]
  source: Pick<TicketSource, "read" | "search">
  label: string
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
  if (project !== null) return { item: projectItem(world.listed.filter(isListed))(project), source: world.label }
  const ticket = await ticketNamed(words, world)
  return { item: ticket === null ? null : ticketItem(ticket), source: world.label }
}
