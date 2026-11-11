import {
  defineStation,
  local,
  type ActionInputSchema,
  type StationProps,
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

const conversationFor = (ticket: LinearTicket): ConversationSpawnDetails => ({
  prompt: `Work on Linear ticket ${ticket.identifier}: ${ticket.title}. Drive it to done.`,
  keepAlive: false,
})

const displayNameFor = (ticket: LinearTicket): string =>
  boundedDisplayName(ticket.identifier, ticket.title)

const identifierFrom = (displayName: string): string | undefined => {
  const identity = identityFromDisplayName(displayName)
  return isLinearIdentifier(identity) ? identity : undefined
}

const cardFor = (ticket: LinearTicket): WorkerCard => ({
  title: "working",
  chips: [ticket.identifier],
  tone: "active",
  ...(ticket.project === null ? {} : { project: ticket.project }),
})

export const synchronizeWorkers = async (
  tend: Tend<unknown, WorkerCard>,
  ctx: StationProps,
  readTickets: () => Promise<LinearTicket[]> = () =>
    assignedLinearTickets(createCommandRunner(tend, commandIo)),
  readDisposition: (identifier: string) => Promise<TicketDisposition> =
    (identifier) =>
      linearTicketDisposition(identifier, createCommandRunner(tend, commandIo)),
): Promise<void> => {
  const tickets = await readTickets()
  const activeIdentifiers = new Set(tickets.map(({ identifier }) => identifier))
  const sessionByIdentifier = new Map<string, Pick<StationProps["sessions"][number], "id" | "identityRevision" | "displayName" | "subtitle" | "alive">>(
    ctx.sessions.flatMap((session) => {
      const identifier = identifierFrom(session.displayName)
      return identifier === undefined ? [] : [[identifier, session] as const]
    }),
  )

  for (const ticket of tickets) {
    const expectedName = displayNameFor(ticket)
    const existing = sessionByIdentifier.get(ticket.identifier)
    if (existing !== undefined) {
      if (!existing.alive) await tend.sessions.revive(existing.id, { then: "continue" })
      if (existing.displayName !== expectedName || existing.subtitle !== ticket.title) {
        await tend.sessions.rename(existing.id, { displayName: expectedName, subtitle: ticket.title, expectedIdentityRevision: existing.identityRevision })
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
      identityRevision: 0,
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

export const MANUAL_WORKER_IDENTITY = "by hand"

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
    conversation: { keepAlive: false, prompt: goal },
    ...(input.link === undefined ? {} : { link: input.link }),
  })
  await tend.sessions.draw(spawned.id, { title: "working", tone: "active" })
  return { id: spawned.id }
}

const commandIo = {
  timers: {
    setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
  spawn: Bun.spawn,
  signal: process.kill,
}

export default defineStation<unknown, WorkerCard>({ starterBoard: "blank", childRoles: [],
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
