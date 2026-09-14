import {
  defineContext,
  local,
  type ContextProps,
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

/* The loop restates the region as the default components' own shape
   (`PlannerRegion` mirrors tend/ui's `DefaultRegionDraw`): tickets grouped
   the way Linear groups them, each with its facts, its link out, and either
   the user-only Plan CTA or — once one exists — its live session's card
   standing in the ticket's place. No view file exists; the default view
   renders all of it. */
export const refreshPlanner = async (
  tend: Tend<PlannerRegion>,
  ctx: ContextProps,
  readTickets: () => Promise<LinearTicket[]> = () =>
    assignedLinearTickets(createCommandRunner(tend)),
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
  ctx: ContextProps,
  identifier: string,
  readTickets: () => Promise<LinearTicket[]> = () =>
    assignedLinearTickets(createCommandRunner(tend)),
  buildLaunch: (ticket: LinearTicket) => Launch = launchFor,
): Promise<{ id: string }> => {
  const pending = pendingPlans.get(identifier)
  if (pending !== undefined) return pending

  const plan = (async () => {
    /* The point-read: the ticket is read again at the moment the user asks
       for it, and a stale identity is refused rather than planned. */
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
      if (!existing.alive) await tend.sessions.revive(existing.id)
      if (existing.displayName !== displayName) {
        await tend.sessions.rename(existing.id, { displayName })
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

export default defineContext<PlannerRegion>({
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
