import { afterEach, describe, expect, test } from "bun:test"

import { ProgramName, RoleId, TendyId, type Hand, type Mailing } from "../../../../packages/protocol/src/index"
import { fakeProgram, type FakeProgram } from "../../../../packages/programs/src/fake"
import { NONE, tendGuidance, type LaunchPlan } from "../../../../packages/programs/src/index"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { fakeLookup, fakeRoster, type FakeRoster } from "../../../../packages/tend/src/testing/fakes"
import { FAKE_START, fakeWorld, type FakeWorld, type MemFiles } from "../../../../packages/world/src/fake"
import { parseMachineId, type MachineId, type World } from "../../../../packages/world/src/index"
import type { Woken } from "../tendies/index"
import { conversations, type Conversations, type TurnRow } from "../turns/index"
import { INLINE_BYTES, PREVIEW_CHARS, mail, type Mail } from "./index"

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
  readonly asked: { readonly by: Hand; readonly letter: Mailing }[]
  readonly life: AbortController
  readonly programs: Map<TendyId, FakeProgram>
  readonly woken: TendyId[]
  linkDownTo: MachineId | null
  wake: (tendy: TendyId) => Promise<Woken>
  mail: Mail
  open(entry: RosterEntry): Promise<FakeProgram>
  rows(entry: RosterEntry): Promise<readonly TurnRow[]>
  restart(): Promise<void>
}

const UNDER = "/tend/mail"

const machineOn = async (w: FakeWorld, id: MachineId, entries: readonly RosterEntry[], files: MemFiles): Promise<Machine> => {
  const world: World = { ...w.world, files }
  w.processes.script(HELPER, { kind: "ends", output: { exit: { kind: "code", code: 0 }, stdout: new Uint8Array(), stderr: new Uint8Array() } })
  const roster = fakeRoster(entries)
  const lookup = fakeLookup(roster)
  const asked: { readonly by: Hand; readonly letter: Mailing }[] = []
  const programs = new Map<TendyId, FakeProgram>()
  const opening = async (): Promise<{ readonly turns: Conversations; readonly life: AbortController; readonly mail: Mail }> => {
    const life = new AbortController()
    const turns = conversations(world, "/tend/turns", (tool) => tool, life.signal, () => undefined, async () => "no moves here")
    const made = mail({
      world,
      lookup,
      roles: { roles: () => [BUILDER, REVIEWER] },
      conversations: turns,
      wake: (tendy) => {
        machine.woken.push(tendy)
        return machine.wake(tendy)
      },
      asked: async (by, letter) => {
        asked.push({ by, letter })
        return machine.linkDownTo === null ? machine.mail.deliver(by, letter) : { kind: "waits", machine: machine.linkDownTo }
      },
      under: UNDER,
      machine: id,
      life: life.signal,
      report,
    })
    return { turns, life, mail: made }
  }
  let now = await opening()
  const machine: Machine = {
    id,
    files,
    world,
    roster,
    get turns() { return now.turns },
    get life() { return now.life },
    asked,
    programs,
    woken: [],
    linkDownTo: null,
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

const letter = (to: RosterEntry, body: string, key: string | null): Mailing => ({ to: to.id, body, key })

describe("send resolves the address, then asks the table's mail.deliver in the sender's hand", () => {
  test("the letter names the recipient by id, the body, and the key the caller gave", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    await home.open(MOSS)
    await home.mail.send(by(FERN), "soft moss", "the shelf is ready", "k-1")
    expect(home.asked).toEqual([{ by: by(FERN), letter: { to: MOSS.id, body: "the shelf is ready", key: "k-1" } }])
  })

  test("send mints nothing: a letter whose caller gave no key carries none", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    await home.open(MOSS)
    await home.mail.send(TEND, MOSS.id, "first", null)
    await home.mail.send(TEND, MOSS.id, "second", null)
    expect(home.asked).toEqual([{ by: TEND, letter: { to: MOSS.id, body: "first", key: null } }, { by: TEND, letter: { to: MOSS.id, body: "second", key: null } }])
  })

  test("a letter the table answers waits for a link is answered queued to its sender, waiting for that link to carry it to the recipient, in the words it had before", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    home.linkDownTo = "devbox" as MachineId
    const answer = await home.mail.send(by(FERN), "soft moss", "the shelf is ready", "k-1")
    expect([answer, home.asked.length]).toEqual([{ kind: "queued", condition: { waitsFor: `the link to devbox to carry it to ${MOSS.id}`, on: { kind: "delivery" } } }, 1])
  })

  test("the person, a role, an unknown, an ambiguous and an ended name are refused as before, and the table is never asked", async () => {
    const { home } = await oneMachine([FERN, MOSS, { ...REED, machine: HOME, name: "soft moss" }])
    home.roster.remove(REED.id)
    const answers = [
      await home.mail.send({ kind: "person" }, MOSS.id, "hi", null),
      await home.mail.send(by(FERN), "reviewer", "hi", null),
      await home.mail.send(by(FERN), "t-nobody", "hi", null),
      await home.mail.send(by(FERN), "the person", "hi", null),
      await home.mail.send(by(FERN), "t-reed", "hi", null),
    ]
    home.roster.put({ ...REED, machine: HOME, name: "soft moss" })
    const ambiguous = await home.mail.send(by(FERN), "soft moss", "hi", null)
    expect([...answers, ambiguous].map((one) => (one.kind === "refused" ? one.refusal.kind.kind : one.kind))).toEqual(["invalid", "invalid", "unknown", "invalid", "gone", "invalid"])
    expect(home.asked).toEqual([])
  })
})

describe("mail.deliver delivers a letter to a Tendy this daemon hosts", () => {
  test("a letter that arrives twice under one key is delivered once, and the second answers the first answer again", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    const first = await home.mail.deliver(by(FERN), letter(MOSS, "only once", "k-9"))
    const second = await home.mail.deliver(by(FERN), letter(MOSS, "only once", "k-9"))
    await settle()
    const mailed = { kind: "done", done: { mailed: MOSS.id } }
    expect([first, second, program.deliveries().map((one) => one.text)]).toEqual([mailed, mailed, ["Mail from quiet fern (t-fern):\n\nonly once"]] as never)
  })

  test("the words a letter shows for its sender are written here, from the hand that made the call: a Tendy by its name and id, one this daemon does not know by its id, Tend as Tend", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    await home.mail.deliver(by(FERN), letter(MOSS, "one", "k-1"))
    await home.mail.deliver({ kind: "tendy", tendy: TendyId.spelled("t-stranger") }, letter(MOSS, "two", "k-2"))
    await home.mail.deliver(TEND, letter(MOSS, "three", "k-3"))
    await settle()
    expect(program.deliveries().map((one) => one.text)).toEqual(["Mail from quiet fern (t-fern):\n\none", "Mail from t-stranger:\n\ntwo", "Mail from Tend:\n\nthree"])
  })

  test("a letter with no key writes no receipt and arrives each time it is delivered; one with a key keeps its receipt", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    const program = await home.open(MOSS)
    await home.mail.deliver(by(FERN), letter(MOSS, "no key", null))
    await home.mail.deliver(by(FERN), letter(MOSS, "no key", null))
    const keyless = await home.files.kind(`${UNDER}/${FERN.id}/sent`)
    await home.mail.deliver(by(FERN), letter(MOSS, "keyed", "k-7"))
    await settle()
    expect([keyless.kind, (await home.files.list(`${UNDER}/${FERN.id}/sent`)).length, program.deliveries().length]).toEqual(["missing", 1, 3])
  })

  test("a letter in the person's hand is refused: the person's words are never mail", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    await home.open(MOSS)
    expect(await home.mail.deliver({ kind: "person" }, letter(MOSS, "hi", "k-1"))).toMatchObject({ kind: "refused", refusal: { kind: { kind: "invalid" } } })
    expect(await home.rows(MOSS)).toEqual([])
  })

  test("a letter for a Tendy another machine hosts is refused naming this machine, and one that ended as gone", async () => {
    const { home } = await oneMachine([FERN, MOSS, REED])
    const away = await home.mail.deliver(by(FERN), letter(REED, "hi", "k-1"))
    home.roster.remove(MOSS.id)
    const ended = await home.mail.deliver(by(FERN), letter(MOSS, "hi", "k-2"))
    expect([away, ended.kind === "refused" && ended.refusal.kind.kind]).toEqual([{ kind: "refused", refusal: { kind: { kind: "unreachable" }, why: `${REED.id} is not hosted on ${HOME}, so mail to it is not delivered here` } }, "gone"])
  })
})

describe("a kept letter refused when it was asked again is told to whoever sent it", () => {
  const since = new Date(FAKE_START).toISOString()
  const gone = { kind: { kind: "gone" as const }, why: `${MOSS.id} has ended on devbox` }

  test("a Tendy hears it once as mail from Tend, saying to whom, since when it waited and why", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    await home.open(FERN)
    await home.mail.untold(by(FERN), letter(MOSS, "the shelf is ready", "k-4"), DEVBOX, since, gone)
    await home.mail.untold(by(FERN), letter(MOSS, "the shelf is ready", "k-4"), DEVBOX, since, gone)
    await settle()
    expect(mailRows(await home.rows(FERN))).toEqual([{ kind: "mail", from: TEND, words: `Mail from Tend:\n\nYour mail to ${MOSS.id}, kept since ${since} because the link to devbox gave no answer, was not delivered: ${MOSS.id} has ended on devbox.` }])
  })

  test("Tend's own letter is reported, since nobody reads Tend's mail", async () => {
    const { home } = await oneMachine([FERN, MOSS])
    await home.mail.untold(TEND, letter(MOSS, "your ask was answered", "k-5"), DEVBOX, since, gone)
    expect(reported).toEqual([`Tend's mail to ${MOSS.id}, kept since ${since} for devbox, was not delivered`])
    reported.length = 0
  })
})
