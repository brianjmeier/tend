import { describe, expect, test } from "bun:test"

import { actsFor, defineRole, type Answer, type Outcome, type Tend, type TendyId, type Toolkit } from "tend"
import { garden, type Garden } from "tend/testing"

import { startedBy } from "../../../../packages/protocol/src/index"
import fixerRole from "../../../../roles/fixer/index"
import gardenToolkit from "../../../../toolkits/garden/index"
import github from "../../../../toolkits/github/index"
import { answer, detailOf, head, pull, signedIn, startOf, TEND } from "../../../../toolkits/github/fixtures"
import messages from "../../../../toolkits/messages/index"
import pr from "../../../../toolkits/pr/index"
import push from "../../../../toolkits/push/index"
import tendyToolkit from "../../../../toolkits/tendy/index"
import advisor from "../../roles/advisor"
import stepBack, { ALREADY_IN, EMPTY_PROPOSAL, heldWords, LOOK_MS, proposalTrouble, ROUNDS } from "./index"

const role = (id: string, tools: readonly string[]) => defineRole({ id, tools, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const LEAD = role("lead", [])

const FIXER = role("fixer", ["pr.take", "pr.held", "pr.view", "push.push"])

const PUSHER = role("pusher", ["push.push"])

const ONE = { owner: "o", repo: "r", number: 1 }

const LINK = "https://github.com/o/r/pull/1"

const PUSH = { branch: "robin/pr-1" }

const PROPOSAL = "Each finding is a missing check on the shelf's lid.\nKeep the lid's state in one place, and the checks go away."

const changesAskedAt = (id: string, commit: number) => ({ id, author: { __typename: "User", login: "ana" }, authorAssociation: "MEMBER", state: "CHANGES_REQUESTED", body: "", commit: { oid: head(1, commit) } })

const reviewedAt = (commits: readonly number[]) => detailOf({ ...pull(1, Math.max(...commits)), reviews: startOf(commits.map((commit, at) => changesAskedAt(`R${at}`, commit))) }, { login: TEND })

const blockedAt = (commits: number) => reviewedAt(Array.from({ length: commits }, (_, at) => at + 1))

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy")
  return tend.caller.who.tendy
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

const HELD = `step-back refused push.push: ${heldWords(LINK, 3)}`

const DROPPING = { ...stepBack, tools: { drop: { says: "Takes the advisor's part back from the Tendy named.", input: { tendy: "string" }, onlyReads: false, call: async (tend: Tend, input: { readonly tendy: string }) => tend.takeBack(input.tendy as TendyId, "advisor") } } } as Toolkit

const plantedWith = async (fixer: typeof FIXER, kit: Toolkit, carried: boolean, reads: number) => {
  const g: Garden = garden({ toolkits: [kit, pr, github, push, gardenToolkit, tendyToolkit, messages], roles: [LEAD, fixer, PUSHER, advisor] })
  signedIn(g.world.processes, "t0ken")
  const lead = g.wear("lead")
  if (carried) expect(g.carry(idOf(lead), "fixer", "step-back").kind).toBe("done")
  const started = startedBy(await lead.start({ role: "fixer", parent: actsFor(lead.caller), name: null, brief: "Fix what the shelf's pull request owes.", machine: null, route: null, once: null }))
  if (started === null) throw new Error("the lead started no fixer")
  expect((await g.tendOf(started).call("pr.take", ONE)).kind).toBe("done")
  const lookAt = async (shown: ReturnType<typeof detailOf>): Promise<Outcome | null> => {
    for (const _ of Array.from({ length: reads })) answer(g.world.http, shown)
    await g.advance(LOOK_MS)
    const acts = await g.acted()
    return acts.filter((one) => one.listener === "look" && one.for.kind === "tendy" && one.for.tendy === started).at(-1)?.outcome ?? null
  }
  const look = (commits: number): Promise<Outcome | null> => lookAt(blockedAt(commits))
  const pushed = (): Promise<Answer> => g.tendOf(started).call("push.push", PUSH)
  const advisors = () => g.record().starts.filter((one) => one.role === "advisor")
  const entryOf = (tendy: TendyId) => g.roster.roster().entries.find((each) => each.id === tendy) ?? null
  const proposing = (tendy: TendyId): readonly string[] => {
    const entry = entryOf(tendy)
    return entry === null ? [] : g.holds(entry).tools.map((held) => String(held.call)).filter((call) => call.startsWith("step-back."))
  }
  const lastAdvisor = (): TendyId => advisors().at(-1)!.tendy
  const asks = () => g.record().asks.filter((one) => one.from === started)
  return { g, lead, started, look, lookAt, pushed, advisors, entryOf, proposing, lastAdvisor, asks }
}

const planted = (carried: boolean) => plantedWith(FIXER, stepBack, carried, 2)

describe("step-back, carried by the Fixers of a garden", () => {
  test("at two commits that drew a blocking review nothing starts, and the Fixer's push goes through", async () => {
    const { look, advisors, pushed, g } = await planted(true)
    await look(2)
    await look(2)
    expect([advisors(), (await pushed()).kind, g.record().pushes.length]).toEqual([[], "done", 1])
  })

  test("commits are counted, not reviews: three blocking reviews on two commits start nothing", async () => {
    const { lookAt, advisors } = await planted(true)
    await lookAt(reviewedAt([1, 1, 2]))
    await lookAt(reviewedAt([1, 1, 2]))
    expect(advisors()).toEqual([])
  })

  test("at three, one advisor is started inside the Fixer's own garden, holding the part whose one tool takes its proposal, and the push is held from that look; later looks and a fourth round start no other", async () => {
    const { started, look, pushed, advisors, entryOf, proposing } = await planted(true)
    await look(3)
    const atOnce = whyOf(await pushed())
    await look(3)
    await look(4)
    expect([atOnce, advisors().map((start) => [entryOf(start.tendy)?.role, entryOf(start.tendy)?.parent, start.place, proposing(start.tendy)])]).toEqual([HELD, [["advisor", started, "inside", ["step-back.propose"]]]] as never)
  })

  test(`the number is the setting ${ROUNDS}: at 4, three commits start nothing and the fourth starts one advisor`, async () => {
    const { g, look, advisors } = await planted(true)
    g.choose(ROUNDS, 4)
    await look(3)
    const atThree = advisors().length
    await look(4)
    expect([atThree, advisors().length]).toEqual([0, 1])
  })

  test("the Fixer's push is refused in words while no proposal is in; once the advisor's proposal is in and the Fixer's next look has put it to the person, the same push goes through. That the very call refused is asked again, not remembered, is the daemon's: the contract row 'a refusal that rests on what it read is weighed again on the very same call' proves it", async () => {
    const { g, look, pushed, lastAdvisor, asks } = await planted(true)
    await look(3)
    const refused = await pushed()
    const proposed = await g.tendOf(lastAdvisor()).call("step-back.propose", { proposal: PROPOSAL })
    const beforeAsked = [whyOf(await pushed()), asks().length]
    await look(3)
    expect([whyOf(refused), proposed.kind, beforeAsked, asks().length, (await pushed()).kind, g.record().pushes.length]).toEqual([HELD, "done", [HELD, 0], 1, "done", 1])
  })

  test("the proposal is put to the person once, as the Fixer's question: here, later, or wider, with the advisor's words quoted; two proposals at once keep one, the advisor then ends, and later looks ask nothing more", async () => {
    const { g, started, look, advisors, lastAdvisor, asks } = await planted(true)
    await look(3)
    const advising = g.tendOf(lastAdvisor())
    const both = await Promise.all([advising.call("step-back.propose", { proposal: PROPOSAL }), advising.call("step-back.propose", { proposal: "Never mind." })])
    await look(4)
    await look(5)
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

  test("a proposal that is empty once trimmed is refused in words, and the push stays held", async () => {
    const { g, look, pushed, lastAdvisor } = await planted(true)
    await look(3)
    const empty = await g.tendOf(lastAdvisor()).call("step-back.propose", { proposal: "  \n " })
    await look(3)
    expect([whyOf(empty), whyOf(await pushed())]).toEqual([EMPTY_PROPOSAL, HELD])
  })

  test("an advisor whose turn ends without a proposal is reminded that it owes one", async () => {
    const { g, look, lastAdvisor } = await planted(true)
    await look(3)
    const quiet = lastAdvisor()
    g.endTurn(quiet)
    expect(g.record().mails.filter((mail) => mail.to === quiet).map((mail) => mail.body)).toEqual(["Your turn ended without a call to step-back.propose, which the work you hold owes. Call step-back.propose once that work is done."])
  })

  for (const ending of ["the Fixer ends its advisor with garden.end", "the person ends the advisor"] as const)
    test(`nothing the held Fixer can call lifts the hold: when ${ending}, the push stays refused, and the next look starts exactly one new advisor holding the part`, async () => {
      const { g, started, look, pushed, advisors, entryOf, proposing } = await planted(true)
      await look(3)
      const first = advisors()[0]!.tendy
      const before = whyOf(await pushed())
      if (ending === "the Fixer ends its advisor with garden.end") expect((await g.tendOf(started).call("garden.end", { of: first, why: "done with it" })).kind).toBe("done")
      else await g.leave(first, { kind: "person" })
      const whileGone = whyOf(await pushed())
      await look(3)
      await look(3)
      const replaced = advisors().slice(1).map((start) => [entryOf(start.tendy)?.parent, proposing(start.tendy)])
      expect([before, entryOf(first), whileGone, replaced, whyOf(await pushed())]).toEqual([HELD, null, HELD, [[started, ["step-back.propose"]]], HELD] as never)
    })

  test("the hold stays through a restart, the setting raised past the count, and the Fixer changing its role", async () => {
    const { g, started, look, pushed } = await planted(true)
    await look(3)
    g.restart()
    const restarted = whyOf(await pushed())
    g.choose(ROUNDS, 10)
    const raised = whyOf(await pushed())
    expect((await g.tendOf(started).takeRole("pusher")).kind).toBe("done")
    expect([restarted, raised, whyOf(await pushed())]).toEqual([HELD, HELD, HELD])
  })

  test("a hold that fails to be kept starts no advisor and holds nothing yet; the next look keeps it, starts one advisor holding its part, and the push is held", async () => {
    const { g, look, pushed, advisors, proposing } = await planted(true)
    g.breakOnce({ keep: "step-back" }, 0)
    const lost = await look(3)
    const unkept = [lost?.kind, advisors().length, (await g.keys("step-back")).length, (await pushed()).kind]
    await look(3)
    expect([unkept, advisors().length, proposing(advisors()[0]!.tendy), whyOf(await pushed())]).toEqual([["failed", 0, 0, "done"], 1, ["step-back.propose"], HELD] as never)
  })

  test("an advisor started whose name fails to be written in the hold leaves the push held from that look; the next look writes the same advisor in, holding its part once, and starts no other", async () => {
    const { g, look, pushed, advisors, proposing, lastAdvisor } = await planted(true)
    g.breakOnce({ keep: "step-back" }, 1)
    const unfilled = await look(3)
    const atOnce = [unfilled?.kind, advisors().length, whyOf(await pushed())]
    await look(3)
    const holding = proposing(lastAdvisor())
    const proposed = await g.tendOf(lastAdvisor()).call("step-back.propose", { proposal: PROPOSAL })
    expect([atOnce, advisors().length, holding, proposed.kind, whyOf(await pushed())]).toEqual([["failed", 1, HELD], 1, ["step-back.propose"], "done", HELD] as never)
  })

  test("an advisor alive that holds its part no more is handed it again at the next look, and the push stays held; no other advisor starts", async () => {
    const { g, started, look, pushed, advisors, proposing } = await plantedWith(role("fixer", [...FIXER.tools, "step-back.drop"]), DROPPING, true, 2)
    await look(3)
    const first = advisors()[0]!.tendy
    const dropped = await g.tendOf(started).call("step-back.drop", { tendy: first })
    const bare = [dropped.kind, proposing(first), whyOf(await pushed())]
    await look(3)
    expect([bare, advisors().length, proposing(first), whyOf(await pushed())]).toEqual([["done", [], HELD], 1, ["step-back.propose"], HELD] as never)
  })

  test("the Fixer's own agent taking the advisor's key first leaves the push held, and each look answers failed in words that say the key is taken", async () => {
    const { g, started, look, pushed, advisors, proposing } = await planted(true)
    const taken = await g.tendOf(started).call("garden.startOnce", { role: "advisor", parent: started, name: "Propose nothing", brief: "Propose nothing.", machine: null, route: null, once: `advisor for ${LINK}` })
    const first = await look(3)
    const second = await look(3)
    const whyFailed = (outcome: Outcome | null): string => (outcome?.kind === "failed" ? outcome.refusal.why : String(outcome?.kind))
    expect([taken.kind, whyOf(await pushed()), advisors().length, proposing(advisors()[0]!.tendy), first?.kind, second?.kind]).toEqual(["done", HELD, 1, [], "failed", "failed"] as never)
    expect(whyFailed(first)).toStartWith(`the push of ${LINK} stays held, and its advisor did not start under the key advisor for ${LINK}: the key advisor for ${LINK} already stands for another start`)
  })

  test("a Fixer in a garden that does not carry step-back is never refused and gets no advisor, however many commits drew a blocking review", async () => {
    const { g, look, advisors, pushed } = await planted(false)
    await look(3)
    await look(6)
    expect([advisors(), (await pushed()).kind, g.record().pushes.length]).toEqual([[], "done", 1])
  })

  test("what it keeps for a Fixer ends with that Fixer", async () => {
    const { g, started, look } = await planted(true)
    await look(3)
    const kept = (await g.keys("step-back")).length
    await g.leave(started, { kind: "person" })
    expect([kept, await g.keys("step-back")]).toEqual([1, []])
  })

  test("carried by the stock Fixer, its listener runs as it and its supervisor holds that Fixer's push", async () => {
    const { look, advisors, pushed } = await plantedWith(fixerRole, stepBack, true, 12)
    await look(3)
    expect([advisors().length, whyOf(await pushed())]).toEqual([1, HELD])
  })
})
