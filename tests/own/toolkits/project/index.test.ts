import { describe, expect, test } from "bun:test"

import { defineRole, done, queued, refused, type Answer, type Hand, type Json, type Tend, type TendyId, type Toolkit, type View } from "tend"
import { garden } from "tend/testing"

import builder from "../../../../roles/builder/index"
import fixer from "../../../../roles/fixer/index"
import gardener from "../../../../roles/gardener/index"
import reviewer from "../../../../roles/reviewer/index"
import gardenToolkit from "../../../../toolkits/garden/index"
import github from "../../../../toolkits/github/index"
import messagesToolkit from "../../../../toolkits/messages/index"
import pr from "../../../../toolkits/pr/index"
import review from "../../../../toolkits/review/index"
import tendyToolkit from "../../../../toolkits/tendy/index"
import planner from "../../roles/planner"
import approval, { approvedLetter } from "../approval/index"
import reviewLoop, { approvedUnpulledLetter, changesLetter } from "../review-loop/index"
import project, { approvalOf, ASKED_FIRST, briefOf, buildingWords, NO_TICKETS, repeatedTicket, UNREADABLE } from "./index"

const LEAD = defineRole({ id: "lead", tools: [], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: ["project", "review-loop"], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const PLAN = "The kitchen gets a shelf, a lamp and a hook."

const TICKETS = ["Build the shelf.", "Build the lamp.", "Build the hook."]

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy")
  return tend.caller.who.tendy
}

const startedOf = (answer: Answer): TendyId => {
  if (answer.kind !== "done") throw new Error(`not started: ${JSON.stringify(answer)}`)
  return String(answer.done["started"]) as TendyId
}

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? `${answer.refusal.kind.kind}: ${answer.refusal.why}` : answer.kind)

const pressIn = (view: View): { readonly label: string; readonly tool: string; readonly input: Json } | null => {
  if (view.kind === "press") return { label: view.label, tool: view.tool, input: view.input }
  if (view.kind === "card" || view.kind === "stack") return view.items.map(pressIn).find((one) => one !== null) ?? null
  return null
}

const projectGardenWith = async (loop: Toolkit) => {
  const g = garden({ toolkits: [review, loop, project, approval, github, pr, gardenToolkit, tendyToolkit, messagesToolkit], roles: [gardener, LEAD, planner, builder, reviewer, fixer] })
  const lead = g.wear("lead")
  const head = idOf(lead)
  const started = startedOf(await lead.call("project.start", { brief: "Plan the kitchen." }))
  const entry = (id: TendyId) => g.roster.roster().entries.find((one) => one.id === id) ?? null
  const plan = (plan: string, tickets: readonly string[]): Promise<Answer> => g.tendOf(started).call("project.plan", { plan, tickets: [...tickets] })
  const approve = async (): Promise<Answer> => {
    const drawn = g.record().draws.filter((one) => one.on === started).at(-1)
    const press = drawn === undefined ? null : pressIn(drawn.view as View)
    if (drawn === undefined || press === null) throw new Error("no press is drawn on the planner's board")
    return g.pressOn(started, { region: drawn.region, at: 0, ...press })
  }
  const builders = () => g.record().starts.filter((one) => one.role === "builder")
  const reviewers = () => g.record().starts.filter((one) => one.role === "reviewer")
  const mailsTo = (to: TendyId): readonly string[] => g.record().mails.filter((mail) => mail.to === to).map((mail) => mail.body)
  return { g, lead, head, planner: started, entry, plan, approve, builders, reviewers, mailsTo }
}

const projectGarden = () => projectGardenWith(reviewLoop)

const startingOnce = (first: () => Promise<Answer>): Toolkit => {
  const start = reviewLoop.tools.start
  let calls = 0
  const call: typeof start.call = async (tend, input) => {
    calls += 1
    return calls === 1 ? first() : start.call(tend, input)
  }
  return { ...reviewLoop, tools: { ...reviewLoop.tools, start: { ...start, call } } }
}

describe("project.start, the one call the head of a project garden makes", () => {
  test("it starts a planner inside the caller's garden on the brief, holding project.plan; a planner started without it holds none and is refused the call", async () => {
    const { g, head, planner: started, entry } = await projectGarden()
    const bare = g.wear("planner")
    const holds = (id: TendyId) => g.holds(entry(id)!).tools.map((one) => one.call)
    expect([entry(started)?.role, entry(started)?.parent, g.record().starts[0]?.brief, holds(started).includes("project.plan" as never), holds(idOf(bare)).includes("project.plan" as never), kindOf(await bare.call("project.plan", { plan: PLAN, tickets: TICKETS }))]).toEqual([
      "planner",
      head,
      "Plan the kitchen.",
      true,
      false,
      "denied: planner does not pick project.plan",
    ] as never)
  })
})

describe("project.plan, the planner's plan handed in", () => {
  test("a plan the person has not approved starts nothing: its whole text is put up on the planner's board in the planner's words with the Approval toolkit's press, and the planner is told to wait", async () => {
    const { g, planner: started, plan, builders } = await projectGarden()
    const answer = await plan(PLAN, TICKETS)
    const drawn = g.record().draws.filter((one) => one.on === started).map((one) => [one.made, pressIn(one.view as View)])
    expect([answer, drawn, builders()]).toEqual([
      { kind: "done", done: { asked: ASKED_FIRST } },
      [[{ kind: "tendy", tendy: started }, { label: "Approve", tool: "approval.approve", input: approvalOf(PLAN, TICKETS) }]],
      [],
    ] as never)
  })

  test("a plan of three tickets the person approved gives three Builders, once each, though the planner hands the same plan in twice: each started through the review loop with its ticket and the plan", async () => {
    const { g, head, plan, approve, builders, entry, planner: started } = await projectGarden()
    await plan(PLAN, TICKETS)
    const approved = await approve()
    const [first, second] = [await plan(PLAN, TICKETS), await plan(PLAN, TICKETS)]
    const holds = (id: TendyId) => g.holds(entry(id)!).tools.map((one) => one.call)
    const told = await g.tendOf(started).told(started)
    const said = told.kind === "told" ? told.told.said.map((line) => line.line) : []
    expect([kindOf(approved), said, first, second, builders().map((one) => one.brief)]).toEqual(["done", [approvedLetter(approvalOf(PLAN, TICKETS))], done("building", buildingWords({ started: 3, had: 0, resumed: 0, failed: [] })), done("building", buildingWords({ started: 0, had: 3, resumed: 0, failed: [] })), TICKETS.map((ticket) => briefOf(PLAN, ticket))] as never)
    expect(builders().map((one) => [entry(one.tendy)?.parent, holds(one.tendy).includes("review-loop.handIn" as never)])).toEqual(TICKETS.map(() => [head, true]) as never)
  })

  test("two hand-ins of the approved plan in the same moment start three Builders, not six", async () => {
    const { plan, approve, builders } = await projectGarden()
    await plan(PLAN, TICKETS)
    await approve()
    await Promise.all([plan(PLAN, TICKETS), plan(PLAN, TICKETS)])
    expect(builders().length).toBe(3)
  })

  test("a plan changed since the person approved it starts nothing, and is put up for approval again", async () => {
    const { g, planner: started, plan, approve, builders } = await projectGarden()
    await plan(PLAN, TICKETS)
    await approve()
    const changed = [...TICKETS, "Build the rack."]
    const answer = await plan(PLAN, changed)
    const last = g.record().draws.filter((one) => one.on === started).at(-1)
    expect([answer, builders(), last === undefined ? null : pressIn(last.view as View)?.input]).toEqual([{ kind: "done", done: { asked: ASKED_FIRST } }, [], approvalOf(PLAN, changed)] as never)
  })

  test("what the project keeps of a planner's tickets is gone once that planner ends", async () => {
    const { g, planner: started, plan, approve } = await projectGarden()
    await plan(PLAN, TICKETS)
    await approve()
    await plan(PLAN, TICKETS)
    const kept = await g.keys("project")
    await g.leave(started, { kind: "person" })
    expect([kept.length, await g.keys("project")]).toEqual([1, []])
  })

  test("a plan the person approved still builds when handed in again while another plan is up for approval: an approval is not spent", async () => {
    const { plan, approve, builders } = await projectGarden()
    await plan(PLAN, TICKETS)
    await approve()
    const other = await plan("The hall gets a shelf.", ["Build the shelf."])
    const answer = await plan(PLAN, TICKETS)
    expect([other, answer, builders().length]).toEqual([done("asked", ASKED_FIRST), done("building", buildingWords({ started: 3, had: 0, resumed: 0, failed: [] })), 3] as never)
  })

  test("a record of the plan's tickets the project cannot read starts nothing, and the planner is refused in words", async () => {
    const { g, lead, head, planner: started, plan, approve, builders } = await projectGarden()
    const spoil = { says: "Keeps a record in an older shape.", input: {}, onlyReads: false, call: async (tend: Tend) => ((await tend.store.put(`${head}/${started}`, [...TICKETS])).kind === "written" ? done("kept", true) : refused("unreachable", "not kept")) }
    g.swap({ kind: "toolkit", toolkit: { ...project, tools: { ...project.tools, spoil } } as Toolkit })
    const kept = await lead.call("project.spoil", {})
    await plan(PLAN, TICKETS)
    await approve()
    expect([kindOf(kept), kindOf(await plan(PLAN, TICKETS)), builders()]).toEqual(["done", `invalid: ${UNREADABLE}`, []])
  })

  test("a plan with no tickets is refused in words, and nothing is put up", async () => {
    const { g, planner: started, plan } = await projectGarden()
    expect([kindOf(await plan(PLAN, [])), g.record().draws.filter((one) => one.on === started)]).toEqual([`invalid: ${NO_TICKETS}`, []])
  })
})

describe("a Builder started from an approved plan", () => {
  test("starts fresh from its brief, since the project's own hand has no conversation to carry, and the plan's answer says nothing of one, while the head's own review-loop.start still carries its conversation over", async () => {
    const { g, lead, plan, approve, builders } = await projectGarden()
    await plan(PLAN, TICKETS)
    await approve()
    const built = await plan(PLAN, TICKETS)
    const forked = startedOf(await lead.call("review-loop.start", { brief: "Hang the nets.", key: "nets" }))
    expect([builders().length, JSON.stringify(built).includes("conversation"), g.record().forks]).toEqual([4, false, [forked]] as never)
  })

  test("review-loop.start answers the plan's hand with no word of when its Builder begins, since it starts at once from the brief", async () => {
    const answers: Answer[] = []
    const start = reviewLoop.tools.start
    const call: typeof start.call = async (tend, input) => {
      const answer = await start.call(tend, input)
      answers.push(answer)
      return answer
    }
    const { plan, approve } = await projectGardenWith({ ...reviewLoop, tools: { ...reviewLoop.tools, start: { ...start, call } } })
    await plan(PLAN, TICKETS)
    await approve()
    await plan(PLAN, TICKETS)
    expect(answers.map((answer) => (answer.kind === "done" ? Object.keys(answer.done).sort() : [answer.kind]))).toEqual(TICKETS.map(() => ["started"]))
  })
})

describe("each Builder of the plan is reviewed apart from the others", () => {
  test("each Builder's hand-in starts its own Reviewer, which reads only that Builder's work, and a verdict reaches only its own Builder", async () => {
    const { g, plan, approve, builders, reviewers, mailsTo, entry } = await projectGarden()
    await plan(PLAN, TICKETS)
    await approve()
    await plan(PLAN, TICKETS)
    const built = builders().map((one) => one.tendy)
    for (const [at, tendy] of built.entries()) await g.tendOf(tendy).call("review-loop.handIn", { words: `Ticket ${at + 1} is built.`, pullRequest: "none" })
    const read = []
    for (const one of reviewers()) read.push(await g.tendOf(one.tendy).call("review.work", {}))
    const [shelf, lamp] = reviewers().map((one) => one.tendy)
    await g.tendOf(shelf!).call("review.post", { verdict: "ask for changes", words: "The shelf drops the lid." })
    await g.tendOf(lamp!).call("review.post", { verdict: "approve", words: "The lamp is lit." })
    expect([read.map((one) => (one.kind === "done" ? one.done["work"] : one.kind)), built.map(mailsTo), built.map((tendy) => entry(tendy)?.role)]).toEqual([
      ["Ticket 1 is built.", "Ticket 2 is built.", "Ticket 3 is built."],
      [[changesLetter("The shelf drops the lid.")], [approvedUnpulledLetter("The lamp is lit.")], []],
      ["builder", "fixer", "builder"],
    ] as never)
  })
})

describe("the head of a project garden", () => {
  test("takes one turn, the one that starts the project: nothing mails it, asks it, or names it, from the plan's approval to its Builders' reviews", async () => {
    const { g, head, plan, approve, builders, reviewers, mailsTo } = await projectGarden()
    g.endTurn(head)
    await plan(PLAN, TICKETS)
    await approve()
    await plan(PLAN, TICKETS)
    for (const one of builders()) await g.tendOf(one.tendy).call("review-loop.handIn", { words: "Built.", pullRequest: "none" })
    for (const one of reviewers()) {
      await g.tendOf(one.tendy).call("review.work", {})
      await g.tendOf(one.tendy).call("review.post", { verdict: "approve", words: "Checked." })
    }
    await g.advance(10 * 60_000)
    await g.acted()
    const namesHead = (by: Hand): boolean => by.kind === "tendy" && by.tendy === head
    expect([builders().length, mailsTo(head), g.record().asks.filter((one) => one.from === head), g.record().mails.filter((one) => namesHead(one.by)).length, g.record().roleChanges.filter((one) => namesHead(one.by)).length]).toEqual([3, [], [], 0, 0])
  })
})

describe("what the person approves is the plan and each ticket apart", () => {
  const SPLITS = [
    ["two tickets, or one ticket holding the second's number", { plan: PLAN, tickets: ["Build the shelf.", "Build the lamp."] }, { plan: PLAN, tickets: ["Build the shelf.\n2. Build the lamp."] }],
    ["a plan holding a ticket's heading, or a ticket holding the plan's end", { plan: "Tidy up.\n\n## Tickets\n\n1. Delete the old shelf.", tickets: ["Build the shelf."] }, { plan: "Tidy up.", tickets: ["Delete the old shelf.\n\n## Tickets\n\n1. Build the shelf."] }],
  ] as const

  for (const [named, one, other] of SPLITS)
    for (const [approved, handed] of [
      [one, other],
      [other, one],
    ] as const)
      test(`${named}: after the person approved one split, the other starts nothing and is put up for approval as itself`, async () => {
        const { g, planner: started, plan, approve, builders } = await projectGarden()
        await plan(approved.plan, approved.tickets)
        await approve()
        const answer = await plan(handed.plan, handed.tickets)
        const last = g.record().draws.filter((drawn) => drawn.on === started).at(-1)
        expect([answer, builders(), last === undefined ? null : pressIn(last.view as View)?.input]).toEqual([{ kind: "done", done: { asked: ASKED_FIRST } }, [], { what: handed.plan, items: handed.tickets }] as never)
      })
})

describe("a Builder whose start did not answer done", () => {
  const ONCE = [
    ["answers that it waits", queued("a free seat", "gate"), "its start waits for a free seat"],
    ["is refused", refused("unreachable", "the garden is full"), "the garden is full"],
  ] as const

  for (const [named, first, why] of ONCE)
    test(`a start that ${named} is not counted as started, the planner is told which did not start and why, and the next hand-in starts it`, async () => {
      const { plan, approve, builders } = await projectGardenWith(startingOnce(async () => first))
      await plan(PLAN, TICKETS)
      await approve()
      const once = await plan(PLAN, TICKETS)
      const before = builders().length
      const again = await plan(PLAN, TICKETS)
      expect([once, before, again, builders().length]).toEqual([
        done("building", `2 Builders started, each on a ticket of its own; each is reviewed when it hands its work in. 1 ticket did not start (${why}): hand the plan in again to start it.`),
        2,
        done("building", "1 Builder started, on a ticket of its own; it is reviewed when it hands its work in. 2 tickets had their Builder already."),
        3,
      ] as never)
    })
})

describe("a ticket whose start a hand-in began and never finished", () => {
  test("a start that never answered, as a restart in its middle would leave it, is made by the next hand-in at once under the same key: one Builder, and the planner is told an earlier hand-in began it", async () => {
    const { g, plan, approve, builders } = await projectGardenWith(startingOnce(() => new Promise<Answer>(() => {})))
    const shelf = [TICKETS[0]!]
    await plan(PLAN, shelf)
    await approve()
    void plan(PLAN, shelf)
    await g.settle()
    const meanwhile = await plan(PLAN, shelf)
    const later = await plan(PLAN, shelf)
    expect([meanwhile, later, builders().map((one) => one.brief)]).toEqual([
      done("building", "1 ticket whose start an earlier hand-in began has its Builder now."),
      done("building", "No Builder started. 1 ticket had its Builder already."),
      [briefOf(PLAN, TICKETS[0]!)],
    ] as never)
  })

  test("a Builder that started but was never written down is answered again by its key on the next hand-in, not started twice", async () => {
    const { g, plan, approve, builders } = await projectGarden()
    await plan(PLAN, TICKETS)
    await approve()
    g.breakOnce({ keep: "project" }, 1)
    const first = await plan(PLAN, TICKETS)
    const later = await plan(PLAN, TICKETS)
    const after = await plan(PLAN, TICKETS)
    expect([first, later, after, builders().length]).toEqual([
      done("building", buildingWords({ started: 3, had: 0, resumed: 0, failed: [] })),
      done("building", "2 tickets had their Builder already. 1 ticket whose start an earlier hand-in began has its Builder now."),
      done("building", "No Builder started. 3 tickets had their Builder already."),
      3,
    ] as never)
  })

  test("a Builder the head starts through the loop on a ticket's very brief, under its own key, is not the ticket's: the ticket starts its own", async () => {
    const { lead, plan, approve, builders } = await projectGarden()
    const shelf = [TICKETS[0]!]
    const byHand = await lead.call("review-loop.start", { brief: briefOf(PLAN, TICKETS[0]!), key: "my shelf" })
    await plan(PLAN, shelf)
    await approve()
    const answer = await plan(PLAN, shelf)
    expect([byHand.kind, answer, builders().length]).toEqual(["done", done("building", buildingWords({ started: 1, had: 0, resumed: 0, failed: [] })), 2] as never)
  })
})

describe("what a planner's ticket is claimed by", () => {
  test("the same ticket in another plan the person approved is another brief, and starts a Builder of its own", async () => {
    const { plan, approve, builders } = await projectGarden()
    await plan(PLAN, TICKETS)
    await approve()
    await plan(PLAN, TICKETS)
    const next = "The hall gets a shelf, a lamp and a hook."
    await plan(next, TICKETS)
    await approve()
    const answer = await plan(next, TICKETS)
    expect([answer, builders().map((one) => one.brief)]).toEqual([done("building", buildingWords({ started: 3, had: 0, resumed: 0, failed: [] })), [...TICKETS.map((ticket) => briefOf(PLAN, ticket)), ...TICKETS.map((ticket) => briefOf(next, ticket))]] as never)
  })

  test("a plan holding a ticket twice is refused in words, and nothing is put up", async () => {
    const { g, planner: started, plan } = await projectGarden()
    expect([kindOf(await plan(PLAN, [...TICKETS, TICKETS[0]!])), g.record().draws.filter((one) => one.on === started)]).toEqual([`invalid: ${repeatedTicket(TICKETS[0]!)}`, []])
  })
})
