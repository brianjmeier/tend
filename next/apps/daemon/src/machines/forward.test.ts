import { afterEach, describe, expect, test } from "bun:test"

import { RoleId, TendyId, type Answer, type Hand, type Json, type ProcedureName, type TendyStart } from "../../../../packages/protocol/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import { done } from "../../../../packages/tend/src/answers"
import { FAKE_START, manualClock, seededRandom, seqIds } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { parseRemote, type Remote } from "../../../../packages/repo/src/index"
import type { Place } from "../tendies/place"
import { link, mintLinkCredential, serveLink, type Link } from "../link/index"
import type { Handler } from "../serve/index"
import { farServed } from "./far"
import { byHost, FAR_START, overLink, TENDY_VERBS, type Host, type Prepared, type Verbs } from "./forward"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const NEAR = TendyId.spelled("t-near")
const FAR = TendyId.spelled("t-far")
const GONE = TendyId.spelled("t-gone")
const SAFETY = RoleId.spelled("safety")
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 300; tick += 1) await Promise.resolve()
}

type Heard = { readonly on: string; readonly verb: string; readonly by: Hand; readonly supervisors: readonly RoleId[]; readonly place: Place | null }

const verbsHeard = (on: string, heard: Heard[]): Verbs => {
  const said = (verb: string) => async (_input: unknown, by: Hand) => {
    heard.push({ on, verb, by, supervisors: [], place: null })
    return { kind: "read", answer: done(verb, on) } as const
  }
  return {
    ...(Object.fromEntries(TENDY_VERBS.map((verb) => [verb, said(verb)])) as unknown as Verbs),
    "tendies.transcript": async (_input, by) => {
      heard.push({ on, verb: "tendies.transcript", by, supervisors: [], place: null })
      return { kind: "read", answer: { rows: [], older: null, newer: null } }
    },
    "tendies.hosting": async () => ({ kind: "refused", error: "unknown", why: `no such Tendy on ${on}` }),
  }
}

type Bench = { readonly heard: Heard[]; readonly handlers: ReadonlyMap<ProcedureName, Handler>; readonly link: Link; readonly pipe: ReturnType<typeof fakePipe>; readonly life: AbortController }

const START: TendyStart = { role: RoleId.spelled("builder"), parent: NEAR, brief: "", machine: devbox }

const SHELF = parseRemote("ssh://git.example/shelf.git") as Remote

const bench = (prepared: Prepared = { kind: "ready", supervisors: [SAFETY], place: { kind: "folder" } }): Bench => {
  const clock = manualClock(FAKE_START)
  const credential = mintLinkCredential({ random: seededRandom(9n) })
  const pipe = fakePipe()
  const life = new AbortController()
  const heard: Heard[] = []
  const startFromHome = async (start: TendyStart, by: Hand, supervisors: readonly RoleId[], place: Place): Promise<Answer> => {
    heard.push({ on: devbox, verb: FAR_START, by, supervisors, place })
    return done("started", start.machine)
  }
  void serveLink(pipe.serve(devbox), home, credential, farServed(overLink(verbsHeard(devbox, heard), startFromHome), async function* () {}), { clock }, report, life.signal)
  const near = link(devbox, pipe, credential, { clock, ids: seqIds() }, report, life.signal)
  const hosts: Readonly<Record<string, Host>> = { [NEAR]: { kind: "here" }, [FAR]: { kind: "away", machine: devbox }, [GONE]: { kind: "ended", machine: devbox, name: "builder 4" } }
  const router = byHost({ machine: home, host: (tendy) => hosts[tendy] ?? { kind: "here" }, link: (machine) => (machine === devbox ? near : null), linked: () => [devbox], prepare: () => prepared, clock })
  const local = verbsHeard(home, heard)
  const handlers = new Map<ProcedureName, Handler>([...router.verbs(local), router.start(async (start, by) => {
    heard.push({ on: home, verb: "tendies.start", by, supervisors: [], place: null })
    return done("started", start.machine)
  })].map((handler) => [handler.name, handler]))
  return { heard, handlers, link: near, pipe, life }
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
  test("naming this machine starts here; naming devbox is forwarded there with the supervisors Home sees, in the person's hand", async () => {
    const b = bench()
    await settle()
    const here = await run(b, "tendies.start", { ...START, machine: home })
    const there = await run(b, "tendies.start", START)
    expect([here, there]).toEqual([{ kind: "read", answer: done("started", home) }, { kind: "read", answer: done("started", devbox) }])
    expect(b.heard.map((one) => [one.on, one.verb, one.by.kind, one.supervisors])).toEqual([[home, "tendies.start", "person", []], [devbox, FAR_START, "person", [SAFETY]]])
    b.life.abort()
  })

  test("the place Home prepared for a start on devbox arrives there unchanged", async () => {
    const b = bench({ kind: "ready", supervisors: [], place: { kind: "worktree", remote: SHELF } })
    await settle()
    await run(b, "tendies.start", START)
    expect(b.heard.map((one) => [one.on, one.verb, one.place])).toEqual([[devbox, FAR_START, { kind: "worktree", remote: SHELF }]])
    b.life.abort()
  })

  test("naming a machine Home does not link is refused naming it and the closest, and what Home refuses before forwarding is not forwarded", async () => {
    const b = bench({ kind: "refused", refusal: { kind: { kind: "unknown", closest: [] }, why: "no Tendy t-near is on the roster" } })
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
    const served = farServed(overLink(verbsHeard(devbox, heard), async (_start, by, supervisors, place) => {
      heard.push({ on: devbox, verb: FAR_START, by, supervisors, place })
      return done("started", devbox)
    }), async function* () {})
    const sent = [{ start: START, supervisors: [] }, { start: START, supervisors: [], place: { kind: "worktree", remote: "" } }, { start: START, supervisors: [], place: { kind: "elsewhere" } }]
    const answers = await Promise.all(sent.map((input) => served.call({ kind: "person" }, FAR_START, input as unknown as Json, new AbortController().signal)))
    expect([answers.map((answer) => answer.kind === "failed" && answer.why.startsWith(`${FAR_START} was sent something it does not read`)), heard]).toEqual([[true, true, true], []])
  })

  test("an input a verb does not read is refused naming the verb", async () => {
    const served = farServed(overLink(verbsHeard(devbox, []), async () => done("started", devbox)), async function* () {})
    const answer = await served.call({ kind: "person" }, "tendies.say", { tendy: 3 }, new AbortController().signal)
    expect(answer.kind === "failed" ? answer.why.startsWith("tendies.say was sent something it does not read") : answer).toBe(true)
  })
})
