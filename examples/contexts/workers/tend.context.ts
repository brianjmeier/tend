import {
  defineContext,
  local,
  type ContextProps,
  type ConversationSpawnDetails,
  type Tend,
} from "tend"
import { pi } from "tend/agents"
import { zellij } from "tend/terminals"

import {
  assignedLinearTickets,
  linearTicketDisposition,
  type TicketDisposition,
} from "./linear"
import type { LinearTicket, WorkerCard } from "./types"
import { boundedDisplayName, identityFromDisplayName } from "./display-name"
import { createCommandRunner } from "./command"
import { isLinearIdentifier } from "./linear-data"

/* Workers are conversations now (chat-surface S6): the ticket's goal is
   the first prompt, and the daemon holds the pi child — the chat surface
   replaces the terminal for agents; terminals stay for shells. */
const conversationFor = (ticket: LinearTicket): ConversationSpawnDetails => ({
  prompt: `Work on Linear ticket ${ticket.identifier}: ${ticket.title}. Drive it to done.`,
})

const displayNameFor = (ticket: LinearTicket): string =>
  boundedDisplayName(ticket.identifier, ticket.title)

const identifierFrom = (displayName: string): string | undefined => {
  const identity = identityFromDisplayName(displayName)
  return isLinearIdentifier(identity) ? identity : undefined
}

/* The project is a place, not a fact: it files the worker under its
   section in the view instead of riding the card as a chip. */
const cardFor = (ticket: LinearTicket): WorkerCard => ({
  title: "working",
  chips: [ticket.identifier],
  tone: "active",
  ...(ticket.project === null ? {} : { project: ticket.project }),
})

export const synchronizeWorkers = async (
  tend: Tend<unknown, WorkerCard>,
  ctx: ContextProps,
  readTickets: () => Promise<LinearTicket[]> = () =>
    assignedLinearTickets(createCommandRunner(tend)),
  readDisposition: (identifier: string) => Promise<TicketDisposition> =
    (identifier) =>
      linearTicketDisposition(identifier, createCommandRunner(tend)),
): Promise<void> => {
  const tickets = await readTickets()
  const activeIdentifiers = new Set(tickets.map(({ identifier }) => identifier))
  const sessionByIdentifier = new Map<string, Pick<ContextProps["sessions"][number], "id" | "displayName" | "alive">>(
    ctx.sessions.flatMap((session) => {
      const identifier = identifierFrom(session.displayName)
      return identifier === undefined ? [] : [[identifier, session] as const]
    }),
  )

  for (const ticket of tickets) {
    const expectedName = displayNameFor(ticket)
    const existing = sessionByIdentifier.get(ticket.identifier)
    if (existing !== undefined) {
      if (!existing.alive) await tend.sessions.revive(existing.id)
      if (existing.displayName !== expectedName) {
        await tend.sessions.rename(existing.id, expectedName)
      }
      await tend.sessions.draw(existing.id, cardFor(ticket))
      continue
    }

    const spawned = await tend.sessions.spawn({
      displayName: expectedName,
      conversation: conversationFor(ticket),
    })
    sessionByIdentifier.set(ticket.identifier, {
      id: spawned.id,
      displayName: expectedName,
      alive: true,
    })
    await tend.sessions.draw(spawned.id, cardFor(ticket))
  }

  const sessionsToArchive: string[] = []
  for (const session of ctx.sessions) {
    const identifier = identifierFrom(session.displayName)
    if (identifier !== undefined && !activeIdentifiers.has(identifier)) {
      const disposition = await readDisposition(identifier)
      if (disposition === "active") {
        throw new Error("Linear returned an incomplete response.")
      }
      sessionsToArchive.push(session.id)
    }
  }
  for (const id of sessionsToArchive) await tend.sessions.archive(id)
}

export default defineContext<unknown, WorkerCard>({
  id: "workers",
  title: "Workers",
  machine: local({ terminal: zellij(), agent: pi() }),
  loop: {
    every: "30s",
    run: synchronizeWorkers,
  },
})
