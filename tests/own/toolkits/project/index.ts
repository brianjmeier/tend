import { decodeWith, defineToolkit, dict, done, nullable, refused, struct, text, valueOf, whole, type Answer, type Json, type Tend, type TendyId } from "tend"

import { approvedOn, type Approval } from "../approval/index"

export const ASKED_FIRST = "Your plan is up on your board for the person to approve, as you handed it in. When you are told they approved it, hand the same plan in again with `project.plan`, and one Builder starts on each ticket."

export const NO_TICKETS = "a plan holds at least one ticket: nothing is put up for approval"

export const repeatedTicket = (ticket: string): string => `a plan holds each ticket once, and this one is in it more than once, so nothing is put up for approval: ${JSON.stringify(ticket)}`

export const CLAIM_MS = 60_000

const PLANNING = `When your plan is written, hand it in with \`project.plan\`: the plan, and its tickets, each a brief one Builder can build from alone.

The person approves it on your board first. When you are told they approved it, hand the same plan in again with \`project.plan\`, and one Builder starts on each ticket, each reviewed when it hands its work in. A plan you change is approved again.

An approval is not spent: a plan the person approved still builds when you hand it in again, even while another plan of yours is up for approval.

The plan is put up with \`approval.ask\`, so your role must pick it: if \`project.plan\` is refused with "planner does not pick approval.ask", nothing was put up, and the person who set up your role adds it.`

export type Building = { readonly started: number; readonly had: number; readonly starting: number; readonly failed: readonly string[] }

const tickets = (count: number): string => (count === 1 ? "1 ticket" : `${count} tickets`)

const startedWords = (started: number): string => {
  if (started === 0) return "No Builder started."
  if (started === 1) return "1 Builder started, on a ticket of its own; it is reviewed when it hands its work in."
  return `${started} Builders started, each on a ticket of its own; each is reviewed when it hands its work in.`
}

const hadWords = (had: number): string => (had === 1 ? "1 ticket had its Builder already." : `${had} tickets had their Builder already.`)

const startingWords = (starting: number): string => (starting === 1 ? "1 ticket is being started by another hand-in of this plan." : `${starting} tickets are being started by another hand-in of this plan.`)

const failedWords = (failed: readonly string[]): string => `${tickets(failed.length)} did not start (${[...new Set(failed)].join("; ")}): hand the plan in again to start ${failed.length === 1 ? "it" : "them"}.`

export const buildingWords = (building: Building): string =>
  [startedWords(building.started), building.had === 0 ? "" : hadWords(building.had), building.starting === 0 ? "" : startingWords(building.starting), building.failed.length === 0 ? "" : failedWords(building.failed)].filter((words) => words !== "").join(" ")

const REGION = "canvas"

export const approvalOf = (plan: string, tickets: readonly string[]): Approval => ({ what: plan, items: [...tickets] })

export const briefOf = (plan: string, ticket: string): string => `${ticket}\n\nIt is one ticket of this plan:\n\n${plan}`

const NOT_A_TENDY = refused("denied", "a project is run by the Tendies its toolkit hands its parts to")

const KEPT_NOTHING = refused("unreachable", "the project could not keep which tickets have their Builder, so none started: hand the plan in again")

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

type Claim = { readonly at: number; readonly builder: string | null }

type Claims = Readonly<Record<string, Claim>>

const claims = dict(text, struct<Claim>({ at: whole, builder: nullable(text) }))

export const UNREADABLE = "the project could not read which tickets of this plan have their Builder, so none started: what it keeps for your plans is not in the shape it writes"

const claimsIn = (raw: Json | null): Claims | null => {
  if (raw === null) return {}
  const read = decodeWith(claims, raw)
  return read.kind === "decoded" ? read.value : null
}

type Taken = { readonly kind: "taken"; readonly mine: readonly string[]; readonly had: number; readonly starting: number } | { readonly kind: "unreadable" }

const isFree = (claim: Claim | undefined, now: number): boolean => claim === undefined || (claim.builder === null && now - claim.at >= CLAIM_MS)

const hasBuilder = (claim: Claim | undefined): boolean => claim !== undefined && claim.builder !== null

const claimed = async (owner: Tend, key: string, briefs: readonly string[], now: number): Promise<Taken | null> => {
  let taken = { kind: "unreadable" } as Taken
  const written = await owner.store.update(key, (raw) => {
    const before = claimsIn(raw)
    if (before === null) return raw
    const mine = briefs.filter((brief) => isFree(before[brief], now))
    const had = briefs.filter((brief) => hasBuilder(before[brief])).length
    taken = { kind: "taken", mine, had, starting: briefs.length - mine.length - had }
    return { ...before, ...Object.fromEntries(mine.map((brief) => [brief, { at: now, builder: null }])) }
  })
  return written.kind === "written" ? taken : null
}

const claimChanged = (owner: Tend, key: string, brief: string, at: number, change: (now: Claims) => Claims) =>
  owner.store.update(key, (raw) => {
    const now = claimsIn(raw)
    return now === null || now[brief]?.at !== at ? raw : change(now)
  })

const builtBy = (owner: Tend, key: string, brief: string, at: number, builder: string) => claimChanged(owner, key, brief, at, (now) => ({ ...now, [brief]: { at, builder } }))

const released = (owner: Tend, key: string, brief: string, at: number) => claimChanged(owner, key, brief, at, (now) => Object.fromEntries(Object.entries(now).filter(([one]) => one !== brief)))

const trackedUnder = async (owner: Tend, head: TendyId): Promise<ReadonlySet<string>> => {
  const keys = (await owner.store.keys()).filter((key) => key.startsWith(`${head}/`))
  const kept = await Promise.all(keys.map(async (key) => claimsIn(await owner.store.get(key)) ?? {}))
  return new Set(kept.flatMap((one) => Object.values(one).flatMap((claim) => (claim.builder === null ? [] : [claim.builder]))))
}

const briefedOf = async (owner: Tend, tendy: TendyId): Promise<string | null> => {
  const told = await owner.told(tendy)
  return told.kind === "told" ? told.told.brief : null
}

const orphanOf = async (owner: Tend, head: TendyId, brief: string): Promise<TendyId | null> => {
  const tracked = await trackedUnder(owner, head)
  const children = owner.roster().entries.filter((one) => one.parent === head && !tracked.has(one.id))
  const briefed = await Promise.all(children.map((one) => briefedOf(owner, one.id)))
  return children.find((_, at) => briefed[at] === brief)?.id ?? null
}

const whyNot = (answer: Exclude<Answer, { readonly kind: "done" }>): string => (answer.kind === "refused" ? answer.refusal.why : `its start waits for ${answer.condition.waitsFor}`)

type Started = { readonly kind: "started" } | { readonly kind: "had" } | { readonly kind: "failed"; readonly why: string }

const started = async (owner: Tend, head: TendyId, key: string, brief: string, at: number): Promise<Started> => {
  const orphan = await orphanOf(owner, head, brief)
  if (orphan !== null) {
    await builtBy(owner, key, brief, at, orphan)
    return { kind: "had" }
  }
  const builder = valueOf(await owner.call("review-loop.start", { brief, key: brief }), "started", text)
  if (builder.kind === "value") {
    await builtBy(owner, key, brief, at, builder.value)
    return { kind: "started" }
  }
  await released(owner, key, brief, at)
  return { kind: "failed", why: whyNot(builder) }
}

const building = async (owner: Tend, head: TendyId, key: string, briefs: readonly string[]): Promise<Answer> => {
  const at = owner.world.clock.now()
  const taken = await claimed(owner, key, briefs, at)
  if (taken === null) return KEPT_NOTHING
  if (taken.kind === "unreadable") return refused("invalid", UNREADABLE)
  const ran = await Promise.all(taken.mine.map((brief) => started(owner, head, key, brief, at)))
  const count = (kind: Started["kind"]): number => ran.filter((one) => one.kind === kind).length
  const failed = ran.flatMap((one) => (one.kind === "failed" ? [one.why] : []))
  return done("building", buildingWords({ started: count("started"), had: taken.had + count("had"), starting: taken.starting, failed }))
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
  if (await approvedOn(tend, planner, approval)) return building(owner, head, `${head}/${planner}`, input.tickets.map((ticket) => briefOf(input.plan, ticket)))
  const asked = await tend.call("approval.ask", { region: REGION, what: approval.what, items: [...approval.items] })
  return asked.kind === "done" ? done("asked", ASKED_FIRST) : asked
}

const ended = async (tend: Tend, tendy: TendyId): Promise<void> => {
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
      call: async (tend, input) => tend.startHanded("planner", input.brief, ["planner"]),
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
  components: {},
  ended,
})
