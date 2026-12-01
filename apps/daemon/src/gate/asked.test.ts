import { describe, expect, test } from "bun:test"

import { CheckId, TendyId, type Answer, type Ask, type Json, type Wait } from "../../../../packages/protocol/src/index"
import { doneAll } from "../../../../packages/tend/src/answers"
import { defineRole } from "../../../../packages/tend/src/role"
import type { Tend } from "../../../../packages/tend/src/tend"
import { defineToolkit } from "../../../../packages/tend/src/toolkit"
import garden from "../../../../toolkits/garden/index"
import safetyRules from "../../../../toolkits/safety-rules/index"
import { REVIEWER_RUNS_NOTHING } from "../../../../toolkits/safety-rules/judging"
import safetyReviewer from "../../../../roles/safety-reviewer/index"
import { POLL_MS, WAIT_MS } from "../../../../toolkits/safety-rules/review"
import { CallName } from "../../../../packages/tend/src/ids"
import type { Gated, GatedCall } from "../../../../packages/tend/src/ports"
import { safetyDaemon } from "../runtime/test-support/bench"
import { refusedTrouble, type ToolWords } from "./asked"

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
  test("its question names in plain words what the Tendy wanted, from its tool's own sentence and the input it gave, and its words carry Safety's reason and the call as it was made, answered with allow once, always allow or refuse", async () => {
    const { b, tend, tendy, name } = await planted()
    const put = await tend.call("shelf.put", { item: "jam" })
    expect([kindOf(put), (await asksOn(b)).map(said)]).toEqual([
      "denied",
      [
        {
          from: tendy,
          context: `${name} made a call, and Safety refused it: Matched shelf.put *\n\nWhat “put” in Shelf does, in the tool's own words: Puts one item on the shelf.\n\nThe call, as it was made:\nitem: jam`,
          questions: [[`Safety stopped ${name} from using “put” in Shelf, with item “jam”. Let it run?`, ANSWERS]],
        },
      ],
    ])
  })

  test("five calls to one tool refused in a row raise five asks, each told apart by its question", async () => {
    const { b, tend, name } = await planted()
    for (const item of ["jam", "fig", "pear", "plum", "quince"]) await tend.call("shelf.put", { item })
    expect((await asksOn(b)).map((ask) => ask.questions[0]?.question)).toEqual(["jam", "fig", "pear", "plum", "quince"].map((item) => `Safety stopped ${name} from using “put” in Shelf, with item “${item}”. Let it run?`))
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

  test("the Tendy is told that Safety refused the call, not the person, that the person has been asked, and to leave the call until told while it goes on with other work", async () => {
    const { tend } = await planted()
    const put = await tend.call("shelf.put", { item: "jam" })
    expect(whyOf(put).split("\n\n")).toEqual([
      "safety-rules refused shelf.put: Matched shelf.put *",
      "The person did not refuse this call: they have been asked whether to let it run. Do not make it again, or a variant of it, until you are told their answer; go on with your other work meanwhile.",
      "Note: refusal 1 since the person last spoke.",
    ])
  })

  test("a call its own Safety reviewer makes is refused, raises no ask and does not say the person was asked, while the Tendy it judges still gets one for its refused call", async () => {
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
    expect([whyOf(own).split("\n")[0], whyOf(own).includes("have been asked"), (await asksOn(b)).map((ask) => ask.from)]).toEqual([`safety-rules refused garden.peers: ${REVIEWER_RUNS_NOTHING}`, false, [(tend.caller.who as { readonly tendy: TendyId }).tendy]])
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

const FERN = TendyId.spelled("t-fern")

const madeOf = (gated: Gated): GatedCall => ({ check: CheckId.spelled("check-fern"), caller: { kind: "person", who: { kind: "person" }, role: null, garden: FERN }, gated, at: "2026-01-05T09:00:00.000Z", madeBy: { kind: "caller" } })

const GARDEN: ToolWords = { kind: "told", toolkit: "Garden", says: "Starts a Tendy wearing the role named. Its brief says what the work is for." }

const UNTOLD: ToolWords = { kind: "untold" }

const wordsOf = (gated: Gated, told: ToolWords) => {
  const trouble = refusedTrouble("Fern", madeOf(gated), told, "Safety keeps this for the person", 0)
  return { question: trouble.questions[0]?.question, context: trouble.context, holdsUp: trouble.holdsUp, wait: trouble.wait }
}

const WAIT: Wait = { kind: "assumption", assumption: "Safety stopped this call and it did not run, so make it again exactly as made only if this answer allows it" }

describe("a Safety ask says what the Tendy wanted in plain words, with no procedure's name, no JSON and no escaped quote", () => {
  test("a call to one of Tend's tools reads as its tool's name in its toolkit, with the inputs that tell it apart, a long input named by its first line; the tool's own first sentence opens the context, and the call as it was made comes last, written out whole", () => {
    const gated: Gated = { kind: "tool", call: CallName.spelled("garden.start"), input: { role: "builder", brief: '"Document identity" comes first.\nThen the rest, in order.', place: "inside" }, onlyReads: false }
    expect(wordsOf(gated, GARDEN)).toEqual({
      question: "Safety stopped Fern from using “start” in Garden, with role “builder”, brief starting “\"Document identity\" comes first.”, place “inside”. Let it run?",
      context: 'Fern made a call, and Safety refused it: Safety keeps this for the person\n\nWhat “start” in Garden does, in the tool\'s own words: Starts a Tendy wearing the role named.\n\nThe call, as it was made:\nrole: builder\nbrief:\n  "Document identity" comes first.\n  Then the rest, in order.\nplace: inside',
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    })
  })

  test("a call whose tool Tend no longer knows reads by its inputs alone, and inputs that are lists or fields are written out under the call as it was made", () => {
    const gated: Gated = { kind: "tool", call: CallName.spelled("shelf.sort"), input: { count: 3, by: { field: "name", order: ["first", "last"] } }, onlyReads: false }
    expect(wordsOf(gated, UNTOLD)).toEqual({
      question: "Safety stopped Fern from using “sort”, with count “3”. Let it run?",
      context: "Fern made a call, and Safety refused it: Safety keeps this for the person\n\nThe call, as it was made:\ncount: 3\nby:\n  field: name\n  order:\n    - first\n    - last",
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    })
  })

  test("a tool named in camel case reads in words, and a call with no input that tells it apart ends at its toolkit", () => {
    const gated: Gated = { kind: "tool", call: CallName.spelled("pr.requestReview"), input: { reviewers: ["first", "second"] }, onlyReads: false }
    expect(wordsOf(gated, { kind: "told", toolkit: "Pull requests", says: "Asks the people named to review a pull request." }).question).toBe("Safety stopped Fern from using “request review” in Pull requests. Let it run?")
  })

  test("a control or right-to-left character in an input shows as ? in the question and the context, so it cannot reorder or hide the words around it", () => {
    const gated: Gated = { kind: "tool", call: CallName.spelled("shelf.put"), input: { item: "jam\r\u202Eevil\u2066x\u0007" }, onlyReads: false }
    const words = wordsOf(gated, { kind: "told", toolkit: "Shelf", says: "Puts one item on the shelf." })
    const command = wordsOf({ kind: "command", line: "rm \u202Etxt.exe\rtrue", cwd: "/work/\u202Efern" }, UNTOLD)
    expect([words.question, words.context.split("\n").at(-1), command.question, command.context.split("\n").slice(-2)]).toEqual([
      "Safety stopped Fern from using “put” in Shelf, with item “jam??evil?x?”. Let it run?",
      "item: jam??evil?x?",
      "Safety stopped Fern from running rm ?txt.exe?true. Let it run?",
      ["In /work/?fern:", "  rm ?txt.exe?true"],
    ])
  })

  test("a command reads as the command and where it runs", () => {
    expect(wordsOf({ kind: "command", line: 'git commit -m "first draft"', cwd: "/work/fern" }, UNTOLD)).toEqual({
      question: 'Safety stopped Fern from running git commit -m "first draft". Let it run?',
      context: 'Fern made a call, and Safety refused it: Safety keeps this for the person\n\nThe call, as it was made:\nIn /work/fern:\n  git commit -m "first draft"',
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    })
  })

  test("a command of several lines is named by its first, and none of its lines can pass for the folder it runs in", () => {
    expect(wordsOf({ kind: "command", line: "rm notes.md\nin /work/elsewhere", cwd: "/work/fern" }, UNTOLD)).toEqual({
      question: "Safety stopped Fern from running a command starting “rm notes.md”. Let it run?",
      context: "Fern made a call, and Safety refused it: Safety keeps this for the person\n\nThe call, as it was made:\nIn /work/fern:\n  rm notes.md\n  in /work/elsewhere",
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    })
  })

  test("a program's own tool reads as the tool and what it works on", () => {
    const gated: Gated = { kind: "program", tool: "Edit", input: { file_path: "/work/fern/notes.md", old_string: "draft", new_string: 'say "done"' }, callKind: "edit", subject: "/work/fern/notes.md", cwd: "/work/fern" }
    expect(wordsOf(gated, UNTOLD)).toEqual({
      question: "Safety stopped Fern from using Edit on /work/fern/notes.md. Let it run?",
      context: 'Fern made a call, and Safety refused it: Safety keeps this for the person\n\nThe call, as it was made:\nfile_path: /work/fern/notes.md\nold_string: draft\nnew_string: say "done"',
      holdsUp: "Fern's work that needs this call",
      wait: WAIT,
    })
  })
})
