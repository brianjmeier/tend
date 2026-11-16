import { afterEach, describe, expect, test } from "bun:test"

import { RoleId, TendyId, type Answer, type Hand, type Json, type ProcedureName, type TendyStart } from "../../../../packages/protocol/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import { done, refused } from "../../../../packages/tend/src/answers"
import { FAKE_START, fakeWorld, manualClock, seededRandom, seqIds } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { parseRemote, type Remote } from "../../../../packages/repo/src/index"
import { link, mintLinkCredential, serveLink, type Link } from "../link/index"
import type { Handler } from "../serve/index"
import { openWriter, type Writer } from "../state/index"
import { farServed } from "./far"
import { byHost, FAR_END, FAR_START, overLink, TENDY_VERBS, type FromHome, type Host, type Prepared, type Router, type Verbs } from "./forward"
import { placedOn, type Placed, type PlacedTendy } from "./placed"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const NEAR = TendyId.spelled("t-near")
const FAR = TendyId.spelled("t-far")
const GONE = TendyId.spelled("t-gone")
const STARTED = TendyId.spelled("t-started")
const reported: string[] = []
const report = (what: string, error: unknown): void => { reported.push(`${what}: ${error instanceof Error ? error.message : String(error)}`) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

type Heard = { readonly on: string; readonly verb: string; readonly by: Hand; readonly sent: Json | null }

const verbsHeard = (on: string, heard: Heard[], refusing: readonly string[]): Verbs => {
  const said = (verb: string) => async (_input: unknown, by: Hand) => {
    heard.push({ on, verb, by, sent: null })
    return { kind: "read", answer: refusing.includes(verb) ? refused("denied", `${on} refuses ${verb}`) : done(verb, on) } as const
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

type Bench = { readonly heard: Heard[]; readonly kept: Kept[]; readonly router: Router; readonly handlers: ReadonlyMap<ProcedureName, Handler>; readonly link: Link; readonly pipe: ReturnType<typeof fakePipe>; readonly life: AbortController; readonly placed: Placed; failNoting(): void }

const START: TendyStart = { role: RoleId.spelled("builder"), parent: NEAR, brief: "", machine: devbox }

const PERSON: Hand = { kind: "person" }

const STARTER: Hand = { kind: "tendy", tendy: FAR }

const SHELF = parseRemote("ssh://git.example/shelf.git") as Remote

type Setup = { readonly prepared: Prepared; readonly before: (pipe: ReturnType<typeof fakePipe>) => void; readonly unreadable: boolean; readonly refusing: readonly string[]; readonly starting: Promise<void>; readonly startedAs: (tendy: TendyId) => Answer; readonly own: (tendy: TendyId) => string | null }

const AS_IS: Setup = { prepared: { kind: "ready", place: { kind: "folder" } }, before: () => {}, unreadable: false, refusing: [], starting: Promise.resolve(), startedAs: (tendy) => done("started", tendy), own: () => null }

const SAFETY = RoleId.spelled("safety")
const WATCH = RoleId.spelled("watch")

const supervisedBy = (role: RoleId): readonly RoleId[] => (String(role) === "fixer" ? [WATCH] : [SAFETY])

const failingWriter = async (): Promise<{ readonly writer: Writer; fail(): void }> => {
  const opened = await openWriter(fakeWorld(FAKE_START).world, "/home/state", "the forward test", [])
  if (opened.kind !== "opened") throw new Error(opened.kind)
  let failing = false
  return {
    writer: {
      ...opened.writer,
      commit: async (change) => {
        if (!failing) return opened.writer.commit(change)
        failing = false
        throw new Error("the disk is full")
      },
    },
    fail: () => { failing = true },
  }
}

const UNREAD: Json = { kind: "started" }

const bench = async (setup: Setup = AS_IS): Promise<Bench> => {
  const clock = manualClock(FAKE_START)
  const credential = mintLinkCredential({ random: seededRandom(9n) })
  const pipe = fakePipe()
  setup.before(pipe)
  const life = new AbortController()
  const heard: Heard[] = []
  const kept: Kept[] = []
  const fromHome: FromHome = {
    startFromHome: async (_start, by) => {
      await setup.starting
      kept.push({ verb: FAR_START, by })
      return setup.refusing.includes(FAR_START) ? refused("invalid", "devbox refuses the start") : setup.startedAs(STARTED)
    },
    end: async (tendy, by, why) => {
      kept.push({ verb: FAR_END, by })
      return setup.refusing.includes(FAR_END) ? refused("unreachable", "devbox could not end it") : done("ended", `${tendy}: ${why}`)
    },
  }
  const served = farServed(overLink(verbsHeard(devbox, heard, setup.refusing), fromHome), async function* () {})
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
  const noting = await failingWriter()
  const placed = placedOn({ writer: noting.writer, report, touched: () => {} })
  const router = byHost({ machine: home, host: (tendy) => hosts[tendy] ?? { kind: "here" }, link: (machine) => (machine === devbox ? near : null), linked: () => [devbox], prepare: () => setup.prepared, clock, placed, own: setup.own, supervisedBy, report })
  const local = verbsHeard(home, heard, [])
  const handlers = new Map<ProcedureName, Handler>([...router.verbs(local), router.start(async (start, by) => {
    heard.push({ on: home, verb: "tendies.start", by, sent: null })
    return done("started", start.machine)
  })].map((handler) => [handler.name, handler]))
  return { heard, kept, handlers, router, link: near, pipe, life, placed, failNoting: noting.fail }
}

const run = (b: Bench, name: ProcedureName, input: unknown) => b.handlers.get(name)!.run(input, { kind: "app" }, new AbortController().signal)

describe("every verb on a Tendy runs on the machine that hosts it", () => {
  test("a verb on a Tendy here runs here, and one on a Tendy on devbox runs there, both in the person's hand", async () => {
    const b = await bench()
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
    const b = await bench()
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
    const b = await bench()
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
    const b = await bench()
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
    const b = await bench()
    await settle()
    expect(await run(b, "tendies.hosting", { tendy: FAR })).toEqual({ kind: "refused", error: "unknown", why: "no such Tendy on devbox" })
    b.life.abort()
  })

  test("a Tendy that ended on devbox reads gone without asking devbox", async () => {
    const b = await bench()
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
    const b = await bench()
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    const said = await run(b, "tendies.say", { tendy: FAR, words: "hi" })
    const fault = said.kind === "read" && (said.answer as Answer).kind === "refused" ? (said.answer as Extract<Answer, { kind: "refused" }>).refusal : null
    expect([fault?.kind, fault?.why]).toEqual([{ kind: "machine", fault: { id: devbox, procedure: "tendies.say", reason: { kind: "unreachable" }, waited: 0 } }, "the link to devbox is down, so tendies.say got no answer"])
    b.life.abort()
  })

  test("a read that cannot reach devbox says so in its error frame, as a machine that is down and not a Tendy that is unknown", async () => {
    const b = await bench()
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    expect(await run(b, "tendies.hosting", { tendy: FAR })).toEqual({ kind: "refused", error: "machine", why: "the link to devbox is down, so tendies.hosting got no answer" })
    b.life.abort()
  })
})

describe("tendies.start runs on the machine it names", () => {
  test("naming this machine starts here; naming devbox is forwarded there as the start and the place Home prepared, and nothing else, in the person's hand", async () => {
    const b = await bench()
    await settle()
    const here = await run(b, "tendies.start", { ...START, machine: home })
    const there = await run(b, "tendies.start", START)
    expect([here, there]).toEqual([{ kind: "read", answer: done("started", home) }, { kind: "read", answer: done("started", STARTED) }])
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind, one.sent])).toEqual([[home, "tendies.start", "person", null], [devbox, FAR_START, "person", { start: START, place: { kind: "folder" }, by: { kind: "person" } }]])
    expect(b.kept).toEqual([{ verb: FAR_START, by: { kind: "person" } }])
    b.life.abort()
  })

  test("the place Home prepared for a start on devbox arrives there unchanged", async () => {
    const b = await bench({ ...AS_IS, prepared: { kind: "ready", place: { kind: "worktree", remote: SHELF } } })
    await settle()
    await run(b, "tendies.start", START)
    expect(b.heard.map((one) => [one.on, one.verb, (one.sent as { place: Json }).place])).toEqual([[devbox, FAR_START, { kind: "worktree", remote: SHELF }]])
    b.life.abort()
  })

  test("naming a machine Home does not link is refused naming it and the closest, and what Home refuses before forwarding is not forwarded", async () => {
    const b = await bench({ ...AS_IS, prepared: { kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: "no Tendy t-near is on the roster" } } })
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
    const served = farServed(overLink(verbsHeard(devbox, heard, []), {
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
    const served = farServed(overLink(verbsHeard(devbox, [], []), { startFromHome: async () => done("started", devbox), end: async () => done("ended", devbox) }), async function* () {})
    const answer = await served.call({ kind: "person" }, "tendies.say", { tendy: 3 }, new AbortController().signal)
    expect(answer.kind === "failed" ? answer.why.startsWith("tendies.say was sent something it does not read") : answer).toBe(true)
  })
})

const whyOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : answer.kind)

const signal = (): AbortSignal => new AbortController().signal

describe("a Tendy's own start and end, for a Tendy on another machine", () => {
  test("a start under a Tendy on devbox goes there as the start, the place Home prepared and the starter's hand, and devbox starts it in that hand, not Home's", async () => {
    const b = await bench()
    await settle()
    const answer = await b.router.startAway(devbox, START, STARTER, signal())
    expect([answer, b.heard.map((one) => [one.on, one.verb, one.by.kind, one.sent]), b.kept]).toEqual([
      done("started", STARTED),
      [[devbox, FAR_START, "machine", { start: START, place: { kind: "folder" }, by: STARTER }]],
      [{ verb: FAR_START, by: STARTER }],
    ])
    b.life.abort()
  })

  test("a start Home refuses to prepare is not sent", async () => {
    const b = await bench({ ...AS_IS, prepared: { kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: "no role is called keeper" } } })
    await settle()
    const answer = await b.router.startAway(devbox, START, STARTER, signal())
    expect([whyOf(answer), b.heard, b.kept]).toEqual(["no role is called keeper", [], []])
    b.life.abort()
  })

  test("an end from a tool goes to devbox as the Tendy, the why and the hand that ends it, and devbox ends it in that hand", async () => {
    const b = await bench()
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
    const b = await bench()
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
    const b = await bench({ ...AS_IS, before: (pipe) => pipe.refuse(devbox, { kind: "signed-out" }) })
    await settle()
    const answers = [await b.router.startAway(devbox, START, STARTER, signal()), await b.router.endAway(devbox, NEAR, STARTER, "done", signal())]
    expect(answers.map(whyOf)).toEqual([`devbox is signed out, so ${FAR_START} did not reach it; sign in to devbox again`, `devbox is signed out, so ${FAR_END} did not reach it; sign in to devbox again`])
    b.life.abort()
  })

  test("an answer Home cannot read is refused naming devbox and the procedure", async () => {
    const b = await bench({ ...AS_IS, unreadable: true })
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
    const served = farServed(overLink(verbsHeard(devbox, [], []), { startFromHome: async () => done("started", devbox), end: async (_tendy, by) => { ended.push(by); return done("ended", devbox) } }), async function* () {})
    const sent = [{ tendy: NEAR, why: "done" }, { tendy: NEAR, by: STARTER }, { tendy: NEAR, why: "done", by: { kind: "role", role: "reviewer" } }]
    const answers = await Promise.all(sent.map((input) => served.call(PERSON, FAR_END, input as unknown as Json, signal())))
    expect([answers.map((answer) => answer.kind === "failed" && answer.why.startsWith(`${FAR_END} was sent something it does not read`)), ended]).toEqual([[true, true, true], []])
  })
})

const NOTED: PlacedTendy = { tendy: STARTED, machine: devbox, role: RoleId.spelled("builder"), parent: NEAR, supervisors: [SAFETY] }

const PLACED_FAR: PlacedTendy = { tendy: FAR, machine: devbox, role: RoleId.spelled("builder"), parent: NEAR, supervisors: [SAFETY] }

describe("Home notes what it placed on another machine, from what it sent", () => {
  test("a start the person sends to devbox, answered done, is noted with the id devbox answered, the machine, role and parent Home sent, and the supervisors Home's code gives that role", async () => {
    const b = await bench()
    await settle()
    const answer = await run(b, "tendies.start", START)
    expect([answer, b.placed.of(STARTED)]).toEqual([{ kind: "read", answer: done("started", STARTED) }, NOTED])
    b.life.abort()
  })

  test("a start a Tendy sends under a Tendy on devbox is noted the same way", async () => {
    const b = await bench()
    await settle()
    const answer = await b.router.startAway(devbox, { ...START, parent: FAR }, STARTER, signal())
    expect([answer, b.placed.of(STARTED)]).toEqual([done("started", STARTED), { ...NOTED, parent: FAR }])
    b.life.abort()
  })

  test("a start devbox refuses, one that never reaches devbox, and one started here note nothing", async () => {
    const refusedThere = await bench({ ...AS_IS, refusing: [FAR_START] })
    await settle()
    const refusing = await run(refusedThere, "tendies.start", START)
    const down = await bench()
    down.pipe.cut(devbox)
    down.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    const cut = await run(down, "tendies.start", START)
    const here = await run(down, "tendies.start", { ...START, machine: home })
    expect([refusing, refusedThere.placed.of(STARTED), down.placed.of(STARTED)]).toEqual([{ kind: "read", answer: refused("invalid", "devbox refuses the start") }, null, null])
    expect([(cut.kind === "read" ? (cut.answer as Answer).kind : cut.kind), here]).toEqual(["refused", { kind: "read", answer: done("started", home) }])
    refusedThere.life.abort()
    down.life.abort()
  })

  test("a change of role, a new parent and a pick for a Tendy on devbox, answered done, change the note from what Home sent; the role adds what Home's code has supervise it", async () => {
    const b = await bench()
    await settle()
    await b.placed.note(PLACED_FAR)
    const fixer = RoleId.spelled("fixer")
    await run(b, "tendies.takeRole", { tendy: FAR, role: fixer })
    const taken = b.placed.of(FAR)
    await run(b, "tendies.adopt", { tendy: FAR, parent: GONE })
    const adopted = b.placed.of(FAR)
    await run(b, "tendies.supervise", { tendy: FAR, supervisors: [] })
    expect([taken, adopted, b.placed.of(FAR)]).toEqual([
      { ...PLACED_FAR, role: fixer, supervisors: [SAFETY, WATCH] },
      { ...PLACED_FAR, role: fixer, parent: GONE, supervisors: [SAFETY, WATCH] },
      { ...PLACED_FAR, role: fixer, parent: GONE, supervisors: [] },
    ])
    b.life.abort()
  })

  test("the other verbs, and the same three on a Tendy here, change no note", async () => {
    const b = await bench()
    await settle()
    await b.placed.note(PLACED_FAR)
    await b.placed.note({ ...PLACED_FAR, tendy: NEAR, machine: home })
    await run(b, "tendies.rename", { tendy: FAR, name: "keeper" })
    await run(b, "tendies.startOver", { tendy: FAR })
    await run(b, "tendies.end", { tendy: FAR, why: "done" })
    await run(b, "tendies.takeRole", { tendy: NEAR, role: RoleId.spelled("fixer") })
    await run(b, "tendies.adopt", { tendy: NEAR, parent: FAR })
    await run(b, "tendies.supervise", { tendy: NEAR, supervisors: [] })
    expect([b.placed.of(FAR), b.placed.of(NEAR)]).toEqual([PLACED_FAR, { ...PLACED_FAR, tendy: NEAR, machine: home }])
    b.life.abort()
  })

  test("a change devbox refuses, and one that never reaches devbox, change no note", async () => {
    const b = await bench({ ...AS_IS, refusing: ["tendies.takeRole", "tendies.adopt", "tendies.supervise"] })
    await settle()
    await b.placed.note(PLACED_FAR)
    const answers = [
      await run(b, "tendies.takeRole", { tendy: FAR, role: RoleId.spelled("fixer") }),
      await run(b, "tendies.adopt", { tendy: FAR, parent: GONE }),
      await run(b, "tendies.supervise", { tendy: FAR, supervisors: [] }),
    ]
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    const cut = await run(b, "tendies.takeRole", { tendy: FAR, role: RoleId.spelled("fixer") })
    expect([answers.map((one) => (one.kind === "read" ? (one.answer as Answer).kind : one.kind)), cut.kind === "read" ? (cut.answer as Answer).kind : cut.kind, b.placed.of(FAR)]).toEqual([["refused", "refused", "refused"], "refused", PLACED_FAR])
    b.life.abort()
  })

  test("a change devbox kept that Home cannot note is answered as such, and Home judges by the note it had", async () => {
    const b = await bench()
    await settle()
    await b.placed.note(PLACED_FAR)
    const answers: string[] = []
    for (const [name, input] of [["tendies.takeRole", { tendy: FAR, role: RoleId.spelled("fixer") }], ["tendies.adopt", { tendy: FAR, parent: GONE }], ["tendies.supervise", { tendy: FAR, supervisors: [] }]] as const) {
      b.failNoting()
      const read = await run(b, name, input)
      answers.push(read.kind === "read" ? whyOf(read.answer as Answer) : read.why)
    }
    expect([answers, b.placed.of(FAR)]).toEqual([
      [
        "devbox changed this Tendy's role to fixer, and Home could not note it, so Home still judges it as builder (the disk is full)",
        "devbox gave this Tendy a new parent, and Home could not note it, so Home still judges it in the garden it had (the disk is full)",
        "devbox kept the new picks over this Tendy, and Home could not note them, so Home still judges it by the picks it had (the disk is full)",
      ],
      PLACED_FAR,
    ])
    b.life.abort()
  })

  test("a start devbox ran that Home cannot note is ended there in Tend's hand, and the answer says so naming devbox and why", async () => {
    const b = await bench()
    await settle()
    b.failNoting()
    const answer = await run(b, "tendies.start", START)
    const ended = b.heard.filter((one) => one.verb === FAR_END).map((one) => [one.by, one.sent])
    expect([answer, ended, b.placed.of(STARTED), b.router.settling(devbox, STARTED)]).toEqual([
      { kind: "read", answer: refused("unreachable", "the builder started on devbox was ended there in Tend's hand: Home could not keep its note of where it placed it (the disk is full)") },
      [[{ kind: "machine", machine: home }, { tendy: STARTED, why: "Home could not keep its note of where it placed it", by: { kind: "tend" } }]],
      null,
      true,
    ])
    b.life.abort()
  })

  test("a start Home cannot note whose end devbox refuses too is answered as left running there with no calls, and reported", async () => {
    const b = await bench({ ...AS_IS, refusing: [FAR_END] })
    await settle()
    b.failNoting()
    const answer = await run(b, "tendies.start", START)
    const words = "the builder started on devbox is left running there with no calls: Home could not keep its note of where it placed it (the disk is full), and ending it failed (devbox could not end it)"
    expect([answer, reported.splice(0)]).toEqual([{ kind: "read", answer: refused("unreachable", words) }, [words]])
    b.life.abort()
  })

  test("while a start to devbox waits on its answer, Home is settling what devbox lists, and once it is answered and noted it is not", async () => {
    const held = Promise.withResolvers<void>()
    const b = await bench({ ...AS_IS, starting: held.promise })
    await settle()
    const starting = run(b, "tendies.start", START)
    await settle()
    const during = [b.router.settling(devbox, STARTED), b.router.settling(home, STARTED)]
    held.resolve()
    await starting
    expect([during, b.router.settling(devbox, STARTED)]).toEqual([[true, false], false])
    b.life.abort()
  })
})

describe("a start devbox answers done naming a Tendy Home already holds", () => {
  const words = "devbox answered the start of a fixer naming a Tendy Home already holds, so Home takes no note of this start"

  test("one Home placed: refused in words naming devbox, the note Home had is kept as it was, and it is reported", async () => {
    const b = await bench()
    await settle()
    await run(b, "tendies.start", START)
    const again = await run(b, "tendies.start", { ...START, role: RoleId.spelled("fixer") })
    expect([again, b.placed.of(STARTED), reported.splice(0)]).toEqual([{ kind: "read", answer: refused("invalid", words) }, NOTED, [`${words}: Home placed it on devbox as a builder`]])
    b.life.abort()
  })

  test("one of Home's own: refused the same way, noted nowhere, and reported by its name", async () => {
    const b = await bench({ ...AS_IS, own: (tendy) => (tendy === STARTED ? "Sorrel" : null) })
    await settle()
    const answer = await run(b, "tendies.start", { ...START, role: RoleId.spelled("fixer") })
    expect([answer, b.placed.of(STARTED), reported.splice(0)]).toEqual([{ kind: "read", answer: refused("invalid", words) }, null, [`${words}: it is Sorrel, on local`]])
    b.life.abort()
  })
})

describe("a start devbox answers done without naming what it started", () => {
  test("is refused in the answer's words, noted nowhere, and reported naming devbox and the role", async () => {
    const b = await bench({ ...AS_IS, startedAs: () => done("begun", "yes") })
    await settle()
    const answer = await run(b, "tendies.start", START)
    expect([answer, b.placed.of(STARTED), reported.splice(0)]).toEqual([
      { kind: "read", answer: refused("invalid", "the answer did not say started: it said begun") },
      null,
      ["devbox answered the start of a builder without naming the Tendy it started, so Home keeps no note of it and refuses its calls: the answer did not say started: it said begun"],
    ])
    b.life.abort()
  })
})
