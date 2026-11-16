import { afterEach, describe, expect, test } from "bun:test"

import { RoleId, TendyId, type Answer, type Hand, type Json, type ProcedureName, type TendyStart } from "../../../../packages/protocol/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import { done } from "../../../../packages/tend/src/answers"
import { FAKE_START, manualClock, seededRandom, seqIds } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { parseRemote, type Remote } from "../../../../packages/repo/src/index"
import { link, mintLinkCredential, serveLink, type Link } from "../link/index"
import type { Handler } from "../serve/index"
import { farServed } from "./far"
import { byHost, FAR_END, FAR_START, overLink, TENDY_VERBS, type FromHome, type Host, type Prepared, type Router, type Verbs } from "./forward"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const NEAR = TendyId.spelled("t-near")
const FAR = TendyId.spelled("t-far")
const GONE = TendyId.spelled("t-gone")
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

type Heard = { readonly on: string; readonly verb: string; readonly by: Hand; readonly sent: Json | null }

const verbsHeard = (on: string, heard: Heard[]): Verbs => {
  const said = (verb: string) => async (_input: unknown, by: Hand) => {
    heard.push({ on, verb, by, sent: null })
    return { kind: "read", answer: done(verb, on) } as const
  }
  return {
    ...(Object.fromEntries(TENDY_VERBS.map((verb) => [verb, said(verb)])) as unknown as Verbs),
    "tendies.transcript": async (_input, by) => {
      heard.push({ on, verb: "tendies.transcript", by, sent: null })
      return { kind: "read", answer: { rows: [], older: null, newer: null } }
    },
    "tendies.hosting": async () => ({ kind: "refused", error: "unknown", why: `no such Tendy on ${on}` }),
  }
}

type Kept = { readonly verb: string; readonly by: Hand }

type Bench = { readonly heard: Heard[]; readonly kept: Kept[]; readonly router: Router; readonly handlers: ReadonlyMap<ProcedureName, Handler>; readonly link: Link; readonly pipe: ReturnType<typeof fakePipe>; readonly life: AbortController }

const START: TendyStart = { role: RoleId.spelled("builder"), parent: NEAR, brief: "", machine: devbox }

const PERSON: Hand = { kind: "person" }

const STARTER: Hand = { kind: "tendy", tendy: FAR }

const SHELF = parseRemote("ssh://git.example/shelf.git") as Remote

type Setup = { readonly prepared: Prepared; readonly before: (pipe: ReturnType<typeof fakePipe>) => void; readonly unreadable: boolean }

const AS_IS: Setup = { prepared: { kind: "ready", place: { kind: "folder" } }, before: () => {}, unreadable: false }

const UNREAD: Json = { kind: "started" }

const bench = (setup: Setup = AS_IS): Bench => {
  const clock = manualClock(FAKE_START)
  const credential = mintLinkCredential({ random: seededRandom(9n) })
  const pipe = fakePipe()
  setup.before(pipe)
  const life = new AbortController()
  const heard: Heard[] = []
  const kept: Kept[] = []
  const fromHome: FromHome = {
    startFromHome: async (start, by) => {
      kept.push({ verb: FAR_START, by })
      return done("started", start.machine)
    },
    end: async (tendy, by, why) => {
      kept.push({ verb: FAR_END, by })
      return done("ended", `${tendy}: ${why}`)
    },
  }
  const served = farServed(overLink(verbsHeard(devbox, heard), fromHome), async function* () {})
  const overheard: typeof served = {
    ...served,
    call: async (by, name, input, signal) => {
      if (name === FAR_START || name === FAR_END) heard.push({ on: devbox, verb: name, by, sent: input })
      if (setup.unreadable && (name === FAR_START || name === FAR_END)) return { kind: "answered", value: UNREAD }
      return served.call(by, name, input, signal)
    },
  }
  void serveLink(pipe.serve(devbox), home, credential, overheard, { clock }, report, life.signal)
  const near = link(devbox, pipe, credential, { clock, ids: seqIds() }, report, life.signal)
  const hosts: Readonly<Record<string, Host>> = { [NEAR]: { kind: "here" }, [FAR]: { kind: "away", machine: devbox }, [GONE]: { kind: "ended", machine: devbox, name: "builder 4" } }
  const router = byHost({ machine: home, host: (tendy) => hosts[tendy] ?? { kind: "here" }, link: (machine) => (machine === devbox ? near : null), linked: () => [devbox], prepare: () => setup.prepared, clock })
  const local = verbsHeard(home, heard)
  const handlers = new Map<ProcedureName, Handler>([...router.verbs(local), router.start(async (start, by) => {
    heard.push({ on: home, verb: "tendies.start", by, sent: null })
    return done("started", start.machine)
  })].map((handler) => [handler.name, handler]))
  return { heard, kept, handlers, router, link: near, pipe, life }
}

const run = (b: Bench, name: ProcedureName, input: unknown) => b.handlers.get(name)!.run(input, { kind: "app" }, new AbortController().signal)

describe("every verb on a Tendy runs on the machine that hosts it", () => {
  test("a verb on a Tendy here runs here, and one on a Tendy on devbox runs there, both in the person's hand", async () => {
    const b = bench()
    await settle()
    const here = await run(b, "tendies.say", { tendy: NEAR, words: "hi" })
    const there = await run(b, "tendies.end", { tendy: FAR, why: "done" })
    const page = await run(b, "tendies.transcript", { tendy: FAR, at: null })
    expect([here, there, page]).toEqual([
      { kind: "read", answer: { kind: "done", done: { "tendies.say": home } } },
      { kind: "read", answer: { kind: "done", done: { "tendies.end": devbox } } },
      { kind: "read", answer: { rows: [], older: null, newer: null } },
    ])
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind])).toEqual([[home, "tendies.say", "person"], [devbox, "tendies.end", "person"], [devbox, "tendies.transcript", "person"]])
    b.life.abort()
  })

  test("a rename and a start over of a Tendy on devbox run on devbox, and of a Tendy here run here, in the person's hand", async () => {
    const b = bench()
    await settle()
    const answers = [
      await run(b, "tendies.rename", { tendy: FAR, name: "keeper" }),
      await run(b, "tendies.startOver", { tendy: FAR }),
      await run(b, "tendies.rename", { tendy: NEAR, name: "keeper" }),
      await run(b, "tendies.startOver", { tendy: NEAR }),
    ]
    expect(answers).toEqual([
      { kind: "read", answer: done("tendies.rename", devbox) },
      { kind: "read", answer: done("tendies.startOver", devbox) },
      { kind: "read", answer: done("tendies.rename", home) },
      { kind: "read", answer: done("tendies.startOver", home) },
    ])
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind])).toEqual([[devbox, "tendies.rename", "person"], [devbox, "tendies.startOver", "person"], [home, "tendies.rename", "person"], [home, "tendies.startOver", "person"]])
    b.life.abort()
  })

  test("a change of role and a new parent of a Tendy on devbox run on devbox, and of a Tendy here run here, in the person's hand; of one that ended on devbox they answer gone in the answer", async () => {
    const b = bench()
    await settle()
    const fixer = RoleId.spelled("fixer")
    const answers = [
      await run(b, "tendies.takeRole", { tendy: FAR, role: fixer }),
      await run(b, "tendies.adopt", { tendy: FAR, parent: NEAR }),
      await run(b, "tendies.takeRole", { tendy: NEAR, role: fixer }),
      await run(b, "tendies.adopt", { tendy: NEAR, parent: FAR }),
      await run(b, "tendies.takeRole", { tendy: GONE, role: fixer }),
      await run(b, "tendies.adopt", { tendy: GONE, parent: NEAR }),
    ]
    const gone = { kind: "read", answer: { kind: "refused", refusal: { kind: { kind: "gone" }, why: "builder 4 has ended on devbox" } } } as const
    expect(answers).toEqual([
      { kind: "read", answer: done("tendies.takeRole", devbox) },
      { kind: "read", answer: done("tendies.adopt", devbox) },
      { kind: "read", answer: done("tendies.takeRole", home) },
      { kind: "read", answer: done("tendies.adopt", home) },
      gone,
      gone,
    ])
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind])).toEqual([[devbox, "tendies.takeRole", "person"], [devbox, "tendies.adopt", "person"], [home, "tendies.takeRole", "person"], [home, "tendies.adopt", "person"]])
    b.life.abort()
  })

  test("a rename and a start over of a Tendy that ended on devbox answer gone in the answer, and one devbox cannot be reached for answers the machine refusal", async () => {
    const b = bench()
    const gone = [await run(b, "tendies.rename", { tendy: GONE, name: "keeper" }), await run(b, "tendies.startOver", { tendy: GONE })]
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    const cut = await run(b, "tendies.startOver", { tendy: FAR })
    expect(gone).toEqual([
      { kind: "read", answer: { kind: "refused", refusal: { kind: { kind: "gone" }, why: "builder 4 has ended on devbox" } } },
      { kind: "read", answer: { kind: "refused", refusal: { kind: { kind: "gone" }, why: "builder 4 has ended on devbox" } } },
    ])
    expect(cut.kind === "read" && (cut.answer as Answer).kind === "refused" ? (cut.answer as Extract<Answer, { kind: "refused" }>).refusal.why : cut).toBe("the link to devbox is down, so tendies.startOver got no answer")
    b.life.abort()
  })

  test("a refusal devbox answers in an error frame comes back as one", async () => {
    const b = bench()
    await settle()
    expect(await run(b, "tendies.hosting", { tendy: FAR })).toEqual({ kind: "refused", error: "unknown", why: "no such Tendy on devbox" })
    b.life.abort()
  })

  test("a Tendy that ended on devbox reads gone without asking devbox", async () => {
    const b = bench()
    const said = await run(b, "tendies.say", { tendy: GONE, words: "hi" })
    const state = await run(b, "tendies.state", { tendy: GONE })
    expect([said, state, b.heard]).toEqual([
      { kind: "read", answer: { kind: "refused", refusal: { kind: { kind: "gone" }, why: "builder 4 has ended on devbox" } } },
      { kind: "refused", error: "gone", why: "builder 4 has ended on devbox" },
      [],
    ])
    b.life.abort()
  })

  test("a verb that cannot reach devbox answers the machine refusal, naming devbox and the procedure", async () => {
    const b = bench()
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    const said = await run(b, "tendies.say", { tendy: FAR, words: "hi" })
    const fault = said.kind === "read" && (said.answer as Answer).kind === "refused" ? (said.answer as Extract<Answer, { kind: "refused" }>).refusal : null
    expect([fault?.kind, fault?.why]).toEqual([{ kind: "machine", fault: { id: devbox, procedure: "tendies.say", reason: { kind: "unreachable" }, waited: 0 } }, "the link to devbox is down, so tendies.say got no answer"])
    b.life.abort()
  })

  test("a read that cannot reach devbox says so in its error frame, as a machine that is down and not a Tendy that is unknown", async () => {
    const b = bench()
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    expect(await run(b, "tendies.hosting", { tendy: FAR })).toEqual({ kind: "refused", error: "machine", why: "the link to devbox is down, so tendies.hosting got no answer" })
    b.life.abort()
  })
})

describe("tendies.start runs on the machine it names", () => {
  test("naming this machine starts here; naming devbox is forwarded there as the start and the place Home prepared, and nothing else, in the person's hand", async () => {
    const b = bench()
    await settle()
    const here = await run(b, "tendies.start", { ...START, machine: home })
    const there = await run(b, "tendies.start", START)
    expect([here, there]).toEqual([{ kind: "read", answer: done("started", home) }, { kind: "read", answer: done("started", devbox) }])
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind, one.sent])).toEqual([[home, "tendies.start", "person", null], [devbox, FAR_START, "person", { start: START, place: { kind: "folder" }, by: { kind: "person" } }]])
    expect(b.kept).toEqual([{ verb: FAR_START, by: { kind: "person" } }])
    b.life.abort()
  })

  test("the place Home prepared for a start on devbox arrives there unchanged", async () => {
    const b = bench({ ...AS_IS, prepared: { kind: "ready", place: { kind: "worktree", remote: SHELF } } })
    await settle()
    await run(b, "tendies.start", START)
    expect(b.heard.map((one) => [one.on, one.verb, (one.sent as { place: Json }).place])).toEqual([[devbox, FAR_START, { kind: "worktree", remote: SHELF }]])
    b.life.abort()
  })

  test("naming a machine Home does not link is refused naming it and the closest, and what Home refuses before forwarding is not forwarded", async () => {
    const b = bench({ ...AS_IS, prepared: { kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: "no Tendy t-near is on the roster" } } })
    await settle()
    const unlinked = await run(b, "tendies.start", { ...START, machine: "devbx" })
    const unprepared = await run(b, "tendies.start", START)
    expect([unlinked, unprepared, b.heard]).toEqual([
      { kind: "read", answer: { kind: "refused", refusal: { kind: { kind: "unknown", closest: [devbox, home] }, why: "Tend links no machine devbx, so no Tendy is started there" } } },
      { kind: "read", answer: { kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: "no Tendy t-near is on the roster" } } },
      [],
    ])
    b.life.abort()
  })
})

describe("what a machine serves of its Tendies over its link", () => {
  test("a start sent with no place, or a place that is not one, is refused and nothing starts", async () => {
    const heard: Heard[] = []
    const served = farServed(overLink(verbsHeard(devbox, heard), {
      startFromHome: async (start, by, place) => {
        heard.push({ on: devbox, verb: FAR_START, by, sent: { start, place } as unknown as Json })
        return done("started", devbox)
      },
      end: async () => done("ended", devbox),
    }), async function* () {})
    const sent = [{ start: START, by: PERSON }, { start: START, place: { kind: "worktree", remote: "" }, by: PERSON }, { start: START, place: { kind: "elsewhere" }, by: PERSON }, { start: START, place: { kind: "folder" } }, { start: START, place: { kind: "folder" }, by: { kind: "role" } }]
    const answers = await Promise.all(sent.map((input) => served.call({ kind: "person" }, FAR_START, input as unknown as Json, new AbortController().signal)))
    expect([answers.map((answer) => answer.kind === "failed" && answer.why.startsWith(`${FAR_START} was sent something it does not read`)), heard]).toEqual([[true, true, true, true, true], []])
  })

  test("an input a verb does not read is refused naming the verb", async () => {
    const served = farServed(overLink(verbsHeard(devbox, []), { startFromHome: async () => done("started", devbox), end: async () => done("ended", devbox) }), async function* () {})
    const answer = await served.call({ kind: "person" }, "tendies.say", { tendy: 3 }, new AbortController().signal)
    expect(answer.kind === "failed" ? answer.why.startsWith("tendies.say was sent something it does not read") : answer).toBe(true)
  })
})

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

const signal = (): AbortSignal => new AbortController().signal

describe("a Tendy's own start and end, for a Tendy on another machine", () => {
  test("a start under a Tendy on devbox goes there as the start, the place Home prepared and the starter's hand, and devbox starts it in that hand, not Home's", async () => {
    const b = bench()
    await settle()
    const answer = await b.router.startAway(devbox, START, STARTER, signal())
    expect([answer, b.heard.map((one) => [one.on, one.verb, one.by.kind, one.sent]), b.kept]).toEqual([
      done("started", devbox),
      [[devbox, FAR_START, "machine", { start: START, place: { kind: "folder" }, by: STARTER }]],
      [{ verb: FAR_START, by: STARTER }],
    ])
    b.life.abort()
  })

  test("a start Home refuses to prepare is not sent", async () => {
    const b = bench({ ...AS_IS, prepared: { kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: "no role is called keeper" } } })
    await settle()
    const answer = await b.router.startAway(devbox, START, STARTER, signal())
    expect([whyOf(answer), b.heard, b.kept]).toEqual(["no role is called keeper", [], []])
    b.life.abort()
  })

  test("an end from a tool goes to devbox as the Tendy, the why and the hand that ends it, and devbox ends it in that hand", async () => {
    const b = bench()
    await settle()
    const answer = await b.router.endAway(devbox, NEAR, STARTER, "the shelf is stocked", signal())
    expect([answer, b.heard.map((one) => [one.on, one.verb, one.sent]), b.kept]).toEqual([
      done("ended", `${NEAR}: the shelf is stocked`),
      [[devbox, FAR_END, { tendy: NEAR, why: "the shelf is stocked", by: STARTER }]],
      [{ verb: FAR_END, by: STARTER }],
    ])
    b.life.abort()
  })

  test("a link that is down answers the machine refusal for the start and the end, naming devbox and each procedure", async () => {
    const b = bench()
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    const started = await b.router.startAway(devbox, START, STARTER, signal())
    const ended = await b.router.endAway(devbox, NEAR, STARTER, "done", signal())
    expect([started.kind === "refused" ? started.refusal.kind : started, whyOf(started), whyOf(ended), b.kept]).toEqual([
      { kind: "machine", fault: { id: devbox, procedure: FAR_START, reason: { kind: "unreachable" }, waited: 0 } },
      `the link to devbox is down, so ${FAR_START} got no answer`,
      `the link to devbox is down, so ${FAR_END} got no answer`,
      [],
    ])
    b.life.abort()
  })

  test("a machine signed out answers so for the start and the end", async () => {
    const b = bench({ ...AS_IS, before: (pipe) => pipe.refuse(devbox, { kind: "signed-out" }) })
    await settle()
    const answers = [await b.router.startAway(devbox, START, STARTER, signal()), await b.router.endAway(devbox, NEAR, STARTER, "done", signal())]
    expect(answers.map(whyOf)).toEqual([`devbox is signed out, so ${FAR_START} did not reach it; sign in to devbox again`, `devbox is signed out, so ${FAR_END} did not reach it; sign in to devbox again`])
    b.life.abort()
  })

  test("an answer Home cannot read is refused naming devbox and the procedure", async () => {
    const b = bench({ ...AS_IS, unreadable: true })
    await settle()
    const answers = [await b.router.startAway(devbox, START, STARTER, signal()), await b.router.endAway(devbox, NEAR, STARTER, "done", signal())]
    expect(answers.map((answer) => [answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind, whyOf(answer).split(":")[0]])).toEqual([
      ["invalid", `devbox answered ${FAR_START} with something Home does not read`],
      ["invalid", `devbox answered ${FAR_END} with something Home does not read`],
    ])
    b.life.abort()
  })

  test("an end sent with no hand, no why or a hand that is not one is refused, and nothing ends", async () => {
    const ended: Hand[] = []
    const served = farServed(overLink(verbsHeard(devbox, []), { startFromHome: async () => done("started", devbox), end: async (_tendy, by) => { ended.push(by); return done("ended", devbox) } }), async function* () {})
    const sent = [{ tendy: NEAR, why: "done" }, { tendy: NEAR, by: STARTER }, { tendy: NEAR, why: "done", by: { kind: "role", role: "reviewer" } }]
    const answers = await Promise.all(sent.map((input) => served.call(PERSON, FAR_END, input as unknown as Json, signal())))
    expect([answers.map((answer) => answer.kind === "failed" && answer.why.startsWith(`${FAR_END} was sent something it does not read`)), ended]).toEqual([[true, true, true], []])
  })
})
