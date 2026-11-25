import { describe, expect, test } from "bun:test"

import { defineRole, type Answer, type Tend, type TendyId } from "tend"
import { garden } from "tend/testing"

import { startedBy } from "../../../../packages/protocol/src/index"
import github from "../../../../toolkits/github/index"
import { answer, detailOf, head, pull, startOf, TEND } from "../../../../toolkits/github/fixtures"
import pr from "../../../../toolkits/pr/index"
import push from "../../../../toolkits/push/index"
import advisor from "../../roles/advisor"
import stepBack, { ALREADY_IN, heldWords, LOOK_MS, proposalTrouble, ROUNDS } from "./index"

const role = (id: string, tools: readonly string[]) => defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" } })

const LEAD = role("lead", [])

const FIXER = role("fixer", ["pr.take", "pr.held", "pr.view", "push.push"])

const ONE = { owner: "o", repo: "r", number: 1 }

const LINK = "https://github.com/o/r/pull/1"

const PUSH = { branch: "robin/pr-1" }

const PROPOSAL = "Each finding is a missing check on the shelf's lid.\nKeep the lid's state in one place, and the checks go away."

const changesAsked = (at: number) => ({ id: `R${at}`, author: { __typename: "User", login: "ana" }, authorAssociation: "MEMBER", state: "CHANGES_REQUESTED", body: "", commit: { oid: head(1, at) } })

const blockedAt = (commits: number) => detailOf({ ...pull(1, commits), reviews: startOf(Array.from({ length: commits }, (_, at) => changesAsked(at + 1))) }, { login: TEND })

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy")
  return tend.caller.who.tendy
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

const planted = async (carried: boolean) => {
  const g = garden({ toolkits: [stepBack, pr, github, push], roles: [LEAD, FIXER, advisor] })
  g.choose("github.token", "t0ken")
  const lead = g.wear("lead")
  if (carried) expect(g.carry(idOf(lead), "fixer", "step-back").kind).toBe("done")
  const started = startedBy(await lead.start("fixer", "Fix what the shelf's pull request owes.", "inside"))
  if (started === null) throw new Error("the lead started no fixer")
  const fixer = g.tendOf(started)
  expect((await fixer.call("pr.take", ONE)).kind).toBe("done")
  const look = async (commits: number): Promise<void> => {
    answer(g.world.http, blockedAt(commits))
    answer(g.world.http, blockedAt(commits))
    await g.advance(LOOK_MS)
    await g.acted()
  }
  const advisors = () => g.record().starts.filter((one) => one.role === "advisor")
  const advisorOf = (): Tend => g.tendOf(advisors()[0]!.tendy)
  const asks = () => g.record().asks.filter((one) => one.from === started)
  const pushes = () => g.record().pushes.length
  return { g, lead, fixer, started, look, advisors, advisorOf, asks, pushes }
}

describe("step-back, carried by the Fixers of a garden", () => {
  test("at two commits that drew a blocking review nothing starts, and the Fixer's push goes through", async () => {
    const { fixer, look, advisors, pushes } = await planted(true)
    await look(2)
    await look(2)
    expect([advisors(), (await fixer.call("push.push", PUSH)).kind, pushes()]).toEqual([[], "done", 1])
  })

  test("at three, one advisor is started inside the Fixer's own garden, holding the part whose one tool takes its proposal; later looks and a fourth round start no other", async () => {
    const { g, started, look, advisors } = await planted(true)
    await look(3)
    await look(3)
    await look(4)
    const one = advisors().map((start) => {
      const entry = g.roster.roster().entries.find((each) => each.id === start.tendy)!
      return [entry.role, entry.parent, start.place, g.holds(entry).tools.map((held) => String(held.call)).filter((call) => call.startsWith("step-back."))]
    })
    expect(one).toEqual([["advisor", started, "inside", ["step-back.propose"]]] as never)
  })

  test(`the number is the setting ${ROUNDS}: at 4, three commits start nothing and the fourth starts one advisor`, async () => {
    const { g, look, advisors } = await planted(true)
    g.choose(ROUNDS, 4)
    await look(3)
    const atThree = advisors().length
    await look(4)
    expect([atThree, advisors().length]).toEqual([0, 1])
  })

  test("the Fixer's push is refused in words while the advisor's proposal is not in, and the very same push goes through once it is, with no word from the person", async () => {
    const { fixer, look, advisorOf, pushes } = await planted(true)
    await look(3)
    const refused = await fixer.call("push.push", PUSH)
    const proposed = await advisorOf().call("step-back.propose", { proposal: PROPOSAL })
    const again = await fixer.call("push.push", PUSH)
    expect([whyOf(refused), proposed.kind, again.kind, pushes()]).toEqual([`step-back refused push.push: ${heldWords(LINK, 3)}`, "done", "done", 1])
  })

  test("the proposal is put to the person once, as the Fixer's question: here, later, or wider, with the advisor's words quoted; two proposals at once raise one, the advisor then ends, and later looks ask nothing", async () => {
    const { g, started, look, advisors, advisorOf, asks } = await planted(true)
    await look(3)
    const advising = advisorOf()
    const both = await Promise.all([advising.call("step-back.propose", { proposal: PROPOSAL }), advising.call("step-back.propose", { proposal: "Never mind." })])
    await look(4)
    await look(5)
    const name = g.roster.roster().entries.find((one) => one.id === started)!.name
    const expected = proposalTrouble(name, LINK, 3, PROPOSAL, 0)
    expect([asks().map((one) => [one.context, one.questions[0]!.options.map((option) => option.label)]), both.map(whyOf), g.record().ends.map((one) => one.tendy), advisors().length]).toEqual([
      [[expected.context, ["Here", "Later", "Wider"]]],
      ["done", ALREADY_IN],
      [advisors()[0]!.tendy],
      1,
    ])
    expect(expected.context).toContain("> Each finding is a missing check on the shelf's lid.\n> Keep the lid's state in one place")
  })

  test("an advisor whose turn ends without a proposal is reminded that it owes one", async () => {
    const { g, look, advisors } = await planted(true)
    await look(3)
    const quiet = advisors()[0]!.tendy
    g.endTurn(quiet)
    expect(g.record().mails.filter((mail) => mail.to === quiet).map((mail) => mail.body)).toEqual(["Your turn ended without a call to step-back.propose, which the work you hold owes. Call step-back.propose once that work is done."])
  })

  test("a Fixer in a garden that does not carry step-back is never refused and gets no advisor, however many commits drew a blocking review", async () => {
    const { fixer, look, advisors, pushes } = await planted(false)
    await look(3)
    await look(6)
    expect([advisors(), (await fixer.call("push.push", PUSH)).kind, pushes()]).toEqual([[], "done", 1])
  })

  test("what it keeps for a Fixer ends with that Fixer", async () => {
    const { g, started, look } = await planted(true)
    await look(3)
    const kept = (await g.keys("step-back")).length
    await g.leave(started)
    expect([kept, await g.keys("step-back")]).toEqual([1, []])
  })
})
