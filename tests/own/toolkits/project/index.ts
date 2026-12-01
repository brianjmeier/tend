import { actsFor, decodeWith, defineToolkit, dict, done, hexOf, nullable, refused, struct, text, valueOf, type Answer, type Ending, type Json, type Tend, type TendyId } from "tend"

import { approvedOn, type Approval } from "../approval/index"

export const ASKED_FIRST = "Your plan is up on your board for the person to approve, as you handed it in. When you are told they approved it, hand the same plan in again with `project.plan`, and one Builder starts on each ticket."

export const NO_TICKETS = "a plan holds at least one ticket: nothing is put up for approval"

export const repeatedTicket = (ticket: string): string => `a plan holds each ticket once, and this one is in it more than once, so nothing is put up for approval: ${JSON.stringify(ticket)}`

const PLANNING = `When your plan is written, hand it in with \`project.plan\`: the plan, and its tickets, each a brief one Builder can build from alone.

The person approves it on your board first. When you are told they approved it, hand the same plan in again with \`project.plan\`, and one Builder starts on each ticket, each reviewed when it hands its work in. A plan you change is approved again.

An approval is not spent: a plan the person approved still builds when you hand it in again, even while another plan of yours is up for approval.

The plan is put up with \`approval.ask\`, so your role must pick it: if \`project.plan\` is refused with "planner does not pick approval.ask", nothing was put up, and the person who set up your role adds it.`

export type Building = { readonly started: number; readonly had: number; readonly resumed: number; readonly failed: readonly string[] }

const tickets = (count: number): string => (count === 1 ? "1 ticket" : `${count} tickets`)

const startedWords = (started: number): string => {
  if (started === 0) return "No Builder started."
  if (started === 1) return "1 Builder started, on a ticket of its own; it is reviewed when it hands its work in."
  return `${started} Builders started, each on a ticket of its own; each is reviewed when it hands its work in.`
}

const hadWords = (had: number): string => (had === 1 ? "1 ticket had its Builder already." : `${had} tickets had their Builder already.`)

const resumedWords = (resumed: number): string => (resumed === 1 ? "1 ticket whose start an earlier hand-in began has its Builder now." : `${resumed} tickets whose start an earlier hand-in began have their Builder now.`)

const failedWords = (failed: readonly string[]): string => `${tickets(failed.length)} did not start (${[...new Set(failed)].join("; ")}): hand the plan in again to start ${failed.length === 1 ? "it" : "them"}.`

export const buildingWords = (building: Building): string =>
  [building.started === 0 && building.resumed > 0 ? "" : startedWords(building.started), building.had === 0 ? "" : hadWords(building.had), building.resumed === 0 ? "" : resumedWords(building.resumed), building.failed.length === 0 ? "" : failedWords(building.failed)].filter((words) => words !== "").join(" ")

const REGION = "canvas"

export const approvalOf = (plan: string, tickets: readonly string[]): Approval => ({ what: plan, items: [...tickets] })

export const briefOf = (plan: string, ticket: string): string => `${ticket}\n\nIt is one ticket of this plan:\n\n${plan}`

const NOT_A_TENDY = refused("denied", "a project is run by the Tendies its toolkit hands its parts to")

const KEPT_NOTHING = refused("unreachable", "the project could not keep which tickets have their Builder, so none started: hand the plan in again")

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

type Claim = { readonly builder: string | null }

type Claims = Readonly<Record<string, Claim>>

const claims = dict(text, struct<Claim>({ builder: nullable(text) }))

export const UNREADABLE = "the project could not read which tickets of this plan have their Builder, so none started: what it keeps for your plans is not in the shape it writes"

const claimsIn = (raw: Json | null): Claims | null => {
  if (raw === null) return {}
  const read = decodeWith(claims, raw)
  return read.kind === "decoded" ? read.value : null
}

type Taken = { readonly kind: "taken"; readonly fresh: readonly string[]; readonly begun: readonly string[]; readonly had: number } | { readonly kind: "unreadable" }

const claimed = async (owner: Tend, key: string, briefs: readonly string[]): Promise<Taken | null> => {
  let taken = { kind: "unreadable" } as Taken
  const written = await owner.store.update(key, (raw) => {
    const before = claimsIn(raw)
    if (before === null) return raw
    const fresh = briefs.filter((brief) => before[brief] === undefined)
    const begun = briefs.filter((brief) => before[brief]?.builder === null)
    taken = { kind: "taken", fresh, begun, had: briefs.length - fresh.length - begun.length }
    return { ...before, ...Object.fromEntries(fresh.map((brief) => [brief, { builder: null }])) }
  })
  return written.kind === "written" ? taken : null
}

const claimChanged = (owner: Tend, key: string, change: (now: Claims) => Claims) =>
  owner.store.update(key, (raw) => {
    const now = claimsIn(raw)
    return now === null ? raw : change(now)
  })

const builtBy = (owner: Tend, key: string, brief: string, builder: string) => claimChanged(owner, key, (now) => ({ ...now, [brief]: { builder } }))

const released = (owner: Tend, key: string, brief: string) => claimChanged(owner, key, (now) => (now[brief]?.builder === null ? Object.fromEntries(Object.entries(now).filter(([one]) => one !== brief)) : now))

const ticketKey = async (owner: Tend, planner: TendyId, brief: string): Promise<string> => `ticket of ${planner} ${hexOf(await owner.world.crypto.digest(new TextEncoder().encode(brief)))}`

const whyNot = (answer: Exclude<Answer, { readonly kind: "done" }>): string => (answer.kind === "refused" ? answer.refusal.why : `its start waits for ${answer.condition.waitsFor}`)

type Started = { readonly kind: "started" } | { readonly kind: "resumed" } | { readonly kind: "failed"; readonly why: string }

type Ticket = { readonly brief: string; readonly key: string; readonly begun: boolean }

const ticketOf = async (owner: Tend, planner: TendyId, brief: string, begun: boolean): Promise<Ticket> => ({ brief, key: await ticketKey(owner, planner, brief), begun })

const started = async (owner: Tend, key: string, ticket: Ticket): Promise<Started> => {
  const { brief, begun } = ticket
  const builder = valueOf(await owner.call("review-loop.start", { brief, key: ticket.key }), "started", text)
  if (builder.kind === "value") {
    await builtBy(owner, key, brief, builder.value)
    return { kind: begun ? "resumed" : "started" }
  }
  await released(owner, key, brief)
  return { kind: "failed", why: whyNot(builder) }
}

const building = async (owner: Tend, planner: TendyId, key: string, briefs: readonly string[]): Promise<Answer> => {
  const taken = await claimed(owner, key, briefs)
  if (taken === null) return KEPT_NOTHING
  if (taken.kind === "unreadable") return refused("invalid", UNREADABLE)
  const unbuilt = briefs.filter((brief) => taken.fresh.includes(brief) || taken.begun.includes(brief))
  const tickets = await Promise.all(unbuilt.map((brief) => ticketOf(owner, planner, brief, taken.begun.includes(brief))))
  const ran = await Promise.all(tickets.map((ticket) => started(owner, key, ticket)))
  const count = (kind: Started["kind"]): number => ran.filter((one) => one.kind === kind).length
  const failed = ran.flatMap((one) => (one.kind === "failed" ? [one.why] : []))
  return done("building", buildingWords({ started: count("started"), had: taken.had, resumed: count("resumed"), failed }))
}

const repeatedIn = (tickets: readonly string[]): string | null => tickets.find((ticket, at) => tickets.indexOf(ticket) !== at) ?? null

const planned = async (tend: Tend, input: { readonly plan: string; readonly tickets: readonly string[] }, owner: Tend): Promise<Answer> => {
  const planner = whoOf(tend)
  const head = whoOf(owner)
  if (planner === null || head === null) return NOT_A_TENDY
  if (input.tickets.length === 0) return refused("invalid", NO_TICKETS)
  const repeated = repeatedIn(input.tickets)
  if (repeated !== null) return refused("invalid", repeatedTicket(repeated))
  const approval = approvalOf(input.plan, input.tickets)
  if (await approvedOn(tend, planner, approval)) return building(owner, planner, `${head}/${planner}`, input.tickets.map((ticket) => briefOf(input.plan, ticket)))
  const asked = await tend.call("approval.ask", { region: REGION, what: approval.what, items: [...approval.items] })
  return asked.kind === "done" ? done("asked", ASKED_FIRST) : asked
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const keys = (await tend.store.keys()).filter((key) => key.split("/").includes(tendy))
  await Promise.all(keys.map((key) => tend.store.remove(key)))
}

export default defineToolkit({
  id: "project",
  name: "Project",
  settings: [],
  secrets: [],
  tools: {
    start: {
      says: "Starts a planner in your garden on the brief. Once the person approves its plan, one Builder starts on each ticket, and each is reviewed.",
      input: { brief: "string" },
      onlyReads: false,
      call: async (tend, input) => tend.startHanded({ role: "planner", parent: actsFor(tend.caller), name: null, brief: input.brief, machine: null, route: null, once: null, from: "brief" }, ["planner"]),
    },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {
    planner: {
      tools: {
        plan: {
          says: "Hands in your plan and its tickets. The person approves it on your board first; once they have, one Builder starts on each ticket.",
          input: { plan: "string", tickets: { type: "array", items: "string", description: "The plan's tickets, each a brief one Builder can build from alone." } },
          onlyReads: false,
          call: planned,
        },
      },
      fills: {},
      skills: [{ name: "handing-in-a-plan", description: "How your plan is approved and built. Read it before you hand a plan in.", body: PLANNING }],
      listens: [],
      owes: null,
    },
  },
  skills: [],
  components: {},
  ended,
})
