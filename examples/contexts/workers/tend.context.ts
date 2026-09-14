import {
  defineContext,
  local,
  type ActionInputSchema,
  type ContextProps,
  type ConversationSpawnDetails,
  type SpawnLink,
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
  const sessionByIdentifier = new Map<string, Pick<ContextProps["sessions"][number], "id" | "displayName" | "subtitle" | "alive">>(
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
      if (existing.displayName !== expectedName || existing.subtitle !== ticket.title) {
        await tend.sessions.rename(existing.id, { displayName: expectedName, subtitle: ticket.title })
      }
      await tend.sessions.draw(existing.id, cardFor(ticket))
      continue
    }

    const spawned = await tend.sessions.spawn({
      displayName: expectedName,
      subtitle: ticket.title,
      conversation: conversationFor(ticket),
    })
    sessionByIdentifier.set(ticket.identifier, {
      id: spawned.id,
      displayName: expectedName,
      subtitle: ticket.title,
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

/* A worker started by hand (WB-01): the page's + and Delegate… on a
   whiteboard shape both answer this action. The goal is the first prompt;
   the shape the intake was opened from, if any, is the spawn's link — the
   daemon writes the session and the link in one accept, so a shape that
   cannot take the card refuses the spawn speakably and nothing is
   launched or drawn. The Linear loop leaves such a session alone: its
   name stands under `by hand`, never a ticket identifier — even when the
   goal itself names one. */
export type Delegation = { goal: string; link?: SpawnLink }

const delegationInput: ActionInputSchema = {
  goal: "string",
  link: {
    type: "object",
    optional: true,
    properties: {
      session: { type: "string", optional: true },
      board: "string",
      shape: "string",
    },
  },
}

/** A hand-started worker's identity, in the slot a ticket's identifier
 *  takes: `by hand · <goal's first line>`. The words are not a Linear
 *  identifier, so the loop's `identifierFrom` never claims the session —
 *  a goal that itself begins `TEN-9 · …` is still the person's worker, not
 *  the ticket's — and the name reads as what it is beside `TEN-15 · …`. */
export const MANUAL_WORKER_IDENTITY = "by hand"

/** The goal's first line under the manual identity, bounded like a ticket's name. */
const displayNameForGoal = (goal: string): string =>
  boundedDisplayName(MANUAL_WORKER_IDENTITY, goal.split("\n")[0]!.trim())

export const delegateWorker = async (
  tend: Tend<unknown, WorkerCard>,
  input: Delegation,
): Promise<{ id: string }> => {
  const goal = input.goal.trim()
  if (goal.length === 0) throw new Error("A worker needs a goal.")
  const spawned = await tend.sessions.spawn({
    displayName: displayNameForGoal(goal),
    subtitle: goal,
    conversation: { prompt: goal },
    ...(input.link === undefined ? {} : { link: input.link }),
  })
  await tend.sessions.draw(spawned.id, { title: "working", tone: "active" })
  return { id: spawned.id }
}

export default defineContext<unknown, WorkerCard>({
  id: "workers",
  title: "Workers",
  machine: local({ terminal: zellij(), agent: pi() }),
  loop: {
    every: "30s",
    run: synchronizeWorkers,
  },
  actions: {
    delegate: {
      description:
        "Start a worker conversation on a goal; the whiteboard shape it was delegated from, if any, gains its card.",
      title: "New worker…",
      primary: true,
      access: "user",
      input: delegationInput,
      run: (tend, input: Delegation) => delegateWorker(tend, input),
    },
  },
})
