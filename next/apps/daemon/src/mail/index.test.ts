import { afterEach, describe, expect, test } from "bun:test"

import { ProgramName, RoleId, TendyId, type Answer, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { fakeProgram, type FakeProgram } from "../../../../packages/programs/src/fake"
import { NONE, tendGuidance, type LaunchPlan } from "../../../../packages/programs/src/index"
import { fakePipe, type FakePipe } from "../../../../packages/pipe/src/fake"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { fakeLookup, fakeRoster, type FakeRoster } from "../../../../packages/tend/src/testing/fakes"
import { FAKE_START, fakeWorld, memFiles, seededRandom, type FakeWorld, type MemFiles } from "../../../../packages/world/src/fake"
import { parseMachineId, type MachineId, type World } from "../../../../packages/world/src/index"
import { link, mintLinkCredential, serveLink, type Link, type Served } from "../link/index"
import { openWriter, type Writer } from "../state/index"
import type { Woken } from "../tendies/index"
import { conversations, type Conversations, type TurnRow } from "../turns/index"
import { COLLECT_EVERY_MS, INLINE_BYTES, MAIL_COLLECT, MAIL_DELIVER, PREVIEW_CHARS, mail, type Mail } from "./index"

const HOME = parseMachineId("home") as MachineId
const DEVBOX = parseMachineId("devbox") as MachineId
const HELPER = "/opt/tend/helper"
const BUILDER = RoleId.spelled("builder")
const REVIEWER = RoleId.spelled("reviewer")
const TEND: Hand = { kind: "tend" }
const reported: string[] = []
const report = (what: string): void => { reported.push(what) }

const lives: AbortController[] = []

afterEach(() => {
  lives.splice(0).forEach((life) => life.abort())
  expect(reported).toEqual([])
  reported.length = 0
})

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 20; tick += 1) await new Promise((resolve) => { setImmediate(resolve) })
}

const tendy = (id: string, name: string, machine: MachineId): RosterEntry => ({
  id: TendyId.spelled(id),
  name,
  role: BUILDER,
  parent: null,
  machine,
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  result: null,
})

const by = (entry: RosterEntry): Hand => ({ kind: "tendy", tendy: entry.id })

const FERN = tendy("t-fern", "quiet fern", HOME)
const MOSS = tendy("t-moss", "soft moss", HOME)
const REED = tendy("t-reed", "tall reed", DEVBOX)

let runs = 0

const plan = (): LaunchPlan => {
  runs += 1
  return {
    cwd: "/work/garden",
    folder: `/tend/runs/${runs}`,
    guidance: tendGuidance(),
    skills: [],
    route: { program: ProgramName.spelled("fake"), credential: { kind: "own" }, model: null, effort: null },
    mcp: { command: HELPER, args: ["mcp"], env: {} },
    hook: null,
    resume: null,
  }
}

type Machine = {
  readonly id: MachineId
  readonly files: MemFiles
  readonly world: World
  readonly roster: FakeRoster
  readonly turns: Conversations
  readonly writer: Writer
  readonly links: Map<MachineId, Link>
  readonly life: AbortController
  readonly programs: Map<TendyId, FakeProgram>
  readonly woken: TendyId[]
  wake: (tendy: TendyId) => Promise<Woken>
  mail: Mail
  open(entry: RosterEntry): Promise<FakeProgram>
  rows(entry: RosterEntry): Promise<readonly TurnRow[]>
  restart(): Promise<void>
}

const STATE = "/tend/state"
const UNDER = "/tend/mail"

const machineOn = async (w: FakeWorld, id: MachineId, entries: readonly RosterEntry[], files: MemFiles): Promise<Machine> => {
  const world: World = { ...w.world, files }
  w.processes.script(HELPER, { kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new Uint8Array(), stderr: new Uint8Array() } })
  const roster = fakeRoster(entries)
  const lookup = fakeLookup(roster)
  const links = new Map<MachineId, Link>()
  const programs = new Map<TendyId, FakeProgram>()
  const opening = async (): Promise<{ readonly turns: Conversations; readonly writer: Writer; readonly life: AbortController; readonly mail: Mail }> => {
    const life = new AbortController()
    const turns = conversations(world, "/tend/turns", (tool) => tool, life.signal, () => undefined, async () => "no moves here")
    const opened = await openWriter(world, STATE, `daemon ${id}`, [])
    if (opened.kind !== "opened") throw new Error(JSON.stringify(opened))
    const made = mail({
      world,
      lookup,
      roles: { roles: () => [BUILDER, REVIEWER] },
      conversations: turns,
      wake: (tendy) => {
        machine.woken.push(tendy)
        return machine.wake(tendy)
      },
      links: (machine) => links.get(machine) ?? null,
      writer: opened.writer,
      under: UNDER,
      machine: id,
      home: HOME,
      life: life.signal,
      report,
    })
    return { turns, writer: opened.writer, life, mail: made }
  }
  let now = await opening()
  const machine: Machine = {
    id,
    files,
    world,
    roster,
    get turns() { return now.turns },
    get writer() { return now.writer },
    get life() { return now.life },
    links,
    programs,
    woken: [],
    wake: async (tendy) => (now.turns.of(tendy) === null ? { kind: "asleep", why: "no program here" } : { kind: "awake" }),
    mail: now.mail,
    open: async (entry) => {
      const program = fakeProgram(ProgramName.spelled("fake"), NONE, world)
      const launch = await program.launch(plan(), now.life.signal)
      if (launch.kind !== "running") throw new Error(JSON.stringify(launch))
      now.turns.open(entry.id, launch.running, program.can())
      programs.set(entry.id, program)
      roster.put({ ...entry, state: { kind: "idle" } })
      await settle()
      return program
    },
    rows: async (entry) => (await now.turns.pages(entry.id).page(null)).rows.map((row) => row.row),
    restart: async () => {
      now.life.abort()
      await now.writer.close()
      now = await opening()
      machine.mail = now.mail
      await settle()
    },
  }
  return machine
}

const oneMachine = async (entries: readonly RosterEntry[]): Promise<{ readonly w: FakeWorld; readonly home: Machine }> => {
  const w = fakeWorld(FAKE_START)
  return { w, home: await machineOn(w, HOME, entries, w.files) }
}

const mailRows = (rows: readonly TurnRow[]): readonly TurnRow[] => rows.filter((row) => row.kind === "mail")

const pass = async (w: FakeWorld, ms: number): Promise<void> => {
  let gone = 0
  while (gone < ms) {
    const step = Math.min(1_000, ms - gone)
    w.clock.advance(step)
    gone += step
    await settle()
  }
}

describe("an address is read at the edge", () => {
  test("a Tendy is addressed by its id or by its name", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    expect(home.mail.address("t-moss")).toEqual({ kind: "address", tendy: MOSS.id })
    expect(home.mail.address("soft moss")).toEqual({ kind: "address", tendy: MOSS.id })
    expect(home.mail.address("Soft-Moss")).toEqual({ kind: "address", tendy: MOSS.id })
  })

  test("an address no live Tendy holds is gone once it ended, else unknown with the closest live ids", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    home.roster.remove(MOSS.id)
    expect(home.mail.address("t-moss")).toMatchObject({ kind: "refused", refusal: { kind: { kind: "gone" } } })
    expect(home.mail.address("t-fen")).toMatchObject({ kind: "refused", refusal: { kind: { kind: "unknown", closest: [FERN.id] } } })
    expect(await home.mail.send(by(FERN), "t-moss", "are you there", null)).toMatchObject({ kind: "refused", refusal: { kind: { kind: "gone" } } })
  })

  test("a name two Tendies share is refused naming both", async () => {
    const { home } = await oneMachine([FERN, { ...MOSS, name: "quiet fern" }])
    const answered = home.mail.address("quiet fern")
    expect(answered).toMatchObject({ kind: "refused", refusal: { kind: { kind: "invalid" } } })
    expect(answered.kind === "refused" && answered.refusal.why).toContain(`quiet fern (${FERN.id}), quiet fern (${MOSS.id})`)
  })

  test("mail to a role is refused, naming how to reach a Tendy, and mail to the person as an ask's", async () => {
    const { home } = await oneMachine([FERN])
    const role = await home.mail.send(by(FERN), "reviewer", "please look", null)
    expect(role).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: "reviewer is a role, not a Tendy: mail a Tendy by its name, as tendy.peers lists them" } })
    const person = home.mail.address("the person")
    expect(person).toMatchObject({ kind: "refused", refusal: { kind: { kind: "invalid" } } })
    expect(person.kind === "refused" && person.refusal.why).toContain("ask")
  })
})

describe("delivery is through the receiver's conversation", () => {
  test("mail to an idle Tendy starts its turn, shown as mail from the sender, and lives only in its transcript", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    expect(await home.mail.send(by(FERN), "soft moss", "the shelf is ready", null)).toEqual({ kind: "done", done: { mailed: MOSS.id } as never })
    await settle()
    expect(program.deliveries().map((delivery) => [delivery.mode, delivery.text])).toEqual([["prompt", `Mail from quiet fern (${FERN.id}):\n\nthe shelf is ready`]])
    expect(mailRows(await home.rows(MOSS))).toEqual([{ kind: "mail", from: by(FERN), words: `Mail from quiet fern (${FERN.id}):\n\nthe shelf is ready` }])
    expect(home.writer.doc().keys()).toEqual([])
  })

  test("mail to a Tendy in a turn waits its turn and goes in as the next one", async () => {
    const { w, home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    w.processes.script(HELPER, { kind: "runs" })
    program.play([{ kind: "call", tool: "shelf_peek" }])
    await home.turns.of(MOSS.id)!.deliver({ by: { kind: "person" }, words: "look into it", kind: "words" })
    await settle()
    expect(await home.mail.send(by(FERN), MOSS.id, "meanwhile", null)).toEqual({ kind: "done", done: { mailed: MOSS.id } as never })
    expect(program.deliveries().map((delivery) => delivery.text)).toEqual(["look into it"])
    w.processes.scriptArgs(HELPER, [], { kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new Uint8Array(), stderr: new Uint8Array() } })
    await settle()
    expect(program.deliveries().map((delivery) => delivery.text)).toEqual(["look into it", `Mail from quiet fern (${FERN.id}):\n\nmeanwhile`])
  })

  test("the person's words are never mail", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    await home.open(MOSS)
    expect(await home.mail.send({ kind: "person" }, MOSS.id, "hello", null)).toMatchObject({ kind: "refused", refusal: { kind: { kind: "invalid" } } })
    expect(await home.rows(MOSS)).toEqual([])
  })
})

describe("a key makes a send once", () => {
  test("the same sender and key delivers once and answers the first answer again", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    const first = await home.mail.send(by(FERN), MOSS.id, "once only", "k-1")
    await settle()
    await home.restart()
    expect(await home.mail.send(by(FERN), MOSS.id, "once only", "k-1")).toEqual(first)
    await settle()
    expect(program.deliveries().length).toBe(1)
  })

  test("two sends under one key at once deliver once", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    const both = await Promise.all([home.mail.send(by(FERN), MOSS.id, "racing", "k-2"), home.mail.send(by(FERN), MOSS.id, "racing", "k-2")])
    expect(both[0]).toEqual(both[1])
    await settle()
    expect(program.deliveries().length).toBe(1)
  })

  test("another body under a used key is refused, and another sender's same key is its own", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    await home.mail.send(by(FERN), MOSS.id, "first words", "k-3")
    expect(await home.mail.send(by(FERN), MOSS.id, "other words", "k-3")).toMatchObject({ kind: "refused", refusal: { kind: { kind: "invalid" } } })
    expect(await home.mail.send(TEND, MOSS.id, "other words", "k-3")).toMatchObject({ kind: "done" })
    await settle()
    expect(program.deliveries().length).toBe(2)
  })

  test("with no key, the same mail sent twice arrives twice", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    await home.mail.send(by(FERN), MOSS.id, "twice", null)
    await settle()
    await home.mail.send(by(FERN), MOSS.id, "twice", null)
    await settle()
    expect(program.deliveries().length).toBe(2)
  })
})

describe("long mail is an attachment", () => {
  test(`a body past ${INLINE_BYTES} bytes is written to a file in the receiver's folder, named with its first ${PREVIEW_CHARS} characters`, async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    const long = `ledger ${"x".repeat(INLINE_BYTES)}`
    expect(await home.mail.send(by(FERN), MOSS.id, long, null)).toMatchObject({ kind: "done" })
    await settle()
    const said = program.deliveries()[0]!.text
    const path = /in (\S+)\. It begins/.exec(said)?.[1] ?? ""
    expect(path.startsWith(`${UNDER}/${MOSS.id}/`)).toBe(true)
    expect(new TextDecoder().decode(await home.files.read(path))).toBe(long)
    expect(said.endsWith(long.slice(0, PREVIEW_CHARS))).toBe(true)
    expect(said.length).toBeLessThan(PREVIEW_CHARS + 300)
  })

  test(`a body of exactly ${INLINE_BYTES} bytes goes inline`, async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    const fits = "y".repeat(INLINE_BYTES)
    await home.mail.send(by(FERN), MOSS.id, fits, null)
    await settle()
    expect(program.deliveries()[0]!.text.endsWith(`\n\n${fits}`)).toBe(true)
  })
})

describe("mail for a Tendy with no run is parked in its folder", () => {
  test("it waits there and goes in once a conversation for it opens", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    expect(await home.mail.send(by(FERN), MOSS.id, "when you wake", null)).toMatchObject({ kind: "queued", condition: { on: { kind: "tendy" } } })
    expect((await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind).toBe("file")
    const program = await home.open(MOSS)
    await settle()
    expect(program.deliveries().map((delivery) => delivery.text)).toEqual([`Mail from quiet fern (${FERN.id}):\n\nwhen you wake`])
    expect((await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind).toBe("missing")
  })

  test("a Tendy that stays asleep when its wake is asked keeps the mail parked, and the answer says why", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const answer = await home.mail.send(by(FERN), MOSS.id, "when you wake", null)
    expect([home.woken, answer.kind === "queued" && answer.condition.waitsFor]).toEqual([[MOSS.id], `${MOSS.id} to have a run on ${HOME}: no program here`])
  })

  test("a daemon that stops before then loses none: the next one finds it again", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    await home.mail.send(by(FERN), MOSS.id, "first", null)
    await home.mail.send(by(FERN), MOSS.id, "second", null)
    await home.restart()
    const program = await home.open(MOSS)
    await settle()
    expect(program.deliveries().map((delivery) => delivery.text.split("\n\n")[1])).toEqual(["first", "second"])
    expect(await home.mail.send(by(FERN), MOSS.id, "third", null)).toMatchObject({ kind: "done" })
    await settle()
    expect(program.deliveries().map((delivery) => delivery.text.split("\n\n")[1])).toEqual(["first", "second", "third"])
  })
})

describe("mail wakes a Tendy that has no run", () => {
  test("the Tendy is woken and hears the mail as its first turn, once, and nothing is parked", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const opened: FakeProgram[] = []
    home.wake = async (tendy) => {
      if (tendy === MOSS.id && opened.length === 0) opened.push(await home.open(MOSS))
      return { kind: "awake" }
    }
    const answer = await home.mail.send(by(FERN), MOSS.id, "wake up", null)
    await settle()
    expect([answer, opened[0]!.deliveries().map((delivery) => delivery.text), mailRows(await home.rows(MOSS)).length]).toEqual([
      { kind: "done", done: { mailed: MOSS.id } as never },
      [`Mail from quiet fern (${FERN.id}):\n\nwake up`],
      1,
    ])
    expect((await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind).toBe("missing")
  })

  test("a Tendy whose conversation is still held is asked to wake too, since its run may have ended, and one that stays asleep has the mail parked", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    const asked: TendyId[] = []
    home.wake = async (tendy) => {
      asked.push(tendy)
      return { kind: "asleep", why: "its program is gone" }
    }
    const answer = await home.mail.send(by(FERN), MOSS.id, "still there?", null)
    await settle()
    expect([asked, answer.kind, program.deliveries().length, (await home.files.kind(`${UNDER}/${MOSS.id}/parked.json`)).kind]).toEqual([[MOSS.id], "queued", 0, "file"])
  })

  test("mail parked before is heard first, then the new mail, each once", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    await home.mail.send(by(FERN), MOSS.id, "first", null)
    await home.restart()
    const opened: FakeProgram[] = []
    home.wake = async () => {
      if (opened.length === 0) opened.push(await home.open(MOSS))
      return { kind: "awake" }
    }
    await home.mail.send(by(FERN), MOSS.id, "second", null)
    await settle()
    expect(opened[0]!.deliveries().map((delivery) => delivery.text.split("\n\n")[1])).toEqual(["first", "second"])
  })
})

type Pair = { readonly w: FakeWorld; readonly home: Machine; readonly devbox: Machine; readonly pipe: FakePipe }

const served = (machine: Machine): Served => ({
  call: async (stated, procedure, input, _signal, from) => {
    const hand: Hand = stated.kind === "person" ? stated : { kind: "machine", machine: from }
    if (procedure === MAIL_DELIVER) return { kind: "answered", value: (await machine.mail.deliver(hand, input)) as unknown as Json }
    if (procedure === MAIL_COLLECT) return { kind: "answered", value: (await machine.mail.collect(hand, input)) as unknown as Json }
    return { kind: "failed", why: `no ${procedure} here` }
  },
  frames: async function* (_from, signal) {
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }))
  },
})

const pair = async (): Promise<Pair> => {
  const w = fakeWorld(FAKE_START)
  const home = await machineOn(w, HOME, [FERN, MOSS, REED], w.files)
  const devbox = await machineOn(w, DEVBOX, [REED], memFiles())
  const pipe = fakePipe()
  const credential = mintLinkCredential({ random: seededRandom(7n) })
  const life = new AbortController()
  lives.push(life)
  void serveLink(pipe.serve(DEVBOX), HOME, credential, served(devbox), { clock: w.clock }, report, life.signal)
  home.links.set(DEVBOX, link(DEVBOX, pipe, credential, { clock: w.clock, ids: w.world.ids }, report, life.signal))
  await settle()
  return { w, home, devbox, pipe }
}

describe("mail between machines", () => {
  test("Home mails a Tendy on the far machine and it mails back; each arrives once though the courier collects twice", async () => {
    const { w, home, devbox } = await pair()
    const far = await devbox.open(REED)
    const near = await home.open(FERN)
    expect(await home.mail.send(by(FERN), "tall reed", "build the bed", null)).toMatchObject({ kind: "done" })
    await settle()
    expect(mailRows(await devbox.rows(REED))).toEqual([{ kind: "mail", from: by(FERN), words: `Mail from quiet fern (${FERN.id}):\n\nbuild the bed` }])
    expect(await devbox.mail.send(by(REED), FERN.id, "the bed is built", null)).toMatchObject({ kind: "queued", condition: { on: { kind: "delivery" } } })
    expect(devbox.writer.doc().keys().map(String)).toEqual(["mail/outbox"])
    const courier = new AbortController()
    const running = home.mail.courier(courier.signal)
    await pass(w, COLLECT_EVERY_MS * 2)
    courier.abort()
    await running
    expect(far.deliveries().length).toBe(1)
    expect(near.deliveries().map((delivery) => delivery.text)).toEqual([`Mail from tall reed (${REED.id}):\n\nthe bed is built`])
    expect(mailRows(await home.rows(FERN))).toEqual([{ kind: "mail", from: by(REED), words: `Mail from tall reed (${REED.id}):\n\nthe bed is built` }])
    expect(devbox.writer.doc().keys()).toEqual([])
  })

  test("a letter collected again by a Home that restarted before it said so is delivered once", async () => {
    const { w, home, devbox } = await pair()
    await devbox.open(REED)
    const near = await home.open(FERN)
    await devbox.mail.send(by(REED), FERN.id, "only once", null)
    const first = new AbortController()
    const once = home.mail.courier(first.signal)
    await pass(w, COLLECT_EVERY_MS)
    first.abort()
    await once
    await home.restart()
    const nearAgain = await home.open(FERN)
    const second = new AbortController()
    const again = home.mail.courier(second.signal)
    await pass(w, COLLECT_EVERY_MS * 2)
    second.abort()
    await again
    expect(near.deliveries().length).toBe(1)
    expect(nearAgain.deliveries()).toEqual([])
    expect(mailRows(await home.rows(FERN)).length).toBe(1)
  })

  test("while the link to a machine is down the courier does not try it and reports nothing", async () => {
    const { w, home, devbox, pipe } = await pair()
    const near = await home.open(FERN)
    await devbox.mail.send(by(REED), FERN.id, "sent while the link was down", null)
    pipe.cut(DEVBOX)
    pipe.refuse(DEVBOX, { kind: "unreachable" })
    await settle()
    const courier = new AbortController()
    const running = home.mail.courier(courier.signal)
    await pass(w, COLLECT_EVERY_MS * 3)
    const whileDown = [...reported]
    courier.abort()
    await running
    expect([whileDown, near.deliveries().length]).toEqual([[], 0])
  })

  test("the far machine's outbox survives its restart", async () => {
    const { w, home, devbox } = await pair()
    const near = await home.open(FERN)
    await devbox.mail.send(by(REED), FERN.id, "kept over a restart", null)
    await devbox.restart()
    const courier = new AbortController()
    const running = home.mail.courier(courier.signal)
    await pass(w, COLLECT_EVERY_MS)
    courier.abort()
    await running
    expect(near.deliveries().map((delivery) => delivery.text.split("\n\n")[1])).toEqual(["kept over a restart"])
  })

  test("a letter Home cannot deliver is told to its sender as mail from Tend", async () => {
    const { w, home, devbox } = await pair()
    const far = await devbox.open(REED)
    await devbox.mail.send(by(REED), "t-nobody", "anyone there", null)
    const courier = new AbortController()
    const running = home.mail.courier(courier.signal)
    await pass(w, COLLECT_EVERY_MS * 2)
    courier.abort()
    await running
    const rows = mailRows(await devbox.rows(REED))
    expect(rows.length).toBe(1)
    expect(rows[0]).toMatchObject({ kind: "mail", from: TEND })
    expect(rows[0]!.kind === "mail" && rows[0]!.words).toContain("Your mail to t-nobody was not delivered")
    expect(far.deliveries().length).toBe(1)
  })

  test("Home delivers a letter only from a sender the machine that handed it up hosts", async () => {
    const { w, home, devbox } = await pair()
    const near = await home.open(FERN)
    await devbox.writer.commit(() => new Map([[("mail/outbox" as never), { letters: [{ to: FERN.id, from: MOSS.id, body: "signed as moss", key: "forged" }] }]]))
    const courier = new AbortController()
    const running = home.mail.courier(courier.signal)
    await pass(w, COLLECT_EVERY_MS)
    courier.abort()
    await running
    expect(near.deliveries()).toEqual([])
    expect(reported).toEqual([`${DEVBOX} handed up mail from ${MOSS.id}, a Tendy it does not host`])
    reported.length = 0
  })

  test("only Home collects or forwards to a machine", async () => {
    const { devbox } = await pair()
    const stranger: Hand = { kind: "machine", machine: "laptop" }
    expect(await devbox.mail.collect(stranger, { done: [] })).toMatchObject({ kind: "refused", refusal: { kind: { kind: "denied" } } })
    expect(await devbox.mail.collect(by(REED), { done: [] })).toMatchObject({ kind: "refused", refusal: { kind: { kind: "denied" } } })
    expect(await devbox.mail.deliver(stranger, { to: REED.id, from: TEND, sender: "Tend", body: "hi", key: null })).toMatchObject({ kind: "refused", refusal: { kind: { kind: "denied" } } })
  })

  test("a letter the far machine's state document refused to keep is refused to its sender, never queued", async () => {
    const { devbox } = await pair()
    await devbox.writer.close()
    const answered: Answer = await devbox.mail.send(by(REED), FERN.id, "nowhere to keep it", null)
    expect(answered).toMatchObject({ kind: "refused", refusal: { kind: { kind: "unreachable" } } })
  })
})
