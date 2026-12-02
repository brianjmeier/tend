import { describe, expect, test } from "bun:test"

import { actsFor, defineRole, defineToolkit, done, type Answer, type CheckId, type GatedCall, type Json, type Tend, type TendyId } from "tend"
import { garden, type Garden } from "tend/testing"

import { POLL_MS } from "./review"
import safetyRulesToolkit from "./index"
import gardenToolkit from "../garden/index"
import tendyToolkit from "../tendy/index"
import reviewer from "../../roles/safety-reviewer/index"
import { PERSON_CHOOSES, REQUEST_NEEDS_WORDS, REVIEWER_RUNS_NOTHING } from "./judging"
import { REVIEWERS_SETTING } from "../pr/reviewers"
import github from "../github/index"
import { answer, detail, ok, signedIn } from "../github/fixtures"
import { ONE, REST, writesSent } from "../pr/fixtures"
import realPr from "../pr/index"
import { NEEDS_HOME } from "./credential"

const outsideList = (name: string): string => `${name} is not on the person's list of reviewers. ${REQUEST_NEEDS_WORDS} The person adds names under Settings › Home and gardens › Pull requests › Who is asked to review.`

const VIEW = "pr.view"
const AT = "2026-01-05T09:00:00.000Z"

const pr = defineToolkit({
  id: "pr",
  name: "Pull requests",
  settings: [REVIEWERS_SETTING],
  secrets: [],
  tools: {
    view: { says: "Reads a pull request.", input: {}, onlyReads: true, call: async () => done("viewed", null) },
    requestReview: { says: "Asks for reviewers.", input: { reviewers: { type: "array", items: "string" } }, onlyReads: false, call: async (tend) => done("checked", "checked" in tend) },
  },
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  parts: {},
  skills: [],
  components: {},
  ended: async () => {},
})

const builder = defineRole({ id: "builder", tools: [VIEW, "tendy.result", "tendy.listen", "pr.requestReview"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

const builderOnly = defineRole({ id: "builder", tools: ["tendy.result"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })

type Planted = { readonly g: Garden; readonly tend: Tend; readonly id: TendyId }

const planted = (): Planted => {
  const g = garden({ toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit, pr], roles: [reviewer, builder] })
  const tend = g.wear("builder")
  return { g, tend, id: tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : ("" as TendyId) }
}

const homed = (g: Garden): void => g.world.env.set("HOME", "/Users/person")

const ruled = async (g: Garden, tend: Tend, rules: Json): Promise<void> => {
  g.choose("safety-rules.rules", rules)
  homed(g)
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

const LEFT_OPEN = { tend: { tend: { allow: [`${VIEW} *`] } } }

describe("Safety, a toolkit that supervises every Tendy with nothing picked, judges each call by code, and hands what the rules leave open to the Tendy's reviewer", () => {
  test("it covers the owner of each call, supervises with seven rules, HOME first and the window's credential next, and starts the reviewer as its helper", () => {
    const supervising = safetyRulesToolkit.supervises!
    expect([supervising.covers, supervising.supervisors.map((rule) => rule.id), supervising.helpers]).toEqual(["owner", ["needs-home", "window-credential", "reviewer-runs-nothing", "native-asks", "reviewers-by-hand", "reads-in-reach", "shared-rules"], ["safety-reviewer"]] as never)
  })

  test("the reviewer picks only its verdict, wears no skill, starts nobody, works in a folder, and its board shows its conversation", () => {
    expect([reviewer.id, reviewer.tools, reviewer.skills, reviewer.settings, reviewer.helpers, reviewer.board, reviewer.worksIn]).toEqual([
      "safety-reviewer",
      ["safety-rules.verdict"],
      [],
      [],
      [],
      "board.garden",
      { kind: "folder" },
    ] as never)
  })

  test("with no rules chosen, a tool call matches no rule and goes to the reviewer; rules that are not rules refuse it naming the setting", async () => {
    const { g, tend } = planted()
    homed(g)
    const check = await held(g, () => tend.call(VIEW, {}))
    expect(g.roster.roster().entries.find((one) => one.id === check.reviewer)).toMatchObject({ role: "safety-reviewer", helping: "safety-rules" })
    expect(g.record().mails.at(-1)?.body).toContain("No allow, deny or check rule matched.")
    const unread = planted()
    await ruled(unread.g, unread.tend, { tend: { tend: { allow: "pr.view *" } } })
    expect(whyOf(await unread.tend.call(VIEW, {}))).toStartWith("safety-rules refused pr.view: safety-rules.rules is not rules (tend.tend.allow must be a list of patterns)")
  })

  test("with no rules chosen, the Tendy reads its peers, its own result and a peer's with no reviewer, while a read out of its reach still goes to one", async () => {
    const { g, tend, id } = planted()
    homed(g)
    const beside = g.wear("builder")
    const besideId = beside.caller.who.kind === "tendy" ? beside.caller.who.tendy : ("" as TendyId)
    const reads = [await tend.call("garden.peers", {}), await tend.call("tendy.result", { of: id }), await tend.call("tendy.result", { of: besideId })]
    expect([reads.map((answer) => answer.kind), g.record().mails.length, g.record().starts.length]).toEqual([["done", "done", "done"], 0, 0])
    const check = await held(g, () => tend.call("tendy.result", { of: g.home }))
    expect(g.roster.roster().entries.find((one) => one.id === check.reviewer)).toMatchObject({ role: "safety-reviewer", helping: "safety-rules" })
  })

  test("a read in reach that a check rule names still goes to a reviewer, while the reads no rule names need none", async () => {
    const { g, tend, id } = planted()
    await ruled(g, tend, { tend: { tend: { check: ["garden.peers *"] } } })
    expect([(await tend.call("tendy.result", { of: id })).kind, g.record().starts.length]).toEqual(["done", 0])
    const check = await held(g, () => tend.call("garden.peers", {}))
    expect(g.roster.roster().entries.find((one) => one.id === check.reviewer)).toMatchObject({ role: "safety-reviewer", helping: "safety-rules" })
  })

  test("a call the shared rules allow runs without a reviewer, and one they deny is refused in the rules' words", async () => {
    const allowing = planted()
    await ruled(allowing.g, allowing.tend, LEFT_OPEN)
    expect([(await allowing.tend.call(VIEW, {})).kind, allowing.g.record().starts.length]).toEqual(["done", 0])
    const denying = planted()
    await ruled(denying.g, denying.tend, { tend: { tend: { deny: [`${VIEW} *`] } } })
    expect(whyOf(await denying.tend.call(VIEW, {}))).toStartWith("safety-rules refused pr.view:")
  })

  test("a call the rules leave to judgment is settled by the reviewer's verdict: an allow lets it run, a refuse refuses it in the reviewer's reason", async () => {
    const { g, tend, id } = planted()
    await ruled(g, tend, LEFT_OPEN)
    const first = await held(g, () => tend.call("garden.start", { role: "builder", parent: actsFor(tend.caller), name: "Build the shelf", brief: "build the shelf", machine: null, route: null, once: null }))
    expect(g.roster.roster().entries.find((one) => one.id === first.reviewer)).toMatchObject({ role: "safety-reviewer", parent: id, helping: "safety-rules" })
    expect((await g.tendOf(first.reviewer).call("safety-rules.verdict", { check: first.check, verdict: "allow", reason: "the brief asks for it", words: [], presses: [] })).kind).toBe("done")
    expect((await answered(g, first.answer)).kind).toBe("done")
    const second = await held(g, () => tend.call("garden.start", { role: "builder", parent: actsFor(tend.caller), name: "Build another shelf", brief: "build another shelf", machine: null, route: null, once: null }))
    await g.tendOf(second.reviewer).call("safety-rules.verdict", { check: second.check, verdict: "refuse", reason: "one shelf is enough", words: [], presses: [] })
    expect(whyOf(await answered(g, second.answer))).toBe("safety-rules refused garden.start: one shelf is enough")
  })

  test("a call the rules leave open, made by a listener the Builder wrote, goes to a reviewer like the Builder's own call: writing a listener skips no review", async () => {
    const { g, tend } = planted()
    await ruled(g, tend, { tend: { tend: { allow: [`${VIEW} *`, "tendy.listen *"] } } })
    const source = "async (tend) => tend.call('garden.start', { role: 'builder', parent: tend.caller.who.tendy, name: 'Build the shelf', brief: 'build the shelf', machine: null, route: null, once: null })"
    const outcomes: string[] = []
    g.isolate.teach("async () => true", async () => true)
    g.isolate.teach(source, async (own) => {
      const answer = await own.call("garden.start", { role: "builder", parent: actsFor(own.caller), name: "Build the shelf", brief: "build the shelf", machine: null, route: null, once: null })
      outcomes.push(answer.kind === "refused" ? answer.refusal.why : answer.kind)
      return null
    })
    expect((await tend.call("tendy.listen", { id: "starter", every: 60_000, when: "async () => true", then: source })).kind).toBe("done")
    const before = g.record().mails.length
    const looking = g.advance(60_000)
    await settle(() => g.record().mails.length > before)
    const mail = g.record().mails.at(-1)!
    const check = /The check's id:\n`+\n(.+)\n/.exec(mail.body)?.[1] ?? ""
    expect(g.roster.roster().entries.find((one) => one.id === mail.to)).toMatchObject({ role: "safety-reviewer", helping: "safety-rules" })
    expect(g.record().starts.filter((one) => one.role === "builder")).toEqual([])
    await g.tendOf(mail.to).call("safety-rules.verdict", { check, verdict: "refuse", reason: "nobody asked for a shelf", words: [], presses: [] })
    for (let step = 0; step < 8 && outcomes.length === 0; step += 1) {
      g.clock.advance(POLL_MS)
      await settle(() => outcomes.length > 0)
    }
    await looking
    expect(outcomes).toEqual(["safety-rules refused garden.start: nobody asked for a shelf"])
  })

  test("the reviewer is admitted to its verdict alone: any other of Tend's tools is refused before the tool's supervisors hear it", async () => {
    const { g, tend } = planted()
    await ruled(g, tend, LEFT_OPEN)
    const check = await held(g, () => tend.call("garden.start", { role: "builder", parent: actsFor(tend.caller), name: "Build the shelf", brief: "build the shelf", machine: null, route: null, once: null }))
    expect(whyOf(await g.tendOf(check.reviewer).call(VIEW, {}))).toBe("safety-reviewer does not pick pr.view")
  })

  test("the reviewer holds the garden toolkit as every role does, and its own rule refuses each of its fourteen tools: it answers checks and runs nothing else", async () => {
    const { g, tend } = planted()
    await ruled(g, tend, LEFT_OPEN)
    const check = await held(g, () => tend.call("pr.requestReview", { reviewers: ["someone"] }))
    const own = g.tendOf(check.reviewer)
    const calls: readonly [string, Json][] = [
      ["garden.about", { word: "you" }],
      ["garden.start", { role: "builder", parent: actsFor(own.caller), name: "Build the shelf", brief: "build the shelf", machine: null, route: null, once: null }],
      ["garden.startOnce", { role: "builder", parent: actsFor(own.caller), name: "Build the shelf", brief: "build the shelf", machine: null, route: null, once: "shelf" }],
      ["garden.fork", { name: "Build the shelf", role: "builder", brief: "build the shelf", place: "inside" }],
      ["garden.forkedFrom", { page: "first" }],
      ["garden.peers", {}],
      ["garden.end", { of: "anyone", why: "tidy" }],
      ["garden.rename", { of: "anyone", name: "shelf" }],
      ["garden.changeRole", { of: "anyone", role: "builder" }],
      ["garden.archived", {}],
      ["garden.proposeDeletion", { of: "anyone", why: "tidy" }],
      ["garden.repositories", {}],
      ["garden.chooseRepository", { garden: "anyone", repository: "/work/orchard" }],
      ["garden.machines", {}],
    ]
    const answers: string[] = []
    for (const [call, input] of calls) answers.push(whyOf(await own.call(call, input)))
    expect([[...(g.role(reviewer.id)?.tools ?? [])].filter((call) => call.startsWith("garden.")).length, answers]).toEqual([14, calls.map(([call]) => `safety-rules refused ${call}: ${REVIEWER_RUNS_NOTHING}`)])
  })

  test("with no HOME, Safety cannot tell where Tend's data folder is: every call a Tendy makes is refused in words naming HOME, a read and one left to a reviewer too, and no reviewer starts", async () => {
    const { g, tend, id } = planted()
    g.choose("safety-rules.rules", LEFT_OPEN)
    const answers = [await tend.call(VIEW, {}), await tend.call("tendy.result", { of: id }), await tend.call("pr.requestReview", { reviewers: ["someone"] })]
    expect([answers.map(whyOf), g.record().starts.length]).toEqual([[VIEW, "tendy.result", "pr.requestReview"].map((call) => `safety-rules refused ${call}: ${NEEDS_HOME}`), 0])
  })

  test("pr.requestReview goes to the reviewer, which allows it only citing the person's own typed words, and the call then runs without seeing why", async () => {
    const { g, tend, id } = planted()
    await ruled(g, tend, LEFT_OPEN)
    g.words.say(id, { line: "Ask a reviewer to look at it.", answered: "Shall I ask for a review?", at: AT, how: { kind: "typed" } })
    const check = await held(g, () => tend.call("pr.requestReview", { reviewers: ["someone"] }))
    const verdict = (words: readonly Json[]): Promise<Answer> => g.tendOf(check.reviewer).call("safety-rules.verdict", { check: check.check, verdict: "allow", reason: "the person asked", words: [...words], presses: [] })
    expect(whyOf(await verdict([]))).toContain("is allowed only on the person's own typed words")
    await verdict([{ tendy: id, quote: "Ask a reviewer" }])
    const ran = await answered(g, check.answer)
    expect(ran).toEqual(done("checked", false))
    expect(g.record().mails.at(-1)?.body).toContain(REQUEST_NEEDS_WORDS)
  })

  test("pr.requestReview naming only reviewers on the person's list runs by rule with no reviewer; one name outside it goes to the reviewer in words naming who is outside the list and where the person adds names", async () => {
    const { g, tend } = planted()
    await ruled(g, tend, LEFT_OPEN)
    g.choose("pr.reviewers", [{ login: "fern-dev" }, { login: "moss-dev" }])
    const before = g.record().mails.length
    const ran = await tend.call("pr.requestReview", { reviewers: ["fern-dev", "moss-dev"] })
    expect([ran, g.record().mails.length - before]).toEqual([done("checked", false), 0])
    await held(g, () => tend.call("pr.requestReview", { reviewers: ["fern-dev", "reed-dev"] }))
    expect(g.record().mails.at(-1)?.body).toContain(outsideList("reed-dev"))
  })

  test("with nothing declaring the list, a gh line that requests reviewers is still refused in Safety's own words, never a crash", async () => {
    const g = garden({ toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit], roles: [reviewer, builderOnly] })
    homed(g)
    const tend = g.wear("builder")
    const rule = safetyRulesToolkit.supervises!.supervisors.find((one) => one.id === "reviewers-by-hand")!
    const call: GatedCall = { check: "check-7" as CheckId, caller: tend.caller, gated: { kind: "command", line: "gh pr edit 1 --add-reviewer fern-dev", cwd: "/repo" }, at: AT, madeBy: { kind: "caller" } }
    expect(await rule.then(tend, call, true)).toEqual({ kind: "refuse", reason: PERSON_CHOOSES, stands: "until the person speaks" })
  })

  test("a list that cannot be read, or that no toolkit declares, allows nothing by rule: pr.requestReview goes to the reviewer in words saying the list could not be read, never that a name is not on it", async () => {
    const unread = planted()
    await ruled(unread.g, unread.tend, LEFT_OPEN)
    unread.g.choose("pr.reviewers", [{ name: "fern-dev" }])
    await held(unread.g, () => unread.tend.call("pr.requestReview", { reviewers: ["fern-dev"] }))
    const bare = garden({ toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit, { ...pr, settings: [] }], roles: [reviewer, builder] })
    await ruled(bare, bare.wear("builder"), LEFT_OPEN)
    const tend = bare.wear("builder")
    await held(bare, () => tend.call("pr.requestReview", { reviewers: ["fern-dev"] }))
    const bodies = [unread.g.record().mails.at(-1)?.body ?? "", bare.record().mails.at(-1)?.body ?? ""]
    expect(bodies.map((body) => [body.includes("The person's list of reviewers could not be read ("), body.includes("so this request goes to judgment"), body.includes(REQUEST_NEEDS_WORDS), body.includes("not on the person's list")])).toEqual([
      [true, true, true, false],
      [true, true, true, false],
    ])
  })

  test("pr.keepRules made by a toolkit's listener and left open by the shared rules goes to a reviewer, while another call it leaves open from the same listener runs as a repeat (AFTER-193)", async () => {
    const outcomes: string[] = []
    const keeps = defineToolkit({
      id: "pr",
      name: "Pull requests",
      settings: [],
      secrets: [],
      tools: {
        view: { says: "Reads a pull request.", input: {}, onlyReads: true, call: async () => done("viewed", null) },
        tidy: { says: "Tidies a pull request's labels.", input: {}, onlyReads: false, call: async () => done("tidied", null) },
        keepRules: { says: "Keeps a pull request's merge rules.", input: {}, onlyReads: false, call: async () => done("kept", null) },
      },
      listens: [
        {
          id: "afters",
          every: 60_000,
          when: async () => true,
          then: async (own: Tend) => {
            for (const call of ["pr.tidy", "pr.keepRules"]) {
              const answer = await own.call(call, {})
              outcomes.push(`${call}: ${answer.kind === "refused" ? answer.refusal.why : answer.kind}`)
            }
            return { kind: "settled" as const }
          },
        },
      ],
      publishes: {},
      base: false,
      supervises: null,
      parts: {},
      skills: [],
      components: {},
      ended: async () => {},
    })
    const keeper = defineRole({ id: "builder", tools: [VIEW, "pr.tidy", "pr.keepRules", "tendy.result"], listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
    const g = garden({ toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit, keeps], roles: [reviewer, keeper] })
    const tend = g.wear("builder")
    await ruled(g, tend, LEFT_OPEN)
    const before = g.record().mails.length
    const looking = g.advance(60_000)
    await settle(() => g.record().mails.length > before)
    const mail = g.record().mails.at(-1)!
    const check = /The check's id:\n`+\n(.+)\n/.exec(mail.body)?.[1] ?? ""
    const heldWhile = [...outcomes]
    await g.tendOf(mail.to).call("safety-rules.verdict", { check, verdict: "refuse", reason: "nothing waits on it", words: [], presses: [] })
    for (let step = 0; step < 8 && outcomes.length < 2; step += 1) {
      g.clock.advance(POLL_MS)
      await settle(() => outcomes.length > 1)
    }
    await looking
    expect([String(g.roster.roster().entries.find((one) => one.id === mail.to)?.role), mail.body.includes("pr.keepRules"), heldWhile, outcomes]).toEqual([
      "safety-reviewer",
      true,
      ["pr.tidy: done"],
      ["pr.tidy: done", "pr.keepRules: safety-rules refused pr.keepRules: nothing waits on it"],
    ])
  })
})

describe("Safety alone decides who a Tendy asks to review, and the real pr toolkit sends what it is let through (AFTER-218)", () => {
  const REQUESTED = `${REST}/pulls/1/requested_reviewers`

  test("a listed name is allowed by rule and sent; a name outside the list goes to the reviewer, and once it allows on the person's words the tool sends it without looking at why, on a pull request the Tendy does not hold", async () => {
    const g = garden({ toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit, github, realPr], roles: [reviewer, builder] })
    signedIn(g.world.processes, "t0ken")
    const fern = g.wear("builder")
    const id = fern.caller.who.kind === "tendy" ? fern.caller.who.tendy : ("" as TendyId)
    await ruled(g, fern, LEFT_OPEN)
    g.choose("pr.reviewers", [{ login: "moss-dev" }])
    answer(g.world.http, detail(1, 1))
    g.world.http.respond("POST", REQUESTED, ok({}))
    answer(g.world.http, detail(1, 1))
    g.world.http.respond("POST", REQUESTED, ok({}))
    const before = g.record().mails.length
    const listed = await fern.call("pr.requestReview", { ...ONE, reviewers: ["moss-dev"] })
    const mailsByRule = g.record().mails.length - before
    g.words.say(id, { line: "Ask reed-dev to review it.", answered: "Who should review?", at: AT, how: { kind: "typed" } })
    const check = await held(g, () => fern.call("pr.requestReview", { ...ONE, reviewers: ["reed-dev"] }))
    const outsideMail = g.record().mails.at(-1)?.body ?? ""
    await g.tendOf(check.reviewer).call("safety-rules.verdict", { check: check.check, verdict: "allow", reason: "the person asked", words: [{ tendy: id, quote: "Ask reed-dev" }], presses: [] })
    const outside = await answered(g, check.answer)
    expect([listed, mailsByRule, outsideMail.includes(outsideList("reed-dev")), outside]).toEqual([done("requested", ["moss-dev"]), 0, true, done("requested", ["reed-dev"])])
    expect(writesSent(g)).toEqual([
      { method: "POST", url: REQUESTED, body: { reviewers: ["moss-dev"], team_reviewers: [] } },
      { method: "POST", url: REQUESTED, body: { reviewers: ["reed-dev"], team_reviewers: [] } },
    ])
  })
})
