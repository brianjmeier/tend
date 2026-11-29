import { describe, expect, test } from "bun:test"

import type { Answer, Ask, Json, TendyId } from "../../../../packages/protocol/src/index"
import { doneAll } from "../../../../packages/tend/src/answers"
import { defineRole } from "../../../../packages/tend/src/role"
import type { Tend } from "../../../../packages/tend/src/tend"
import { defineToolkit } from "../../../../packages/tend/src/toolkit"
import garden from "../../../../toolkits/garden/index"
import safetyRules from "../../../../toolkits/safety-rules/index"
import { REVIEWER_RUNS_NOTHING } from "../../../../toolkits/safety-rules/judging"
import safetyReviewer from "../../../../roles/safety-reviewer/index"
import { POLL_MS, WAIT_MS } from "../../../../toolkits/safety-rules/review"
import { safetyDaemon } from "../runtime/test-support/bench"

const SHELF = defineToolkit({
  id: "shelf",
  name: "Shelf",
  settings: [],
  secrets: [],
  tools: {
    put: { says: "Puts one item on the shelf.", input: { item: "string" }, onlyReads: false, call: async (_tend, input) => doneAll({ put: input.item }) },
    take: { says: "Takes one item off the shelf.", input: { item: "string" }, onlyReads: false, call: async (_tend, input) => doneAll({ taken: input.item }) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  components: {},
  ended: async () => {},
})

const BUILDER = defineRole({ id: "builder", tools: ["shelf.put", "shelf.take", "safety-rules.decisions"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const TIERS = { allow: [], deny: [], check: [], denyAbsolute: [] }

const RULES = { bash: TIERS, tend: { edit: TIERS, read: TIERS, mcp: TIERS, web: TIERS, other: TIERS, tend: { ...TIERS, allow: ["safety-rules.decisions *"], deny: ["shelf.put *"] } } }

const ANSWERS = ["Allow once", "Always allow", "Refuse"]

const RESTARTED = "Tend restarted since this call was refused, so it cannot be allowed from here: Refuse this ask, and the Tendy's next try will ask again."

const planted = async () => {
  const b = await safetyDaemon([safetyRules, SHELF], [BUILDER, safetyReviewer])
  b.choose("safety-rules.rules", RULES)
  b.env.set("HOME", "/Users/person")
  const tend = await b.wear("builder")
  if (tend.caller.who.kind !== "tendy") throw new Error("the bench wore no Tendy")
  const tendy: TendyId = tend.caller.who.tendy
  const name = tend.roster().entries.find((entry) => entry.id === tendy)?.name ?? ""
  return { b, tend, tendy, name }
}

const asksOn = async (b: Awaited<ReturnType<typeof planted>>["b"]): Promise<readonly Ask[]> => {
  await b.acted()
  return b.asks()
}

const unreviewed = async (b: Awaited<ReturnType<typeof planted>>["b"], tend: Tend, item: string): Promise<Answer | null> => {
  const seen: { answer: Answer | null } = { answer: null }
  void tend.call("shelf.take", { item }).then((answer) => {
    seen.answer = answer
  })
  for (let waited = 0; waited <= WAIT_MS + POLL_MS && seen.answer === null; waited += POLL_MS) await b.advance(POLL_MS)
  return seen.answer
}

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "")

const said = (ask: Ask) => ({ from: ask.from, context: ask.context, questions: ask.questions.map((one) => [one.question, one.options.map((option) => option.label)]) })

const decisionsOf = (answer: Answer): Json => (answer.kind === "done" ? (answer.done.decisions ?? null) : null)

describe("a call Safety refuses raises an ask on the Tendy it blocked", () => {
  test("its one line names the call and that Safety refused it, and its words carry the whole call and Safety's reason, answered with allow once, always allow or refuse", async () => {
    const { b, tend, tendy, name } = await planted()
    const put = await tend.call("shelf.put", { item: "jam" })
    expect([kindOf(put), (await asksOn(b)).map(said)]).toEqual([
      "denied",
      [
        {
          from: tendy,
          context: `${name} made a call, and Safety refused it: Matched shelf.put *\n\nThe call, as made: shelf.put {"item":"jam"}`,
          questions: [["Safety refused shelf.put: let it run?", ANSWERS]],
        },
      ],
    ])
  })

  test("the same call refused again while its ask waits raises no second ask, and another call raises its own", async () => {
    const { b, tend } = await planted()
    await tend.call("shelf.put", { item: "jam" })
    await tend.call("shelf.put", { item: "jam" })
    const once = (await asksOn(b)).length
    await tend.call("shelf.put", { item: "fig" })
    expect([once, (await asksOn(b)).length]).toEqual([1, 2])
  })

  test("Allow once lets that call run once more exactly as made, tells the Tendy, and the next identical call is judged again", async () => {
    const { b, tend, tendy } = await planted()
    await tend.call("shelf.put", { item: "jam" })
    const [ask] = await asksOn(b)
    const answered = await b.answer(ask!.id, "Allow once")
    const again = await tend.call("shelf.put", { item: "jam" })
    const third = await tend.call("shelf.put", { item: "jam" })
    const letter = (await b.letters(tendy)).find((one) => one.includes(ask!.id)) ?? ""
    expect([kindOf(answered), kindOf(again), kindOf(third), letter.includes("→ Allow once"), letter.includes("make it again exactly as made")]).toEqual(["done", "done", "denied", true, true])
  })

  test("Always allow keeps that exact call as the person's decision in Safety's settings, then lets it run, and it runs again after", async () => {
    const { b, tend } = await planted()
    const refused = await unreviewed(b, tend, "jam")
    const [ask] = await asksOn(b)
    const answered = await b.answer(ask!.id, "Always allow")
    const decisions = decisionsOf(await tend.call("safety-rules.decisions", {})) as readonly { readonly grants: Json; readonly role: Json }[]
    const again = [await tend.call("shelf.take", { item: "jam" }), await tend.call("shelf.take", { item: "jam" })]
    expect([refused === null ? null : kindOf(refused), kindOf(answered), decisions.map((one) => [one.grants, one.role]), again.map(kindOf), await asksOn(b)]).toEqual(["denied", "done", [[{ kind: "allow", on: "tool", pattern: 'shelf.take {"item":"jam"}' }, null]], ["done", "done"], []])
  })

  test("Always allow is refused, saying why, for a call a rule denies, since a decision does not outweigh a deny: nothing is kept and the ask still waits", async () => {
    const { b, tend } = await planted()
    await tend.call("shelf.put", { item: "jam" })
    const [ask] = await asksOn(b)
    const answered = await b.answer(ask!.id, "Always allow")
    expect([kindOf(answered), whyOf(answered), decisionsOf(await tend.call("safety-rules.decisions", {})), (await asksOn(b)).map((one) => one.id)]).toEqual(["invalid", "A decision cannot let this exact call through (Matched shelf.put *), so nothing was kept. Allow it once instead.", [], [ask!.id]])
  })

  test("Always allow is refused, saying why, when the call's words would read as a pattern: nothing is kept and the ask still waits", async () => {
    const { b, tend } = await planted()
    await tend.call("shelf.put", { item: "j*m" })
    const [ask] = await asksOn(b)
    const answered = await b.answer(ask!.id, "Always allow")
    const again = await tend.call("shelf.put", { item: "j*m" })
    expect([kindOf(answered), whyOf(answered).includes("would read as a pattern"), decisionsOf(await tend.call("safety-rules.decisions", {})), (await asksOn(b)).map((one) => one.id), kindOf(again)]).toEqual(["invalid", true, [], [ask!.id], "denied"])
  })

  test("after Tend restarts, Allow once or Always allow on an ask Safety raised before is refused, saying why, the Tendy is not told it may retry and the ask stays open, and Refuse still closes it", async () => {
    const { b, tend, tendy } = await planted()
    await tend.call("shelf.put", { item: "jam" })
    const [ask] = await asksOn(b)
    await b.restart()
    const answered = [await b.answer(ask!.id, "Allow once"), await b.answer(ask!.id, "Always allow")]
    const open = (await asksOn(b)).map((one) => one.id)
    const refused = await b.answer(ask!.id, "Refuse")
    const letters = (await b.letters(tendy)).filter((one) => one.includes(ask!.id))
    expect([answered.map(kindOf), answered.map(whyOf), open, kindOf(refused), await asksOn(b), letters.some((one) => one.includes("→ Allow once") || one.includes("→ Always allow"))]).toEqual([
      ["invalid", "invalid"],
      [RESTARTED, RESTARTED],
      [ask!.id],
      "done",
      [],
      false,
    ])
  })

  test("a call its own Safety reviewer makes is refused and raises no ask, while the Tendy it judges still gets one for its refused call", async () => {
    const b = await safetyDaemon([safetyRules, SHELF, garden], [BUILDER, safetyReviewer])
    b.choose("safety-rules.rules", RULES)
    b.env.set("HOME", "/Users/person")
    const tend = await b.wear("builder")
    const taken = { done: false }
    void tend.call("shelf.take", { item: "fig" }).then(() => {
      taken.done = true
    })
    await b.advance(POLL_MS)
    const [reviewer] = b.helpers()
    const own = await (await b.tendOf(reviewer!)).call("garden.peers", {})
    for (let waited = 0; waited <= WAIT_MS + POLL_MS && !taken.done; waited += POLL_MS) await b.advance(POLL_MS)
    expect([whyOf(own).split("\n")[0], (await asksOn(b)).map((ask) => ask.from)]).toEqual([`safety-rules refused garden.peers: ${REVIEWER_RUNS_NOTHING}`, [(tend.caller.who as { readonly tendy: TendyId }).tendy]])
  })

  test("Refuse answers the ask and leaves the refusal as it was", async () => {
    const { b, tend } = await planted()
    await tend.call("shelf.put", { item: "jam" })
    const [ask] = await asksOn(b)
    const answered = await b.answer(ask!.id, "Refuse")
    const again = await tend.call("shelf.put", { item: "jam" })
    expect([kindOf(answered), (await asksOn(b)), kindOf(again), decisionsOf(await tend.call("safety-rules.decisions", {}))]).toEqual(["done", [], "denied", []])
  })
})
