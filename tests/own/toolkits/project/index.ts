import { decodeWith, defineToolkit, done, list, refused, text, type Answer, type Json, type Tend, type TendyId } from "tend"

import { approvedOn, type Approval } from "../approval/index"

export const ASKED_FIRST = "Your plan is up on your board for the person to approve, as you handed it in. When you are told they approved it, hand the same plan in again with `project.plan`, and one Builder starts on each ticket."

export const NO_TICKETS = "a plan holds at least one ticket: nothing is put up for approval"

const PLANNING = `When your plan is written, hand it in with \`project.plan\`: the plan, and its tickets, each a brief one Builder can build from alone.

The person approves it on your board first. When you are told they approved it, hand the same plan in again with \`project.plan\`, and one Builder starts on each ticket, each reviewed when it hands its work in. A plan you change is approved again.`

export type Building = { readonly started: number; readonly had: number; readonly failed: readonly string[] }

const tickets = (count: number): string => (count === 1 ? "1 ticket" : `${count} tickets`)

const startedWords = (started: number): string => {
  if (started === 0) return "No Builder started."
  if (started === 1) return "1 Builder started, on a ticket of its own; it is reviewed when it hands its work in."
  return `${started} Builders started, each on a ticket of its own; each is reviewed when it hands its work in.`
}

const hadWords = (had: number): string => (had === 1 ? "1 ticket had its Builder already." : `${had} tickets had their Builder already.`)

const failedWords = (failed: readonly string[]): string => `${tickets(failed.length)} did not start (${[...new Set(failed)].join("; ")}): hand the plan in again to start ${failed.length === 1 ? "it" : "them"}.`

export const buildingWords = (building: Building): string =>
  [startedWords(building.started), building.had === 0 ? "" : hadWords(building.had), building.failed.length === 0 ? "" : failedWords(building.failed)].filter((words) => words !== "").join(" ")

const REGION = "canvas"

export const approvalOf = (plan: string, tickets: readonly string[]): Approval => ({ what: plan, items: [...tickets] })

export const briefOf = (plan: string, ticket: string): string => `${ticket}\n\nIt is one ticket of this plan:\n\n${plan}`

const NOT_A_TENDY = refused("denied", "a project is run by the Tendies its toolkit hands its parts to")

const KEPT_NOTHING = refused("unreachable", "the project could not keep which tickets have their Builder, so none started: hand the plan in again")

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const startedIn = (raw: Json | null): readonly string[] => {
  const read = decodeWith(list(text), raw)
  return read.kind === "decoded" ? read.value : []
}

const claimed = async (owner: Tend, key: string, tickets: readonly string[]): Promise<readonly string[] | null> => {
  let mine: readonly string[] = []
  const written = await owner.store.update(key, (raw) => {
    const before = startedIn(raw)
    mine = [...new Set(tickets)].filter((ticket) => !before.includes(ticket))
    return [...before, ...mine]
  })
  return written.kind === "written" ? mine : null
}

const released = (owner: Tend, key: string, ticket: string) => owner.store.update(key, (raw) => startedIn(raw).filter((one) => one !== ticket))

const whyNot = (answer: Exclude<Answer, { readonly kind: "done" }>): string => (answer.kind === "refused" ? answer.refusal.why : `its start waits for ${answer.condition.waitsFor}`)

const started = async (owner: Tend, key: string, plan: string, ticket: string): Promise<string | null> => {
  const answer = await owner.call("review-loop.start", { brief: briefOf(plan, ticket) })
  if (answer.kind === "done") return null
  await released(owner, key, ticket)
  return whyNot(answer)
}

const building = async (owner: Tend, key: string, plan: string, all: readonly string[]): Promise<Answer> => {
  const mine = await claimed(owner, key, all)
  if (mine === null) return KEPT_NOTHING
  const failed = (await Promise.all(mine.map((ticket) => started(owner, key, plan, ticket)))).filter((why) => why !== null)
  return done("building", buildingWords({ started: mine.length - failed.length, had: new Set(all).size - mine.length, failed }))
}

const planned = async (tend: Tend, input: { readonly plan: string; readonly tickets: readonly string[] }, owner: Tend): Promise<Answer> => {
  const planner = whoOf(tend)
  const head = whoOf(owner)
  if (planner === null || head === null) return NOT_A_TENDY
  if (input.tickets.length === 0) return refused("invalid", NO_TICKETS)
  const approval = approvalOf(input.plan, input.tickets)
  if (await approvedOn(tend, planner, approval)) return building(owner, `${head}/${planner}`, input.plan, input.tickets)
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
