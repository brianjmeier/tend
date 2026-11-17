import { afterEach, describe, expect, test } from "bun:test"

import { decodeWith, PROCEDURES, TendyId, type Addressing, type Decoder, type Hand, type Json, type ProcedureName } from "../../../../packages/protocol/src/index"
import { fakePipe } from "../../../../packages/pipe/src/fake"
import { done, refused } from "../../../../packages/tend/src/answers"
import { FAKE_START, fakeWorld, manualClock, seededRandom, seqIds } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { link, mintLinkCredential, serveLink, type Link, type Served } from "../link/index"
import { handOf, reading, type Caller, type Handler, type Opens, type Read } from "../serve/index"
import type { Host } from "./forward"
import { openWriter } from "../state/index"
import { forPeers, route } from "./route"
import { openWaits } from "./waiting"

const devbox = "devbox" as MachineId
const home = "local" as MachineId
const NEAR = TendyId.spelled("t-near")
const FAR = TendyId.spelled("t-far")
const GONE = TendyId.spelled("t-gone")
const ASKER = TendyId.spelled("t-asker")
const APP: Caller = { kind: "app" }
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

type HeardHere = { readonly name: ProcedureName; readonly as: Caller }

type HeardAway = { readonly name: string; readonly by: Hand; readonly input: Json }

type Answered = { readonly name: ProcedureName; readonly input: unknown; readonly machine: MachineId; readonly read: Read<unknown> }

const KEPT: Readonly<Record<string, MachineId>> = { "ask:ask-here": home, "thread:th-here": home, "ask:ask-far": devbox, "thread:th-far": devbox }

const HOME_ROOT = TendyId.spelled("t-home-root")

const HOSTS: Readonly<Record<string, Host>> = { [HOME_ROOT]: { kind: "here" }, [NEAR]: { kind: "here" }, [FAR]: { kind: "away", machine: devbox }, [GONE]: { kind: "ended", machine: devbox, name: "builder 4" } }

const AWAY_ANSWERS: Readonly<Record<string, Read<unknown>>> = {
  "tendies.say": { kind: "read", answer: { kind: "done", done: { said: "on devbox" } } },
  "tendies.state": { kind: "read", answer: { kind: "idle" } },
  "tendies.end": { kind: "read", answer: { kind: "done", done: { ended: "on devbox" } } },
  "tendies.takeRole": { kind: "read", answer: { kind: "done", done: { role: "on devbox" } } },
  "settings.write": { kind: "read", answer: { kind: "done", done: { written: "on devbox" } } },
  "tendies.settings": { kind: "read", answer: [] },
  "asks.answer": { kind: "read", answer: { ask: "ask-far", by: "person", at: new Date(FAKE_START).toISOString(), values: ["on devbox"], undoUntil: new Date(FAKE_START).toISOString() } },
  "comments.reply": { kind: "read", answer: { kind: "done", done: { replied: "on devbox" } } },
  "boards.lock": { kind: "read", answer: { kind: "changed" } },
  "boards.page": { kind: "read", answer: { revision: 1, body: { kind: "markdown", markdown: "on devbox" } } },
}

const HERE_ANSWERS: Readonly<Record<string, unknown>> = {
  "tendies.state": { kind: "working", verb: "here" },
  "tendies.list": [],
  "machines.press": done("pressed", "here"),
  "tools.call": done("called", "here"),
  "asks.answer": { ask: "ask-1", state: { kind: "answered", values: ["here"] } },
  "boards.lock": { kind: "changed" },
  "boards.page": { revision: 1, body: { kind: "markdown", markdown: "here" } },
  "settings.write": done("written", "here"),
}

const bench = async (options: { readonly reachable: boolean; readonly bookkeeping: (one: Answered) => Read<unknown> }) => {
  const clock = manualClock(FAKE_START)
  const credential = mintLinkCredential({ random: seededRandom(9n) })
  const pipe = fakePipe()
  const life = new AbortController()
  const away: HeardAway[] = []
  const here: HeardHere[] = []
  const answered: Answered[] = []
  const sentUnder: string[] = []
  const served: Served = {
    call: async (id, by, name, input) => {
      sentUnder.push(id)
      away.push({ name, by, input })
      return { kind: "answered", value: (AWAY_ANSWERS[name] ?? null) as Json }
    },
    frames: async function* () {},
  }
  void serveLink(pipe.serve(devbox), home, credential, served, { clock }, report, life.signal)
  const near = link(devbox, pipe, credential, { clock }, report, life.signal)
  const handler = (name: ProcedureName, answer: () => unknown, opens: Opens): Handler =>
    reading(name, opens, async (_input, as) => {
      here.push({ name, as })
      return { kind: "read", answer: answer() as never }
    })
  const answering = (name: ProcedureName): unknown => HERE_ANSWERS[name] ?? done("here", name)
  const names: readonly ProcedureName[] = ["tendies.say", "tendies.state", "tendies.end", "tendies.takeRole", "tendies.list", "machines.press", "tools.call", "asks.answer", "boards.lock", "boards.page", "settings.write", "tendies.settings", "comments.reply"]
  const handlers = route([...names.map((name) => handler(name, () => answering(name), "app")), handler("tendies.end", () => answering("tendies.end"), "runtime")], {
    machine: home,
    host: (tendy) => {
      const at = HOSTS[tendy]
      if (at === undefined) throw new Error(`the router asked where ${tendy} lives`)
      return at
    },
    keeps: (what, id) => KEPT[`${what}:${id}`] ?? null,
    root: () => HOME_ROOT,
    link: (machine) => (options.reachable && machine === devbox ? near : null),
    clock,
    ids: seqIds(),
    answered: async (name, input, machine, read) => {
      answered.push({ name, input, machine, read })
      return options.bookkeeping({ name, input, machine, read })
    },
    waits: { holds: () => false, keep: async () => { throw new Error("nothing routed here is kept") } },
  })
  const run = (name: ProcedureName, input: unknown, as: Caller = APP) => handlers.find((one) => one.name === name && one.opens === (as.kind === "runtime" ? "runtime" : "app"))!.run(input, as, new AbortController().signal)
  await connected(near)
  return { here, away, answered, run, life, handlers, sentUnder }
}

const connected = async (reached: Link): Promise<void> => {
  for (let tick = 0; tick < 30 && reached.state().kind !== "connected"; tick += 1) await new Promise((resolve) => { setImmediate(resolve) })
}

const asIs = (one: Answered): Read<unknown> => one.read

describe("a procedure about a Tendy runs on the machine that hosts it", () => {
  test("Home's board, on the daemon that hosts the root, is the root Tendy's and runs here", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    const locked = await b.run("boards.lock", { board: { kind: "home" } })
    b.life.abort()
    expect([locked, b.here.map((one) => one.name), b.away]).toEqual([{ kind: "read", answer: { kind: "changed" } }, ["boards.lock"], []])
  })

  test("a Tendy here: the handler here answers in the caller's hand, and nothing is sent", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    expect(await b.run("tendies.state", { tendy: NEAR })).toEqual({ kind: "read", answer: { kind: "working", verb: "here" } })
    b.life.abort()
    expect([b.here, b.away, b.answered]).toEqual([[{ name: "tendies.state", as: APP }], [], []])
  })

  test("a Tendy away: the same name and the same input go to its machine, and its answer comes back through Home's bookkeeping", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    const said = await b.run("tendies.say", { tendy: FAR, words: "hello" })
    const state = await b.run("tendies.state", { tendy: FAR })
    b.life.abort()
    expect([said, state]).toEqual([AWAY_ANSWERS["tendies.say"]!, AWAY_ANSWERS["tendies.state"]!])
    expect(b.here).toEqual([])
    expect(b.away.map(({ name, input }) => [name, input])).toEqual([["tendies.say", { tendy: FAR, words: "hello" }], ["tendies.state", { tendy: FAR }]])
    expect(b.answered).toEqual([
      { name: "tendies.say", input: { tendy: FAR, words: "hello" }, machine: devbox, read: AWAY_ANSWERS["tendies.say"]! },
      { name: "tendies.state", input: { tendy: FAR }, machine: devbox, read: AWAY_ANSWERS["tendies.state"]! },
    ])
  })

  test("a garden's settings, read or written, are sent to the machine that hosts its Tendy like any procedure about a Tendy", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    const written = await b.run("settings.write", { tendy: FAR, id: "agents.sound", path: [], value: true })
    const listed = await b.run("tendies.settings", { tendy: FAR })
    await b.run("tendies.settings", { tendy: NEAR })
    b.life.abort()
    expect([written, listed]).toEqual([AWAY_ANSWERS["settings.write"]!, AWAY_ANSWERS["tendies.settings"]!])
    expect([b.away.map((one) => one.name), b.here.map((one) => one.name)]).toEqual([["settings.write", "tendies.settings"], ["tendies.settings"]])
  })

  test("a Tendy that ended on another machine is refused as gone without asking it: in the answer where the answer can refuse, else as the read's refusal", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    const said = await b.run("tendies.say", { tendy: GONE, words: "hello" })
    const state = await b.run("tendies.state", { tendy: GONE })
    b.life.abort()
    expect([said, state]).toEqual([
      { kind: "read", answer: refused("gone", "builder 4 has ended on devbox") },
      { kind: "refused", error: "gone", why: "builder 4 has ended on devbox" },
    ])
    expect([b.here, b.away, b.answered]).toEqual([[], [], []])
  })

  test("a link that cannot reach the machine answers the machine refusal naming it and the procedure, and Home's bookkeeping does not run", async () => {
    const b = await bench({ reachable: false, bookkeeping: asIs })
    const said = await b.run("tendies.say", { tendy: FAR, words: "hello" })
    const state = await b.run("tendies.state", { tendy: FAR })
    b.life.abort()
    const fault = { kind: { kind: "machine", fault: { id: devbox, procedure: "tendies.say", reason: { kind: "unreachable" }, waited: 0 } }, why: expect.stringContaining("devbox") }
    expect(said).toEqual({ kind: "read", answer: { kind: "refused", refusal: fault } } as never)
    expect(state).toEqual({ kind: "refused", error: "machine", why: expect.stringContaining("devbox") } as never)
    expect([b.here, b.away, b.answered]).toEqual([[], [], []])
  })
})

describe("a procedure about a kept ask or thread runs on the daemon that keeps it", () => {
  test("one this daemon keeps runs here, in the caller's hand, and nothing is sent", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    await b.run("asks.answer", { ask: "ask-here", values: ["yes"] })
    await b.run("comments.reply", { thread: "th-here", body: "The 20th." }, { kind: "tendy", tendy: ASKER })
    b.life.abort()
    expect([b.here, b.away, b.answered]).toEqual([[{ name: "asks.answer", as: APP }, { name: "comments.reply", as: { kind: "tendy", tendy: ASKER } }], [], []])
  })

  test("one a peer last listed goes to that peer unchanged, in the caller's hand, and its answer is the caller's without Home's bookkeeping", async () => {
    const b = await bench({ reachable: true, bookkeeping: () => ({ kind: "refused", error: "unknown", why: "bookkeeping ran" }) })
    const answered = await b.run("asks.answer", { ask: "ask-far", values: ["yes"] })
    const replied = await b.run("comments.reply", { thread: "th-far", body: "The 20th." }, { kind: "tendy", tendy: ASKER })
    b.life.abort()
    expect([answered, replied]).toEqual([AWAY_ANSWERS["asks.answer"]!, AWAY_ANSWERS["comments.reply"]!])
    expect([b.here, b.answered]).toEqual([[], []])
    expect(b.away).toEqual([
      { name: "asks.answer", by: { kind: "person" }, input: { ask: "ask-far", values: ["yes"] } },
      { name: "comments.reply", by: { kind: "tendy", tendy: ASKER }, input: { thread: "th-far", body: "The 20th." } },
    ])
  })

  test("one nobody keeps runs here, where the handler refuses it in its own words", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    await b.run("asks.answer", { ask: "ask-nowhere", values: ["yes"] })
    await b.run("comments.reply", { thread: "th-nowhere", body: "The 20th." })
    b.life.abort()
    expect([b.here.map((one) => one.name), b.away]).toEqual([["asks.answer", "comments.reply"], []])
  })

  test("with the link to the peer that keeps it down, it is refused in the machine's words naming the peer and the procedure, and nothing runs here", async () => {
    const b = await bench({ reachable: false, bookkeeping: asIs })
    const answered = await b.run("asks.answer", { ask: "ask-far", values: ["yes"] })
    const replied = await b.run("comments.reply", { thread: "th-far", body: "The 20th." })
    b.life.abort()
    const refusedRead = { kind: "refused", error: "machine", why: expect.stringContaining("devbox") }
    expect([answered, replied]).toEqual([refusedRead, refusedRead] as never)
    expect([b.here, b.away]).toEqual([[], []])
  })
})

describe("the id a forwarded call is sent under", () => {
  test("is the router's, one per call it forwards, from the ids it was given", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    await b.run("tendies.state", { tendy: FAR })
    await b.run("tendies.say", { tendy: FAR, words: "hello" })
    await b.run("tendies.state", { tendy: NEAR })
    b.life.abort()
    expect(b.sentUnder).toEqual(["id-1", "id-2"])
  })
})

describe("the hand that crosses", () => {
  test("the app's call is sent in the person's hand, and a Tendy's call in that Tendy's", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    await b.run("tendies.state", { tendy: FAR })
    await b.run("tendies.state", { tendy: FAR }, { kind: "tendy", tendy: ASKER })
    b.life.abort()
    expect(b.away.map((one) => one.by)).toEqual([{ kind: "person" }, { kind: "tendy", tendy: ASKER }])
  })
})

describe("the runtime's door", () => {
  test("a call at the runtime's door about a Tendy away is sent in the hand it acts in, a Tendy's or Tend's, and one about a Tendy here runs here in that hand", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    await b.run("tendies.end", { tendy: FAR, why: "shipped" }, { kind: "runtime", hand: { kind: "tendy", tendy: ASKER } })
    await b.run("tendies.end", { tendy: FAR, why: "shipped" }, { kind: "runtime", hand: { kind: "tend" } })
    await b.run("tendies.end", { tendy: NEAR, why: "shipped" }, { kind: "runtime", hand: { kind: "tend" } })
    b.life.abort()
    expect([b.away.map((one) => [one.name, one.by]), b.here]).toEqual([
      [["tendies.end", { kind: "tendy", tendy: ASKER }], ["tendies.end", { kind: "tend" }]],
      [{ name: "tendies.end", as: { kind: "runtime", hand: { kind: "tend" } } }],
    ])
  })

  test("Home's bookkeeping runs after a forwarded end at the runtime's door as after one at the app's", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    await b.run("tendies.end", { tendy: FAR, why: "shipped" })
    await b.run("tendies.end", { tendy: FAR, why: "by its garden" }, { kind: "runtime", hand: { kind: "tendy", tendy: ASKER } })
    b.life.abort()
    expect(b.answered.map((one) => [one.name, one.input, one.machine])).toEqual([
      ["tendies.end", { tendy: FAR, why: "shipped" }, devbox],
      ["tendies.end", { tendy: FAR, why: "by its garden" }, devbox],
    ])
  })
})

describe("Home's bookkeeping after a forwarded answer", () => {
  test("runs after a forwarded end and after a forwarded change of role, with the name, the input, the machine and the answer, and its read is what the caller gets", async () => {
    const noted: Read<unknown> = { kind: "refused", error: "unknown", why: "Home could not note it" }
    const b = await bench({ reachable: true, bookkeeping: (one) => (one.name === "tendies.takeRole" ? noted : one.read) })
    const ended = await b.run("tendies.end", { tendy: FAR, why: "shipped" })
    const taken = await b.run("tendies.takeRole", { tendy: FAR, role: "fixer" })
    await b.run("tendies.end", { tendy: NEAR, why: "shipped" })
    b.life.abort()
    expect([ended, taken]).toEqual([AWAY_ANSWERS["tendies.end"]!, noted])
    expect(b.answered).toEqual([
      { name: "tendies.end", input: { tendy: FAR, why: "shipped" }, machine: devbox, read: AWAY_ANSWERS["tendies.end"]! },
      { name: "tendies.takeRole", input: { tendy: FAR, role: "fixer" }, machine: devbox, read: AWAY_ANSWERS["tendies.takeRole"]! },
    ])
  })
})

describe("a board and a page go to the daemon that hosts their Tendy", () => {
  test("a page and a board change about a Tendy that lives away are sent to its machine, and about one here are answered here", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    const page = await b.run("boards.page", { tendy: FAR, page: "notes" })
    const lock = await b.run("boards.lock", { board: { kind: "tendy", tendy: FAR } })
    await b.run("boards.lock", { board: { kind: "tendy", tendy: NEAR } })
    b.life.abort()
    expect([page, lock]).toEqual([AWAY_ANSWERS["boards.page"]!, AWAY_ANSWERS["boards.lock"]!])
    expect([b.away.map((one) => one.name), b.here.map((one) => one.name)]).toEqual([["boards.page", "boards.lock"], ["boards.lock"]])
  })
})

describe("what is never sent", () => {
  test("one that addresses the daemon, a machine, the caller or a kept thing runs here, whatever its input names", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    await b.run("tendies.list", {})
    await b.run("machines.press", { machine: "devbox", verb: "reconnect" })
    await b.run("tools.call", { call: "crew.mail", input: { to: FAR } }, { kind: "tendy", tendy: FAR })
    await b.run("asks.answer", { ask: "ask-1", values: ["yes"] })
    b.life.abort()
    expect([b.here.map((one) => one.name), b.away, b.answered]).toEqual([["tendies.list", "machines.press", "tools.call", "asks.answer"], [], []])
  })

  test("a handler keeps its name and whom it opens to", async () => {
    const b = await bench({ reachable: true, bookkeeping: asIs })
    b.life.abort()
    expect(b.handlers.map((one) => `${one.name} opens to the ${one.opens}`)).toEqual(["tendies.say", "tendies.state", "tendies.end", "tendies.takeRole", "tendies.list", "machines.press", "tools.call", "asks.answer", "boards.lock", "boards.page", "settings.write", "tendies.settings", "comments.reply"].map((name) => `${name} opens to the app`).concat("tendies.end opens to the runtime"))
  })
})

describe("on a daemon that is not Home", () => {
  const AT_HOME = TendyId.spelled("t-at-home")
  const linkedBench = async (heard: TendyId | null = AT_HOME) => {
    const clock = manualClock(FAKE_START)
    const credential = mintLinkCredential({ random: seededRandom(10n) })
    const pipe = fakePipe()
    const life = new AbortController()
    const atHome: HeardAway[] = []
    const here: HeardHere[] = []
    void serveLink(pipe.serve(home), devbox, credential, {
      call: async (_id, by, name, input) => {
        atHome.push({ name, by, input })
        return { kind: "answered", value: { kind: "read", answer: name === "boards.lock" ? { kind: "changed" } : done("at Home", name) } as unknown as Json }
      },
      frames: async function* () {},
    }, { clock }, report, life.signal)
    const up = link(home, pipe, credential, { clock }, report, life.signal)
    const names: readonly ProcedureName[] = ["settings.write", "boards.lock", "tendies.restore", "tendies.forget", "tendies.say"]
    const handlers = route(names.map((name) => reading(name, "app", async (_input, as) => {
      here.push({ name, as })
      return { kind: "read", answer: done("here", name) as never }
    })), {
      machine: devbox,
      host: (tendy) => (tendy === AT_HOME ? { kind: "away", machine: home } : { kind: "here" }),
      keeps: () => null,
      root: () => heard,
      link: (machine) => (machine === home ? up : null),
      clock,
      ids: seqIds(),
      answered: async (_name, _input, _machine, read) => read,
      waits: { holds: () => false, keep: async () => { throw new Error("nothing routed here is kept") } },
    })
    const byName = new Map(handlers.map((one) => [one.name, one]))
    const run = (name: ProcedureName, input: unknown, as: Caller = APP) => byName.get(name)!.run(input, as, new AbortController().signal)
    await connected(up)
    return { atHome, here, run, life }
  }

  test("a board change about a Tendy this daemon hosts runs here; one about a Tendy at Home goes to Home in the caller's hand, and Home's answer is the caller's", async () => {
    const b = await linkedBench()
    const here = await b.run("boards.lock", { board: { kind: "tendy", tendy: NEAR } }, { kind: "tendy", tendy: ASKER })
    const locked = await b.run("boards.lock", { board: { kind: "tendy", tendy: AT_HOME } }, { kind: "tendy", tendy: ASKER })
    b.life.abort()
    expect([here, locked]).toEqual([{ kind: "read", answer: done("here", "boards.lock") }, { kind: "read", answer: { kind: "changed" } }])
    expect([b.atHome.map((one) => [one.name, one.by]), b.here.map((one) => one.name)]).toEqual([[["boards.lock", { kind: "tendy", tendy: ASKER }]], ["boards.lock"]])
  })

  test("Home's board is the root's: a change to it goes to Home, where the root runs, unchanged and in the caller's hand", async () => {
    const b = await linkedBench()
    const locked = await b.run("boards.lock", { board: { kind: "home" } })
    b.life.abort()
    expect(locked).toEqual({ kind: "read", answer: { kind: "changed" } })
    expect([b.atHome.map((one) => [one.name, one.input, one.by]), b.here]).toEqual([[["boards.lock", { board: { kind: "home" } }, { kind: "person" }]], []])
  })

  test("with no root heard yet, a change to Home's board is refused in words, nothing runs here and nothing is sent", async () => {
    const b = await linkedBench(null)
    const locked = await b.run("boards.lock", { board: { kind: "home" } })
    b.life.abort()
    expect(locked).toEqual({ kind: "refused", error: "unknown", why: "boards.lock is about Home's board, and this daemon has not yet heard from Home which Tendy is Home's: ask again once the link to Home has listed it" })
    expect([b.atHome, b.here]).toEqual([[], []])
  })

  test("a garden's settings are written here for a Tendy this daemon hosts, and at Home for one Home hosts", async () => {
    const b = await linkedBench()
    const here = await b.run("settings.write", { tendy: NEAR, id: "gate.safety", path: [], value: "yolo" })
    const atHome = await b.run("settings.write", { tendy: AT_HOME, id: "gate.safety", path: [], value: "yolo" })
    b.life.abort()
    expect([here, atHome]).toEqual([{ kind: "read", answer: done("here", "settings.write") }, { kind: "read", answer: done("at Home", "settings.write") }])
    expect([b.atHome.map((one) => [one.name, one.input]), b.here.map((one) => one.name)]).toEqual([[["settings.write", { tendy: AT_HOME, id: "gate.safety", path: [], value: "yolo" }]], ["settings.write"]])
  })

  test("a procedure about a Tendy at Home goes there by the same router, and restore and forget run here as before", async () => {
    const b = await linkedBench()
    await b.run("tendies.say", { tendy: AT_HOME, words: "hello" })
    await b.run("tendies.restore", { tendy: NEAR })
    await b.run("tendies.forget", { tendy: AT_HOME })
    b.life.abort()
    expect([b.atHome.map((one) => one.name), b.here.map((one) => one.name)]).toEqual([["tendies.say"], ["tendies.restore", "tendies.forget"]])
  })
})

describe("what a daemon answers a peer", () => {
  const ROOT = TendyId.spelled("t-root")

  const PEER_KEPT: Readonly<Record<string, TendyId>> = { "ask:ask-near": NEAR, "thread:th-near": NEAR, "ask:ask-far": FAR, "thread:th-far": FAR, "ask:ask-root": ROOT, "thread:th-root": ROOT }

  const peerBench = (machine: MachineId) => {
    const ran: ProcedureName[] = []
    const names: readonly ProcedureName[] = ["tendies.state", "settings.write", "boards.page", "tendies.list", "machines.press", "tools.call", "asks.answer", "comments.reply", "boards.lock"]
    const handlers = forPeers(names.map((name) => reading(name, "app", async () => {
      ran.push(name)
      return { kind: "read", answer: (HERE_ANSWERS[name] ?? done("here", name)) as never }
    })), { machine, hosts: (tendy) => tendy === NEAR || tendy === ROOT, root: () => ROOT, keptFor: (what, id) => PEER_KEPT[`${what}:${id}`] ?? null })
    const byName = new Map(handlers.map((one) => [one.name, one]))
    const run = (name: ProcedureName, input: unknown) => byName.get(name)!.run(input, APP, new AbortController().signal)
    return { ran, run, handlers }
  }

  const whyOf = (read: Read<unknown>): string => {
    if (read.kind !== "read") return read.kind === "refused" ? read.why : read.kind
    const answer = read.answer as { readonly kind: string; readonly refusal?: { readonly why: string } }
    return answer.kind === "refused" ? answer.refusal?.why ?? "" : answer.kind
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: about a Tendy it hosts, the handler runs; about one it does not host, the daemon, a machine, the caller or a kept thing, it is refused in words`, async () => {
      const b = peerBench(machine)
      const hosted = await b.run("tendies.state", { tendy: NEAR })
      const refusals = [
        await b.run("tendies.state", { tendy: FAR }),
        await b.run("tendies.list", {}),
        await b.run("machines.press", { machine: "devbox", verb: "reconnect" }),
        await b.run("tools.call", { call: "crew.mail", input: null }),
        await b.run("asks.answer", { ask: "ask-1", values: ["yes"] }),
      ].map(whyOf)
      expect([hosted, b.ran]).toEqual([{ kind: "read", answer: HERE_ANSWERS["tendies.state"] }, ["tendies.state"]])
      expect(refusals).toEqual([
        `${machine} hosts no Tendy ${FAR}, so it answers no tendies.state about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} answers no tendies.list from a peer: it is about the daemon, and a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} answers no machines.press from a peer: it is about the machine, and a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} answers no tools.call from a peer: it is about the caller, and a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} keeps no ask ask-1, so it answers no asks.answer about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
      ])
    })
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: about the root it hosts, a peer is answered as about any Tendy it hosts, its page and Home's board included, but a setting of the root is written on this machine alone`, async () => {
      const b = peerBench(machine)
      const answered = [
        await b.run("tendies.state", { tendy: ROOT }),
        await b.run("boards.page", { tendy: ROOT, page: "notes" }),
        await b.run("boards.lock", { board: { kind: "home" } }),
      ].map((one) => one.kind)
      const written = whyOf(await b.run("settings.write", { tendy: ROOT, id: "machines.linked", path: [], value: null }))
      expect([answered, b.ran]).toEqual([["read", "read", "read"], ["tendies.state", "boards.page", "boards.lock"]])
      expect(written).toBe(`${machine} answers no settings.write about its own root from a peer: what is this machine's own is asked on this machine`)
    })
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: its root is answered to a peer in a Tendy's hand and in Tend's at the runtime's door, and in the person's at the app's door`, async () => {
      const ran: string[] = []
      const ROOTS_CHILD = TendyId.spelled("t-roots-child")
      const handlers = forPeers([
        reading("tendies.state", "app", async () => {
          ran.push("tendies.state")
          return { kind: "read", answer: HERE_ANSWERS["tendies.state"] as never }
        }),
        reading("tendies.end", "runtime", async (_input, as) => {
          ran.push(`tendies.end in ${handOf(as).kind}'s hand`)
          return { kind: "read", answer: done("ended", ROOT) }
        }),
      ], { machine, hosts: (tendy) => tendy === NEAR || tendy === ROOT, root: () => ROOT, keptFor: () => null })
      const [state, end] = handlers
      const signal = new AbortController().signal
      const inTendys = await end!.run({ tendy: ROOT, why: "done" }, { kind: "runtime", hand: { kind: "tendy", tendy: ROOTS_CHILD } }, signal)
      const inTends = await end!.run({ tendy: ROOT, why: "done" }, { kind: "runtime", hand: { kind: "tend" } }, signal)
      const inPersons = await state!.run({ tendy: ROOT }, APP, signal)
      expect([inTendys, inTends, inPersons]).toEqual([{ kind: "read", answer: done("ended", ROOT) }, { kind: "read", answer: done("ended", ROOT) }, { kind: "read", answer: HERE_ANSWERS["tendies.state"] }])
      expect(ran).toEqual(["tendies.end in tendy's hand", "tendies.end in tend's hand", "tendies.state"])
    })
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: a page is answered to a peer about a Tendy it hosts, and refused about one it does not`, async () => {
      const b = peerBench(machine)
      const page = await b.run("boards.page", { tendy: NEAR, page: "notes" })
      const refused = await b.run("boards.page", { tendy: FAR, page: "notes" })
      expect([page, b.ran]).toEqual([{ kind: "read", answer: HERE_ANSWERS["boards.page"] ?? done("here", "boards.page") }, ["boards.page"]])
      expect(whyOf(refused)).toBe(`${machine} hosts no Tendy ${FAR}, so it answers no boards.page about it from a peer: a peer forwards only what is about a Tendy this machine hosts`)
    })
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: a garden's settings are written for a peer only about a Tendy it hosts`, async () => {
      const b = peerBench(machine)
      const hosted = await b.run("settings.write", { tendy: NEAR, id: "gate.safety", path: [], value: "yolo" })
      const refused = await b.run("settings.write", { tendy: FAR, id: "gate.safety", path: [], value: "yolo" })
      expect([hosted, b.ran]).toEqual([{ kind: "read", answer: HERE_ANSWERS["settings.write"] }, ["settings.write"]])
      expect(whyOf(refused)).toBe(`${machine} hosts no Tendy ${FAR}, so it answers no settings.write about it from a peer: a peer forwards only what is about a Tendy this machine hosts`)
    })
  }

  for (const machine of [home, devbox]) {
    test(`on ${machine}: a kept ask or thread is answered to a peer only when the Tendy it belongs to is one it hosts, its root's included`, async () => {
      const b = peerBench(machine)
      const answered = await b.run("asks.answer", { ask: "ask-near", values: ["yes"] })
      const replied = await b.run("comments.reply", { thread: "th-near", body: "The 20th." })
      const ofRoot = [await b.run("asks.answer", { ask: "ask-root", values: ["yes"] }), await b.run("comments.reply", { thread: "th-root", body: "The 20th." })].map((one) => one.kind)
      const refusals = [
        await b.run("asks.answer", { ask: "ask-far", values: ["yes"] }),
        await b.run("comments.reply", { thread: "th-far", body: "The 20th." }),
        await b.run("comments.reply", { thread: "th-nowhere", body: "The 20th." }),
      ].map(whyOf)
      expect([answered.kind, replied.kind, ofRoot, b.ran]).toEqual(["read", "read", ["read", "read"], ["asks.answer", "comments.reply", "asks.answer", "comments.reply"]])
      expect(refusals).toEqual([
        `${machine} hosts no Tendy ${FAR}, so it answers no asks.answer about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} hosts no Tendy ${FAR}, so it answers no comments.reply about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
        `${machine} keeps no thread th-nowhere, so it answers no comments.reply about it from a peer: a peer forwards only what is about a Tendy this machine hosts`,
      ])
    })
  }

  test("a handler keeps its name and whom it opens to", async () => {
    expect(peerBench(home).handlers.map((one) => `${one.name} opens to the ${one.opens}`)).toEqual(["tendies.state", "settings.write", "boards.page", "tendies.list", "machines.press", "tools.call", "asks.answer", "comments.reply", "boards.lock"].map((name) => `${name} opens to the app`))
  })
})

describe("with the link down, what each entry of the table says", () => {
  const ALL = Object.keys(PROCEDURES) as ProcedureName[]
  const REFUSED_AS: Readonly<Record<string, string>> = { "boards.drawn": "answered" }
  const STARTED_ON_THEIR_OWN: readonly ProcedureName[] = ["tendies.start", "tendies.restore", "tendies.forget"]
  const outcomeOf = (read: Read<unknown>): string => {
    if (read.kind !== "read") return read.kind === "refused" ? read.error : read.kind
    return (read.answer as { readonly refusal?: { readonly kind: { readonly kind: string } } }).refusal?.kind.kind ?? "answered"
  }
  const ON_A_TENDY: Readonly<Record<string, object>> = { "boards.propose": { board: { kind: "tendy", tendy: FAR } }, "boards.drop": { board: { kind: "tendy", tendy: FAR } }, "boards.discard": { board: { kind: "tendy", tendy: FAR } }, "boards.lock": { board: { kind: "tendy", tendy: FAR } }, "boards.press": { board: { kind: "tendy", tendy: FAR } } }

  test("every entry that says kept, about a Tendy on a machine whose link is down, answers that it waits and is on the list; every entry that says refused is refused in the machine's words and is not", async () => {
    const fixtures = JSON.parse(await Bun.file(new URL("../../../../packages/protocol/fixtures/procedure-inputs.json", import.meta.url)).text()) as Record<string, Record<string, unknown>>
    const w = fakeWorld(FAKE_START)
    const opened = await openWriter(w.world, "/tend/state", "the route test", [])
    if (opened.kind !== "opened") throw new Error(JSON.stringify(opened))
    const pipe = fakePipe()
    pipe.refuse(devbox, { kind: "unreachable" })
    const life = new AbortController()
    const down = link(devbox, pipe, mintLinkCredential({ random: seededRandom(9n) }), { clock: w.clock }, report, life.signal)
    const waits = openWaits({ writer: opened.writer, clock: w.clock, link: () => down, tell: async () => {}, touched: () => {}, report })
    const handlers = route(ALL.map((name) => reading(name, "app", async () => { throw new Error(`${name} ran here`) })), {
      machine: home,
      host: () => ({ kind: "away", machine: devbox }),
      keeps: () => devbox,
      root: () => null,
      link: () => down,
      clock: w.clock,
      ids: seqIds(),
      answered: async (_name, _input, _machine, read) => read,
      waits,
    })
    const inputOf = (name: ProcedureName): unknown => {
      const read = decodeWith(PROCEDURES[name].input as Decoder<unknown>, { ...fixtures[name], ...ON_A_TENDY[name] })
      if (read.kind !== "decoded") throw new Error(`${name}: ${read.why}`)
      return read.value
    }
    const forwarded = (address: Addressing): boolean => address.kind === "tendy" || (address.kind === "kept" && (address.what === "ask" || address.what === "thread"))
    const away = ALL.filter((name) => !STARTED_ON_THEIR_OWN.includes(name) && forwarded((PROCEDURES[name].addresses as (input: unknown) => Addressing)(inputOf(name))))
    const answers: (readonly [ProcedureName, string])[] = []
    for (const name of away) answers.push([name, outcomeOf(await handlers.find((one) => one.name === name)!.run(inputOf(name), APP, life.signal))])
    life.abort()
    const kept = away.filter((name) => PROCEDURES[name].silent === "kept")
    expect(kept.length).toBe(15)
    expect(answers).toEqual(away.map((name) => [name, PROCEDURES[name].silent === "kept" ? "waits" : REFUSED_AS[name] ?? "machine"]))
    expect(waits.listed().map((one) => [one.procedure, one.machine, one.hand])).toEqual(kept.map((name) => [name, devbox, { kind: "person" }]))
  })
})
