import { describe, expect, test } from "bun:test"

import { defineRole, defineTool, done, type Answer, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import { POLL_MS } from "../../tools/safety-rules/review"
import safetyRulesTool from "../../tools/safety-rules/index"
import tendyTool from "../../tools/tendy/index"
import reviewer from "../safety-reviewer/index"
import safety from "./index"
import { REQUEST_NEEDS_WORDS } from "./rules"

const RULES_AT = "/home/permissions.json"
const PEERS = "tendy.peers"
const AT = "2026-01-05T09:00:00.000Z"

const pr = defineTool({
  id: "pr",
  settings: [],
  secrets: [],
  actions: { requestReview: { says: "Asks for reviewers.", input: { reviewers: { type: "array", items: "string" } }, onlyReads: false, call: async (tend) => done("checked", tend.checked() as unknown as Json) } },
  listens: [],
  publishes: {},
  ended: async () => {},
})

const builder = defineRole({ id: "builder", tools: [PEERS, "tendy.start", "tendy.listen", "pr.requestReview"], listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], supervisedBy: [], worksIn: { kind: "folder" } })

type Planted = { readonly g: Garden; readonly tend: Tend; readonly id: TendyId }

const planted = (): Planted => {
  const g = garden({ tools: [safetyRulesTool, tendyTool, pr], roles: [safety, reviewer, builder] })
  g.supervise(g.home, "safety")
  const tend = g.wear("builder")
  return { g, tend, id: tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : ("" as TendyId) }
}

const ruled = async (g: Garden, tend: Tend, file: Json): Promise<void> => {
  g.choose("safety-rules.rulesFile", RULES_AT)
  const env = tend.world.env as unknown as { set(name: string, value: string): void }
  env.set("HOME", "/Users/person")
  await tend.world.files.writeAtomic(RULES_AT, new TextEncoder().encode(JSON.stringify(file)))
}

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : `not refused: ${answer.kind}`)

const settle = async (until: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 5_000 && !until(); turn += 1) await Promise.resolve()
}

type Held = { readonly answer: Promise<Answer>; readonly check: string; readonly reviewer: TendyId }

const held = async (g: Garden, call: () => Promise<Answer>): Promise<Held> => {
  const before = g.record().mails.length
  const answer = call()
  await settle(() => g.record().mails.length > before)
  const mail = g.record().mails.at(-1)!
  return { answer, check: /The check's id:\n`+\n(.+)\n/.exec(mail.body)?.[1] ?? "", reviewer: mail.to }
}

const answered = async (g: Garden, answer: Promise<Answer>): Promise<Answer> => {
  const seen: { done: boolean } = { done: false }
  void answer.then(() => {
    seen.done = true
  })
  for (let step = 0; step < 8 && !seen.done; step += 1) {
    g.clock.advance(POLL_MS)
    await settle(() => seen.done)
  }
  return answer
}

const LEFT_OPEN = { tend: { tend: { allow: [`${PEERS} *`] } } }

describe("Safety, picked over a garden, judges each call of its Tendies by code, and hands what the rules leave open to its reviewer", () => {
  test("it picks the safety-rules calls it judges and reviews with, supervises with four rules, wears no skill and starts the reviewer as its helper", () => {
    expect([safety.tools, safety.supervises.map((rule) => rule.id), safety.skills, safety.helpers, safety.supervisedBy, safety.template]).toEqual([
      ["safety-rules.decisions", "safety-rules.classify", "safety-rules.review"],
      ["reviewer-runs-nothing", "native-asks", "reviewers-by-hand", "shared-rules"],
      [],
      ["safety-reviewer"],
      [],
      "blank",
    ] as never)
  })

  test("the reviewer picks only its verdict, wears no skill, starts nobody, works in a folder, and its board shows its conversation", () => {
    expect([reviewer.id, reviewer.tools, reviewer.skills, reviewer.settings, reviewer.helpers, reviewer.supervisedBy, reviewer.template, reviewer.worksIn]).toEqual([
      "safety-reviewer",
      ["safety-rules.verdict"],
      [],
      [],
      [],
      [],
      "garden",
      { kind: "folder" },
    ] as never)
  })

  test("with no rules file chosen, a call is refused naming the setting", async () => {
    const { tend } = planted()
    expect(whyOf(await tend.call(PEERS, {}))).toBe("safety refused tendy.peers: set safety-rules.rulesFile in Home's settings: the shared rules file")
  })

  test("a call the shared rules allow runs without a reviewer, and one they deny is refused in the rules' words", async () => {
    const allowing = planted()
    await ruled(allowing.g, allowing.tend, LEFT_OPEN)
    expect([(await allowing.tend.call(PEERS, {})).kind, allowing.g.record().starts.length]).toEqual(["done", 0])
    const denying = planted()
    await ruled(denying.g, denying.tend, { tend: { tend: { deny: [`${PEERS} *`] } } })
    expect(whyOf(await denying.tend.call(PEERS, {}))).toStartWith("safety refused tendy.peers:")
  })

  test("a call the rules leave to judgment is settled by the reviewer's verdict: an allow lets it run, a refuse refuses it in the reviewer's reason", async () => {
    const { g, tend } = planted()
    await ruled(g, tend, LEFT_OPEN)
    const first = await held(g, () => tend.call("tendy.start", { role: "builder", brief: "build the shelf", place: "inside" }))
    expect(g.roster.roster().entries.find((one) => one.id === first.reviewer)).toMatchObject({ role: "safety-reviewer", parent: g.home, helping: "safety" })
    expect((await g.tendOf(first.reviewer).call("safety-rules.verdict", { check: first.check, verdict: "allow", reason: "the brief asks for it", words: [] })).kind).toBe("done")
    expect((await answered(g, first.answer)).kind).toBe("done")
    const second = await held(g, () => tend.call("tendy.start", { role: "builder", brief: "build another shelf", place: "inside" }))
    await g.tendOf(second.reviewer).call("safety-rules.verdict", { check: second.check, verdict: "refuse", reason: "one shelf is enough", words: [] })
    expect(whyOf(await answered(g, second.answer))).toBe("safety refused tendy.start: one shelf is enough")
  })

  test("a call the rules leave open, made by a listener the Builder wrote, goes to a reviewer like the Builder's own call: writing a listener skips no review", async () => {
    const { g, tend } = planted()
    await ruled(g, tend, { tend: { tend: { allow: [`${PEERS} *`, "tendy.listen *"] } } })
    const source = "async (tend) => tend.call('tendy.start', { role: 'builder', brief: 'build the shelf', place: 'inside' })"
    const outcomes: string[] = []
    g.isolate.teach("async () => true", async () => true)
    g.isolate.teach(source, async (own) => {
      const answer = await own.call("tendy.start", { role: "builder", brief: "build the shelf", place: "inside" })
      outcomes.push(answer.kind === "refused" ? answer.refusal.why : answer.kind)
      return null
    })
    expect((await tend.call("tendy.listen", { id: "starter", every: 60_000, when: "async () => true", then: source })).kind).toBe("done")
    const before = g.record().mails.length
    const looking = g.advance(60_000)
    await settle(() => g.record().mails.length > before)
    const mail = g.record().mails.at(-1)!
    const check = /The check's id:\n`+\n(.+)\n/.exec(mail.body)?.[1] ?? ""
    expect(g.roster.roster().entries.find((one) => one.id === mail.to)).toMatchObject({ role: "safety-reviewer", helping: "safety" })
    expect(g.record().starts.filter((one) => one.role === "builder")).toEqual([])
    await g.tendOf(mail.to).call("safety-rules.verdict", { check, verdict: "refuse", reason: "nobody asked for a shelf", words: [] })
    for (let step = 0; step < 8 && outcomes.length === 0; step += 1) {
      g.clock.advance(POLL_MS)
      await settle(() => outcomes.length > 0)
    }
    await looking
    expect(outcomes).toEqual(["safety refused tendy.start: nobody asked for a shelf"])
  })

  test("the reviewer is admitted to its verdict alone: any other of Tend's tools is refused before Safety hears it", async () => {
    const { g, tend } = planted()
    await ruled(g, tend, LEFT_OPEN)
    const check = await held(g, () => tend.call("tendy.start", { role: "builder", brief: "build the shelf", place: "inside" }))
    expect(whyOf(await g.tendOf(check.reviewer).call(PEERS, {}))).toBe("safety-reviewer does not pick tendy.peers")
  })

  test("pr.requestReview goes to the reviewer, which allows it only citing the person's own typed words, and the call runs carrying them", async () => {
    const { g, tend, id } = planted()
    await ruled(g, tend, LEFT_OPEN)
    g.words.say(id, { line: "Ask a reviewer to look at it.", answered: "Shall I ask for a review?", at: AT })
    const check = await held(g, () => tend.call("pr.requestReview", { reviewers: ["someone"] }))
    const verdict = (words: readonly Json[]): Promise<Answer> => g.tendOf(check.reviewer).call("safety-rules.verdict", { check: check.check, verdict: "allow", reason: "the person asked", words: [...words] })
    expect(whyOf(await verdict([]))).toContain("is allowed only on the person's own typed words")
    await verdict([{ tendy: id, quote: "Ask a reviewer" }])
    const ran = await answered(g, check.answer)
    expect(ran).toEqual(done("checked", [{ reason: "the person asked", by: "safety", words: { tendy: id, quote: "Ask a reviewer" } }]))
    expect(g.record().mails.at(-1)?.body).toContain(REQUEST_NEEDS_WORDS)
  })
})
