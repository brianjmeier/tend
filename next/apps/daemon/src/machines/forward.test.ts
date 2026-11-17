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
import type { Place as GardenPlace } from "../boards/index"
import { partKey } from "../runtime/stores"
import { byHost, FAR_END, FAR_FORGET, FAR_RESTORE, FAR_START, overLink, TENDY_VERBS, type Archive, type FromHome, type Host, type Prepared, type Router, type Verbs } from "./forward"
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

type Bench = { readonly heard: Heard[]; readonly kept: Kept[]; readonly gone: TendyId[]; failGone(): void; readonly prepared: TendyStart[]; readonly router: Router; readonly handlers: ReadonlyMap<ProcedureName, Handler>; readonly link: Link; readonly pipe: ReturnType<typeof fakePipe>; readonly life: AbortController; readonly placed: Placed; readonly writer: Writer; failNoting(): void }

const START: TendyStart = { name: null, role: RoleId.spelled("builder"), parent: NEAR, brief: "", machine: devbox }

const PERSON: Hand = { kind: "person" }

const STARTER: Hand = { kind: "tendy", tendy: FAR }

const SHELF = parseRemote("ssh://git.example/shelf.git") as Remote

type Setup = { readonly garden: (tendy: TendyId) => GardenPlace; readonly prepared: Prepared; readonly before: (pipe: ReturnType<typeof fakePipe>) => void; readonly unreadable: boolean; readonly refusing: readonly string[]; readonly starting: Promise<void>; readonly startedAs: (tendy: TendyId) => Answer; readonly own: (tendy: TendyId) => string | null }

const AS_IS: Setup = { garden: () => ({ kind: "here", name: "Lead", starter: { regions: [] } as never }), prepared: { kind: "ready", place: { kind: "folder" } }, before: () => {}, unreadable: false, refusing: [], starting: Promise.resolve(), startedAs: (tendy) => done("started", tendy), own: () => null }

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

const FROM_HOME: readonly string[] = [FAR_START, FAR_END, FAR_RESTORE, FAR_FORGET]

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
    restoreFromHome: async (tendy, by) => {
      kept.push({ verb: FAR_RESTORE, by })
      return setup.refusing.includes(FAR_RESTORE) ? refused("invalid", "devbox refuses the restore") : done("restored", tendy)
    },
    forget: async (tendy, by) => {
      kept.push({ verb: FAR_FORGET, by })
      return setup.refusing.includes(FAR_FORGET) ? refused("invalid", "devbox refuses the forget") : done("forgotten", tendy)
    },
  }
  const served = farServed(overLink(verbsHeard(devbox, heard, setup.refusing), fromHome), async function* () {})
  const overheard: typeof served = {
    ...served,
    call: async (by, name, input, signal) => {
      if (FROM_HOME.includes(name)) heard.push({ on: devbox, verb: name, by, sent: input })
      if (setup.unreadable && FROM_HOME.includes(name)) return { kind: "answered", value: UNREAD }
      return served.call(by, name, input, signal)
    },
  }
  void serveLink(pipe.serve(devbox), home, credential, overheard, { clock }, report, life.signal)
  const near = link(devbox, pipe, credential, { clock, ids: seqIds() }, report, life.signal)
  const hosts: Readonly<Record<string, Host>> = { [NEAR]: { kind: "here" }, [FAR]: { kind: "away", machine: devbox }, [GONE]: { kind: "ended", machine: devbox, name: "builder 4" } }
  const noting = await failingWriter()
  const placed = placedOn({ writer: noting.writer, report, touched: () => {} })
  const prepared: TendyStart[] = []
  const gone: TendyId[] = []
  let goneFails = false
  const endedAway = async (tendy: TendyId): Promise<void> => {
    if (goneFails) throw new Error("the disk is full")
    gone.push(tendy)
  }
  const router = byHost({ machine: home, host: (tendy) => hosts[tendy] ?? { kind: "here" }, link: (machine) => (machine === devbox ? near : null), linked: () => [devbox], prepare: (start) => { prepared.push(start); return setup.prepared }, clock, placed, own: setup.own, supervisedBy, garden: setup.garden, endedAway, report })
  const local = verbsHeard(home, heard, [])
  const archive: Archive = {
    restore: async (tendy, by) => {
      heard.push({ on: home, verb: "tendies.restore", by, sent: null })
      return done("restored", tendy)
    },
    forget: async (tendy, by) => {
      heard.push({ on: home, verb: "tendies.forget", by, sent: null })
      return done("forgotten", tendy)
    },
  }
  const handlers = new Map<ProcedureName, Handler>([...router.verbs(local), ...router.archive(archive), router.start(async (start, by) => {
    heard.push({ on: home, verb: "tendies.start", by, sent: null })
    return done("started", start.machine)
  })].map((handler) => [handler.name, handler]))
  return { heard, kept, gone, failGone: () => { goneFails = true }, prepared, handlers, router, link: near, pipe, life, placed, writer: noting.writer, failNoting: noting.fail }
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
      restoreFromHome: async () => done("restored", devbox),
      forget: async () => done("forgotten", devbox),
    }), async function* () {})
    const sent = [{ start: START, by: PERSON }, { start: START, place: { kind: "worktree", remote: "" }, by: PERSON }, { start: START, place: { kind: "elsewhere" }, by: PERSON }, { start: START, place: { kind: "folder" } }, { start: START, place: { kind: "folder" }, by: { kind: "role" } }]
    const answers = await Promise.all(sent.map((input) => served.call({ kind: "person" }, FAR_START, input as unknown as Json, new AbortController().signal)))
    expect([answers.map((answer) => answer.kind === "failed" && answer.why.startsWith(`${FAR_START} was sent something it does not read`)), heard]).toEqual([[true, true, true, true, true], []])
  })

  test("the verbs Home sends on to the machine hosting a Tendy are its words, transcript, state, life, pins, picks, name, role, parent and hosting; a garden's settings are not among them", () => {
    expect([...TENDY_VERBS]).toEqual(["tendies.say", "tendies.transcript", "tendies.state", "tendies.end", "tendies.stop", "tendies.resume", "tendies.pin", "tendies.unpin", "tendies.supervise", "tendies.rename", "tendies.startOver", "tendies.takeRole", "tendies.adopt", "tendies.hosting"])
  })

  test("a garden's settings are not served over the link: a read or a write of them sent there is refused, and no verb hears it", async () => {
    const heard: Heard[] = []
    const served = farServed(overLink(verbsHeard(devbox, heard, []), { startFromHome: async () => done("started", devbox), end: async () => done("ended", devbox), restoreFromHome: async () => done("restored", devbox), forget: async () => done("forgotten", devbox) }), async function* () {})
    const answers = await Promise.all([
      served.call({ kind: "person" }, "tendies.settings", { tendy: FAR } as unknown as Json, new AbortController().signal),
      served.call({ kind: "person" }, "settings.write", { tendy: FAR, id: "gate.safety", path: [], value: "yolo" } as unknown as Json, new AbortController().signal),
    ])
    expect([answers.map((answer) => answer.kind === "failed" && answer.why.startsWith("this machine serves no ")), heard]).toEqual([[true, true], []])
  })

  test("an input a verb does not read is refused naming the verb", async () => {
    const served = farServed(overLink(verbsHeard(devbox, [], []), { startFromHome: async () => done("started", devbox), end: async () => done("ended", devbox), restoreFromHome: async () => done("restored", devbox), forget: async () => done("forgotten", devbox) }), async function* () {})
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
    const served = farServed(overLink(verbsHeard(devbox, [], []), { startFromHome: async () => done("started", devbox), end: async (_tendy, by) => { ended.push(by); return done("ended", devbox) }, restoreFromHome: async () => done("restored", devbox), forget: async () => done("forgotten", devbox) }), async function* () {})
    const sent = [{ tendy: NEAR, why: "done" }, { tendy: NEAR, by: STARTER }, { tendy: NEAR, why: "done", by: { kind: "role", role: "reviewer" } }]
    const answers = await Promise.all(sent.map((input) => served.call(PERSON, FAR_END, input as unknown as Json, signal())))
    expect([answers.map((answer) => answer.kind === "failed" && answer.why.startsWith(`${FAR_END} was sent something it does not read`)), ended]).toEqual([[true, true, true], []])
  })
})

const NOTED: PlacedTendy = { tendy: STARTED, machine: devbox, role: RoleId.spelled("builder"), parent: NEAR, supervisors: [SAFETY] }

const PLACED_FAR: PlacedTendy = { tendy: FAR, machine: devbox, role: RoleId.spelled("builder"), parent: NEAR, supervisors: [SAFETY] }

describe("Home lets go of a far Tendy's garden when an end Home sent is answered done", () => {
  test("the person's end of a Tendy on devbox and a tool's end of one, each answered done, let go of that Tendy's garden; the other verbs, and an end of a Tendy here, let go of nothing", async () => {
    const b = await bench()
    await settle()
    await run(b, "tendies.say", { tendy: FAR, words: "hi" })
    await run(b, "tendies.stop", { tendy: FAR })
    await run(b, "tendies.end", { tendy: NEAR, why: "done" })
    const before = [...b.gone]
    await run(b, "tendies.end", { tendy: FAR, why: "done" })
    await b.router.endAway(devbox, STARTED, STARTER, "the shelf is stocked", signal())
    expect([before, b.gone]).toEqual([[], [FAR, STARTED]])
    b.life.abort()
  })

  test("an end devbox refuses, and one that never reaches devbox, let go of nothing", async () => {
    const refusing = await bench({ ...AS_IS, refusing: ["tendies.end", FAR_END] })
    const down = await bench()
    down.pipe.cut(devbox)
    down.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    const answers = [await run(refusing, "tendies.end", { tendy: FAR, why: "done" }), await refusing.router.endAway(devbox, STARTED, STARTER, "done", signal()), await run(down, "tendies.end", { tendy: FAR, why: "done" }), await down.router.endAway(devbox, STARTED, STARTER, "done", signal())]
    expect([answers.map((answer) => JSON.stringify(answer).includes('"refused"')), refusing.gone, down.gone]).toEqual([[true, true, true, true], [], []])
    refusing.life.abort()
    down.life.abort()
  })

  test("an end answered done whose garden Home cannot let go of is still answered done, and reported naming the Tendy and devbox", async () => {
    const b = await bench()
    await settle()
    b.failGone()
    const answer = await run(b, "tendies.end", { tendy: FAR, why: "done" })
    expect([answer, reported.splice(0)]).toEqual([
      { kind: "read", answer: { kind: "done", done: { "tendies.end": devbox } } },
      ["Lead ended on devbox, and Home still keeps its garden's settings: the disk is full"],
    ])
    b.life.abort()
  })
})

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

describe("the archive of a Tendy on another machine, through Home", () => {
  const PLACED_GONE: PlacedTendy = { tendy: GONE, machine: devbox, role: RoleId.spelled("builder"), parent: NEAR, supervisors: [SAFETY] }
  const KEPT_AT_HOME = [partKey(["boards", GONE]), partKey(["draws", GONE]), partKey(["comments", GONE])]

  const noted = async (b: Bench): Promise<void> => {
    await b.placed.note(PLACED_GONE)
    await b.writer.commit(() => new Map<ReturnType<typeof partKey>, Json | null>(KEPT_AT_HOME.map((key) => [key, { kept: true }])))
  }

  const keptAtHome = (b: Bench): readonly boolean[] => KEPT_AT_HOME.map((key) => b.writer.doc().part(key) !== null)

  const answerOf = async (b: Bench, name: ProcedureName, tendy: TendyId): Promise<Answer> => {
    const read = await run(b, name, { tendy })
    if (read.kind !== "read") throw new Error(read.why)
    return read.answer as Answer
  }

  test("a restore of a Tendy that ended on devbox goes there as the Tendy, the place Home prepared for the role and garden of its note, and the person's hand; devbox restores it in that hand", async () => {
    const b = await bench({ ...AS_IS, prepared: { kind: "ready", place: { kind: "worktree", remote: SHELF } } })
    await noted(b)
    await settle()
    const answer = await answerOf(b, "tendies.restore", GONE)
    expect([answer, b.prepared, b.heard.map((one) => [one.on, one.verb, one.by.kind, one.sent]), b.kept]).toEqual([
      done("restored", GONE),
      [{ name: null, role: RoleId.spelled("builder"), parent: NEAR, brief: "", machine: devbox }],
      [[devbox, FAR_RESTORE, "person", { tendy: GONE, place: { kind: "worktree", remote: String(SHELF) }, by: PERSON }]],
      [{ verb: FAR_RESTORE, by: PERSON }],
    ])
    expect(b.placed.of(GONE)).toEqual(PLACED_GONE)
    b.life.abort()
  })

  test("a restore whose noted garden has ended is refused in today's words and nothing is sent; one whose garden Home no longer keeps is refused naming it", async () => {
    const ended = await bench({ ...AS_IS, garden: () => ({ kind: "ended", name: "Lead" }) })
    await noted(ended)
    await settle()
    const gone = await bench({ ...AS_IS, garden: () => ({ kind: "unknown" }) })
    await noted(gone)
    await settle()
    const answers = [await answerOf(ended, "tendies.restore", GONE), await answerOf(gone, "tendies.restore", GONE)]
    expect([answers.map((answer) => [answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind, whyOf(answer)]), ended.heard, ended.kept, gone.heard, gone.kept]).toEqual([
      [["invalid", "builder 4 grew in Lead, which has ended: restore Lead first"], ["invalid", "builder 4 grew in a garden Home no longer keeps, so it is not restored"]],
      [], [], [], [],
    ])
    ended.life.abort()
    gone.life.abort()
  })

  test("a restore Home cannot prepare is refused in the words of the start it would have been, and nothing is sent", async () => {
    const b = await bench({ ...AS_IS, prepared: { kind: "refused", refusal: { kind: { kind: "invalid" }, why: "keeper.repository is not chosen" } } })
    await noted(b)
    await settle()
    const answer = await answerOf(b, "tendies.restore", GONE)
    expect([whyOf(answer), b.heard, b.kept]).toEqual(["keeper.repository is not chosen", [], []])
    b.life.abort()
  })

  test("a forget of a Tendy that ended on devbox goes there as the Tendy and the person's hand; answered done, Home drops its note and the board, draws and comments it keeps for it in one commit", async () => {
    const b = await bench()
    await noted(b)
    await settle()
    const [before, revision] = [keptAtHome(b), b.writer.doc().revision]
    const answer = await answerOf(b, "tendies.forget", GONE)
    expect([answer, b.heard.map((one) => [one.verb, one.sent]), b.kept, before, keptAtHome(b), b.placed.of(GONE), b.writer.doc().revision - revision]).toEqual([
      done("forgotten", GONE),
      [[FAR_FORGET, { tendy: GONE, by: PERSON }]],
      [{ verb: FAR_FORGET, by: PERSON }],
      [true, true, true],
      [false, false, false],
      null,
      1,
    ])
    b.life.abort()
  })

  test("a restore or a forget devbox refuses comes back unchanged, and Home keeps its note and what it keeps for the Tendy", async () => {
    const b = await bench({ ...AS_IS, refusing: [FAR_RESTORE, FAR_FORGET] })
    await noted(b)
    await settle()
    const answers = [await answerOf(b, "tendies.restore", GONE), await answerOf(b, "tendies.forget", GONE)]
    expect([answers, keptAtHome(b), b.placed.of(GONE)]).toEqual([[refused("invalid", "devbox refuses the restore"), refused("invalid", "devbox refuses the forget")], [true, true, true], PLACED_GONE])
    b.life.abort()
  })

  test("with the link down, devbox signed out, or an answer Home cannot read, a restore and a forget are refused in the words a forwarded call gives, and Home keeps what it keeps", async () => {
    const down = await bench()
    down.pipe.cut(devbox)
    down.pipe.refuse(devbox, { kind: "unreachable" })
    const out = await bench({ ...AS_IS, before: (pipe) => pipe.refuse(devbox, { kind: "signed-out" }) })
    const unread = await bench({ ...AS_IS, unreadable: true })
    const benches = [down, out, unread]
    for (const one of benches) await noted(one)
    await settle()
    const answers: Answer[] = []
    for (const one of benches) answers.push(await answerOf(one, "tendies.restore", GONE), await answerOf(one, "tendies.forget", GONE))
    expect(answers.map((answer) => whyOf(answer).split(":")[0])).toEqual([
      `the link to devbox is down, so ${FAR_RESTORE} got no answer`,
      `the link to devbox is down, so ${FAR_FORGET} got no answer`,
      `devbox is signed out, so ${FAR_RESTORE} did not reach it; sign in to devbox again`,
      `devbox is signed out, so ${FAR_FORGET} did not reach it; sign in to devbox again`,
      `devbox answered ${FAR_RESTORE} with something Home does not read`,
      `devbox answered ${FAR_FORGET} with something Home does not read`,
    ])
    expect(benches.map((one) => [keptAtHome(one), one.placed.of(GONE) !== null])).toEqual(benches.map(() => [[true, true, true], true]))
    benches.forEach((one) => one.life.abort())
  })

  test("a forget answered done lets go of that Tendy's garden settings too, for one devbox ended on its own; a forget devbox refuses lets go of nothing", async () => {
    const [b, refusing] = [await bench(), await bench({ ...AS_IS, refusing: [FAR_FORGET] })]
    await noted(b)
    await noted(refusing)
    await settle()
    const answers = [await answerOf(b, "tendies.forget", GONE), await answerOf(refusing, "tendies.forget", GONE)]
    expect([answers.map((answer) => answer.kind), b.gone, refusing.gone]).toEqual([["done", "refused"], [GONE], []])
    b.life.abort()
    refusing.life.abort()
  })

  test("a forget answered done whose garden settings Home cannot let go of is still answered done with the note dropped, and reported naming the Tendy and devbox", async () => {
    const b = await bench()
    await noted(b)
    await settle()
    b.failGone()
    const answer = await answerOf(b, "tendies.forget", GONE)
    expect([answer, b.placed.of(GONE), reported.splice(0)]).toEqual([done("forgotten", GONE), null, ["builder 4 ended on devbox, and Home still keeps its garden's settings: the disk is full"]])
    b.life.abort()
  })

  test("a forget devbox answered done that Home cannot commit is answered as forgotten on devbox with what Home still keeps, and reported", async () => {
    const b = await bench()
    await noted(b)
    await settle()
    b.failNoting()
    const answer = await answerOf(b, "tendies.forget", GONE)
    expect([answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind, whyOf(answer), keptAtHome(b), b.placed.of(GONE), reported.splice(0)]).toEqual([
      "unreachable",
      "builder 4 is forgotten on devbox, and Home still keeps its note, board, pages and comments: they could not be removed (the disk is full)",
      [true, true, true],
      PLACED_GONE,
      ["builder 4 is forgotten on devbox, and Home still keeps its note, board, pages and comments: the disk is full"],
    ])
    b.life.abort()
  })

  test("a Tendy that ended on devbox that Home never placed there is refused naming it, and nothing is sent", async () => {
    const b = await bench()
    await b.placed.note({ ...PLACED_GONE, machine: "vm" as MachineId })
    await settle()
    const answers = [await answerOf(b, "tendies.restore", GONE), await answerOf(b, "tendies.forget", GONE)]
    expect([answers.map(whyOf), b.heard, b.kept]).toEqual([["Home never placed builder 4 on devbox, so it is not restored from Home", "Home never placed builder 4 on devbox, so it is not forgotten from Home"], [], []])
    b.life.abort()
  })

  test("a restore and a forget of a Tendy here run here in the person's hand, and never touch the link", async () => {
    const b = await bench()
    b.pipe.cut(devbox)
    b.pipe.refuse(devbox, { kind: "unreachable" })
    await settle()
    const answers = [await answerOf(b, "tendies.restore", NEAR), await answerOf(b, "tendies.forget", NEAR)]
    expect([answers, b.heard.map((one) => [one.on, one.verb, one.by]), b.kept, b.prepared]).toEqual([[done("restored", NEAR), done("forgotten", NEAR)], [[home, "tendies.restore", PERSON], [home, "tendies.forget", PERSON]], [], []])
    b.life.abort()
  })

  test("what devbox serves: a restore sent with no place, or a forget with no hand, is refused and nothing is restored or forgotten; one that reads is kept with the place and hand it was sent", async () => {
    const kept: (readonly [string, Json])[] = []
    const served = farServed(overLink(verbsHeard(devbox, [], []), {
      startFromHome: async () => done("started", devbox),
      end: async () => done("ended", devbox),
      restoreFromHome: async (tendy, by, place) => { kept.push([FAR_RESTORE, { tendy, by, place } as unknown as Json]); return done("restored", tendy) },
      forget: async (tendy, by) => { kept.push([FAR_FORGET, { tendy, by } as unknown as Json]); return done("forgotten", tendy) },
    }), async function* () {})
    const bad = await Promise.all([served.call(PERSON, FAR_RESTORE, { tendy: GONE, by: PERSON } as unknown as Json, signal()), served.call(PERSON, FAR_FORGET, { tendy: GONE } as unknown as Json, signal())])
    const good = await Promise.all([served.call(PERSON, FAR_RESTORE, { tendy: GONE, by: PERSON, place: { kind: "folder" } } as unknown as Json, signal()), served.call(PERSON, FAR_FORGET, { tendy: GONE, by: PERSON } as unknown as Json, signal())])
    expect([bad.map((answer) => answer.kind === "failed" && answer.why.includes("was sent something it does not read")), good.map((answer) => answer.kind), kept]).toEqual([[true, true], ["answered", "answered"], [[FAR_RESTORE, { tendy: GONE, by: PERSON, place: { kind: "folder" } }], [FAR_FORGET, { tendy: GONE, by: PERSON }]]])
  })
})
