import {
  defineStation,
  local,
  type StationProps,
  type Launch,
  type Tend,
} from "tend"
import { zellij } from "tend/terminals"

import { assignedLinearTickets } from "./linear"
import type { LinearTicket, PlannerRegion } from "./types"
import { boundedDisplayName, identityFromDisplayName } from "./display-name"
import { createCommandRunner } from "./command"

export const agentArgv = ["pi"] as const
const pendingPlans = new Map<string, Promise<{ id: string }>>()

const identifierFrom = identityFromDisplayName

const launchFor = (ticket: LinearTicket): Launch => ({
  executable: agentArgv[0],
  args: [
    ...agentArgv.slice(1),
    `Plan Linear ticket ${ticket.identifier}: ${ticket.title}.`,
  ],
})

export const refreshPlanner = async (
  tend: Tend<PlannerRegion>,
  ctx: StationProps,
  readTickets: () => Promise<LinearTicket[]> = () =>
    assignedLinearTickets(createCommandRunner(tend, commandIo)),
): Promise<void> => {
  const tickets = await readTickets()
  if (tickets.length === 0) {
    await tend.draw({ note: "No assigned tickets.", sections: [] })
    return
  }
  const groups = new Map<string | null, LinearTicket[]>()
  for (const ticket of tickets) {
    groups.set(ticket.project, [...(groups.get(ticket.project) ?? []), ticket])
  }
  await tend.draw({
    sections: [...groups].map(([project, members]) => ({
      label: project ?? "No project",
      items: members.map((ticket) => {
        const session = ctx.sessions.find(
          (candidate) =>
            identifierFrom(candidate.displayName) === ticket.identifier,
        )
        return {
          key: ticket.identifier,
          title: ticket.title,
          chips: [ticket.identifier],
          href: ticket.url,
          ...(session === undefined
            ? {
                action: {
                  label: "Plan",
                  name: "plan",
                  input: { identifier: ticket.identifier },
                },
              }
            : { sessionId: session.id }),
        }
      }),
    })),
  })
}

export const planTicket = async (
  tend: Tend<PlannerRegion>,
  ctx: StationProps,
  identifier: string,
  readTickets: () => Promise<LinearTicket[]> = () =>
    assignedLinearTickets(createCommandRunner(tend, commandIo)),
  buildLaunch: (ticket: LinearTicket) => Launch = launchFor,
): Promise<{ id: string }> => {
  const pending = pendingPlans.get(identifier)
  if (pending !== undefined) return pending

  const plan = (async () => {
    const ticket = (await readTickets()).find(
      (candidate) => candidate.identifier === identifier,
    )
    if (ticket === undefined) {
      throw new Error(`${identifier} is no longer an assigned ticket.`)
    }
    const existing = ctx.sessions.find(
      (session) => identifierFrom(session.displayName) === ticket.identifier,
    )
    const displayName = boundedDisplayName(ticket.identifier, ticket.title)
    if (existing !== undefined) {
      if (!existing.alive) await tend.sessions.revive(existing.id, { then: "continue" })
      if (existing.displayName !== displayName) {
        await tend.sessions.rename(existing.id, { displayName, expectedIdentityRevision: existing.identityRevision })
      }
      return { id: existing.id }
    }

    return tend.sessions.spawn({
      displayName,
      launch: buildLaunch(ticket),
    })
  })()
  pendingPlans.set(identifier, plan)
  try {
    return await plan
  } finally {
    if (pendingPlans.get(identifier) === plan) pendingPlans.delete(identifier)
  }
}

const commandIo = {
  timers: {
    setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  },
  spawn: Bun.spawn,
  signal: process.kill,
}

export default defineStation<PlannerRegion>({ starterBoard: "blank", childRoles: [],
  id: "planner",
  title: "Planner",
  machine: local({ terminal: zellij() }),
  loop: {
    every: "30s",
    run: (tend, ctx) => refreshPlanner(tend, ctx),
  },
  actions: {
    plan: {
      description: "Start a planning session for an assigned Linear ticket.",
      input: { identifier: "string" },
      access: "user",
      run: (tend, input: { identifier: string }, ctx) =>
        planTicket(tend, ctx, input.identifier),
    },
  },
})
