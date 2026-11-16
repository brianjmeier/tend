import { afterEach, describe, expect, test } from "bun:test"

import { AskId, RoleId, TendyId, type Answer, type Ask, type Hand, type Json } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { fakeLookup, fakeRoster, type FakeRoster } from "../../../../packages/tend/src/testing/fakes"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import { parseMachineId, type MachineId } from "../../../../packages/world/src/index"
import { openWriter, parsePartKey, type PartKey, type Writer } from "../state/index"
import { ASKS_KEPT, openAsks, type Asks, type AsksOptions } from "./index"

const MAC = parseMachineId("mac") as MachineId
const BUILDER = RoleId.spelled("builder")
const STATE = "/tend/state"
const TEND: Hand = { kind: "tend" }
const reported: string[] = []
const lives: AbortController[] = []

afterEach(() => {
  lives.splice(0).forEach((life) => life.abort())
  expect(reported).toEqual([])
  reported.length = 0
})

const entry = (id: string, name: string): RosterEntry => ({ id: TendyId.spelled(id), name, role: BUILDER, parent: null, machine: MAC, worktree: null, state: { kind: "idle" }, helping: null, result: null })

const FERN = entry("t-fern", "quiet fern")
const MOSS = entry("t-moss", "soft moss")

const handOf = (tendy: RosterEntry): Hand => ({ kind: "tendy", tendy: tendy.id })

type Sent = { readonly from: Hand; readonly to: TendyId; readonly body: string; readonly key: string }

type Mailer = { readonly sent: Sent[]; send: AsksOptions["mail"] }

const recording = (): Mailer => {
  const sent: Sent[] = []
  return { sent, send: async (from, to, body, key) => { sent.push({ from, to, body, key }); return done("mailed", to) } }
}

const failing: AsksOptions["mail"] = async () => {
  throw new Error("the mail owner fell over")
}

type Bench = {
  readonly fake: FakeWorld
  readonly roster: FakeRoster
  readonly writer: Writer
  readonly asks: Asks
  readonly touches: () => number
}

const opened = async (fake: FakeWorld, roster: FakeRoster, mail: AsksOptions["mail"]): Promise<Bench> => {
  const life = new AbortController()
  lives.push(life)
  const writing = await openWriter(fake.world, STATE, "the asks test", [])
  if (writing.kind !== "opened") throw new Error(JSON.stringify(writing))
  let touched = 0
  const made = await openAsks({ world: fake.world, writer: writing.writer, lookup: fakeLookup(roster), mail, touched: () => { touched += 1 }, report: (what) => { reported.push(what) }, life: life.signal })
  if (made.kind === "refused") throw new Error(made.why)
  return { fake, roster, writer: writing.writer, asks: made.asks, touches: () => touched }
}

const bench = async (mail: AsksOptions["mail"]): Promise<Bench> => opened(fakeWorld(FAKE_START), fakeRoster([FERN, MOSS]), mail)

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 20; tick += 1) await new Promise((resolve) => { setImmediate(resolve) })
}

const askOf = (from: RosterEntry, wait: Ask["wait"]): Ask => ({
  id: AskId.spelled("ask-named-by-the-tool"),
  from: from.id,
  context: "choosing when refunds go out",
  questions: [{ question: "Ship the refunds page nightly?", options: [{ label: "Nightly", consequence: "it runs at midnight", lean: true, whole: null }, { label: "Hourly", consequence: "it runs every hour", lean: false, whole: null }] }],
  wait,
  raisedAt: "2020-01-01T00:00:00.000Z",
  answerBy: "2020-01-01T01:00:00.000Z",
  field: { kind: "choice" },
})

const BLOCKS: Ask["wait"] = { kind: "blocks" }

const idOf = (answer: Answer): AskId => {
  if (answer.kind !== "queued" || answer.condition.on.kind !== "asks") throw new Error(`not queued on an ask: ${JSON.stringify(answer)}`)
  return answer.condition.on.asks[0]!
}

const raised = async (b: Bench, by: RosterEntry, wait: Ask["wait"]): Promise<AskId> => idOf(await b.asks.raise(handOf(by), askOf(by, wait)))

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const partOf = (writer: Writer, id: AskId): Json | null => writer.doc().part(parsePartKey(`asks/${id}`) as PartKey)

const NOW = new Date(FAKE_START).toISOString()

describe("raising an ask", () => {
  test("Tend mints the id and names the asker by the hand that raised it, whatever the ask says; the ask is kept before the answer returns, and waits on the person", async () => {
    const b = await bench(recording().send)
    b.fake.clock.advance(60_000)
    const answer = await b.asks.raise(handOf(FERN), { ...askOf(MOSS, BLOCKS) })
    const id = idOf(answer)
    expect(answer).toEqual({ kind: "queued", condition: { waitsFor: "the person to answer", on: { kind: "asks", asks: [id] } } })
    expect(id).not.toBe("ask-named-by-the-tool" as AskId)
    expect(partOf(b.writer, id)).not.toBeNull()
    expect(b.asks.open()).toEqual([{ ...askOf(MOSS, BLOCKS), id, from: FERN.id, raisedAt: new Date(FAKE_START + 60_000).toISOString() }])
  })

  test("a hand that is not a Tendy raises nothing", async () => {
    const b = await bench(recording().send)
    for (const by of [TEND, { kind: "person" } as const]) expect(kindOf(await b.asks.raise(by, askOf(FERN, BLOCKS)))).toBe("denied")
    expect(b.asks.open()).toEqual([])
  })

  test("open asks are listed oldest first, and every change of an ask moves the pulse", async () => {
    const b = await bench(recording().send)
    const first = await raised(b, FERN, BLOCKS)
    b.fake.clock.advance(1_000)
    const second = await raised(b, MOSS, BLOCKS)
    const third = await raised(b, FERN, BLOCKS)
    const before = b.touches()
    await b.asks.withdraw(handOf(MOSS), second, "found it")
    expect(b.asks.open().map((ask) => ask.id)).toEqual([first, third])
    expect(b.touches()).toBeGreaterThan(before)
    expect(before).toBeGreaterThanOrEqual(3)
  })
})

describe("answering an ask", () => {
  test("the person's answer settles it at once: it leaves the list, undo ends when it is given, and the asker is told once, by mail from Tend under a key of the ask's id", async () => {
    const mail = recording()
    const b = await bench(mail.send)
    const id = await raised(b, FERN, BLOCKS)
    b.fake.clock.advance(5 * 60_000)
    const at = new Date(FAKE_START + 5 * 60_000).toISOString()
    expect(await b.asks.answer({ ask: id, values: ["Hourly"] })).toEqual({ kind: "answered", answered: { ask: id, by: "person", at, values: ["Hourly"], undoUntil: at } })
    await settle()
    expect(b.asks.open()).toEqual([])
    expect(mail.sent).toEqual([
      {
        from: TEND,
        to: FERN.id,
        key: `ask-answer-${id}`,
        body: [`[tend answer] ${id} — asked ${NOW.slice(11, 16)} UTC, while: choosing when refunds go out`, "1. Ship the refunds page nightly? → Hourly"].join("\n"),
      },
    ])
    expect(partOf(b.writer, id)).toMatchObject({ state: { kind: "answered", letter: { handed: true } } })
  })

  test("an answer to an ask raised on an assumption tells the asker what it assumed, and to check the work that relied on it", async () => {
    const mail = recording()
    const b = await bench(mail.send)
    const id = await raised(b, FERN, { kind: "assumption", assumption: "nightly is fine" })
    await b.asks.answer({ ask: id, values: ["Nightly"] })
    await settle()
    expect(mail.sent.map((one) => one.body.split("\n").slice(1))).toEqual([
      ["1. Ship the refunds page nightly? → Nightly", "You went on assuming: nightly is fine.", "Check the work since then that relied on this, redo what the answer changes, and say what changed."],
    ])
  })

  test("a value that is not one of a question's labels, or not one value for each question, is refused naming the labels, and the ask stays open", async () => {
    const mail = recording()
    const b = await bench(mail.send)
    const id = await raised(b, FERN, BLOCKS)
    const wrong = await b.asks.answer({ ask: id, values: ["Weekly"] })
    const many = await b.asks.answer({ ask: id, values: ["Nightly", "Hourly"] })
    expect(wrong).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: `"Weekly" is not an answer to "Ship the refunds page nightly?": answer Nightly or Hourly` } })
    expect(many).toEqual({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: `${id} asks 1 question, so it takes 1 value, not 2` } })
    expect(b.asks.open().map((ask) => ask.id)).toEqual([id])
    expect(mail.sent).toEqual([])
  })

  test("an ask that is settled stays settled: a second answer is gone, saying how it was settled; an ask never raised is unknown", async () => {
    const b = await bench(recording().send)
    const id = await raised(b, FERN, BLOCKS)
    await b.asks.answer({ ask: id, values: ["Nightly"] })
    const again = await b.asks.answer({ ask: id, values: ["Hourly"] })
    const never = await b.asks.answer({ ask: AskId.spelled("ask-never"), values: ["Hourly"] })
    expect(again).toEqual({ kind: "refused", refusal: { kind: { kind: "gone" }, why: `${id} was answered at ${NOW}, and the answer has gone to quiet fern` } })
    expect(never.kind === "refused" ? never.refusal.kind.kind : never.kind).toBe("unknown")
  })

  test("undo is refused in words: an answer goes at once", async () => {
    const b = await bench(recording().send)
    const id = await raised(b, FERN, BLOCKS)
    const open = await b.asks.undo(id)
    await b.asks.answer({ ask: id, values: ["Nightly"] })
    expect(await b.asks.undo(id)).toEqual({ kind: { kind: "gone" }, why: "the answer has already gone to quiet fern" })
    expect(open).toEqual({ kind: { kind: "invalid" }, why: `${id} has no answer to take back` })
  })
})

describe("withdrawing and closing an ask", () => {
  test("withdraw is the raiser's alone, settles the ask and mails nobody; a second withdraw is gone", async () => {
    const mail = recording()
    const b = await bench(mail.send)
    const id = await raised(b, FERN, BLOCKS)
    const other = await b.asks.withdraw(handOf(MOSS), id, "mine now")
    const own = await b.asks.withdraw(handOf(FERN), id, "found it in the docs")
    const again = await b.asks.withdraw(handOf(FERN), id, "again")
    const answered = await b.asks.answer({ ask: id, values: ["Nightly"] })
    await settle()
    expect([other, own]).toEqual([refused("denied", `${id} is quiet fern's to withdraw; another Tendy closes it, saying why`), done("withdrawn", id)])
    expect([again, answered]).toEqual([refused("gone", `${id} was withdrawn by quiet fern: found it in the docs`), { kind: "refused", refusal: { kind: { kind: "gone" }, why: `${id} was withdrawn by quiet fern: found it in the docs` } }])
    expect([b.asks.open(), mail.sent]).toEqual([[], []])
  })

  test("another Tendy's close needs a why, settles the ask as closed, and the asker is told in the closer's own hand with what it said was answered elsewhere", async () => {
    const mail = recording()
    const b = await bench(mail.send)
    const id = await raised(b, FERN, { kind: "assumption", assumption: "nightly is fine" })
    const bare = await b.asks.close(handOf(MOSS), id, " ", null)
    const closed = await b.asks.close(handOf(MOSS), id, "answered in the thread", "the person said hourly")
    const again = await b.asks.close(handOf(MOSS), id, "again", null)
    await settle()
    expect([kindOf(bare), closed, again]).toEqual(["invalid", done("closed", id), refused("gone", `${id} was closed by soft moss: answered in the thread`)])
    expect(mail.sent).toEqual([
      {
        from: handOf(MOSS),
        to: FERN.id,
        key: `ask-closed-${id}`,
        body: [`[closed ask] ${id} — asked ${NOW.slice(11, 16)} UTC, while: choosing when refunds go out`, "Closed by soft moss: answered in the thread", "Answered elsewhere: the person said hourly", "You went on assuming: nightly is fine."].join("\n"),
      },
    ])
  })

  test("a close by the raiser withdraws its own ask, and a close by a hand that is not a Tendy is denied", async () => {
    const mail = recording()
    const b = await bench(mail.send)
    const id = await raised(b, FERN, BLOCKS)
    const byTend = await b.asks.close(TEND, id, "stale", null)
    const own = await b.asks.close(handOf(FERN), id, "found it", null)
    expect([kindOf(byTend), own, mail.sent]).toEqual(["denied", done("withdrawn", id), []])
  })

  test("an ask never raised is unknown to withdraw and to close", async () => {
    const b = await bench(recording().send)
    const never = AskId.spelled("ask-never")
    expect([kindOf(await b.asks.withdraw(handOf(FERN), never, "x")), kindOf(await b.asks.close(handOf(MOSS), never, "x", null))]).toEqual(["unknown", "unknown"])
  })
})

describe("when the asker ends", () => {
  test("its open asks are closed by Tend, mailing nobody, and an answer to one is refused naming the Tendy that ended", async () => {
    const mail = recording()
    const b = await bench(mail.send)
    const id = await raised(b, FERN, BLOCKS)
    const kept = await raised(b, MOSS, BLOCKS)
    b.roster.remove(FERN.id)
    await settle()
    const answered = await b.asks.answer({ ask: id, values: ["Nightly"] })
    expect(b.asks.open().map((ask) => ask.id)).toEqual([kept])
    expect(answered).toEqual({ kind: "refused", refusal: { kind: { kind: "gone" }, why: `${id} was closed when quiet fern, which asked it, ended` } })
    expect(mail.sent).toEqual([])
  })
})

describe("what is kept", () => {
  test(`the newest ${ASKS_KEPT} settled asks are kept, and older ones are dropped when one settles`, async () => {
    const b = await bench(recording().send)
    const ids: AskId[] = []
    for (let n = 0; n <= ASKS_KEPT; n += 1) {
      const id = await raised(b, FERN, BLOCKS)
      await b.asks.withdraw(handOf(FERN), id, "not needed")
      ids.push(id)
    }
    expect(partOf(b.writer, ids[0]!)).toBeNull()
    expect(partOf(b.writer, ids[1]!)).not.toBeNull()
    expect(kindOf(await b.asks.withdraw(handOf(FERN), ids[0]!, "again"))).toBe("unknown")
  })

  test("after a restart on the same state an open ask is listed again, and an answer whose letter was not handed to mail is handed over once when it resumes", async () => {
    const fake = fakeWorld(FAKE_START)
    const roster = fakeRoster([FERN, MOSS])
    const first = await opened(fake, roster, failing)
    const open = await raised(first, FERN, BLOCKS)
    const answeredId = await raised(first, MOSS, BLOCKS)
    await first.asks.answer({ ask: answeredId, values: ["Nightly"] })
    await settle()
    expect(reported.splice(0)).toEqual([`the answer to ${answeredId} was not handed to mail`])
    await first.asks.stop()
    await first.writer.close()
    const mail = recording()
    const second = await opened(fake, roster, mail.send)
    await settle()
    const beforeResume = mail.sent.length
    second.asks.resume()
    await settle()
    second.asks.resume()
    await settle()
    expect(second.asks.open().map((ask) => ask.id)).toEqual([open])
    expect([beforeResume, mail.sent.map((one) => [one.to, one.key])]).toEqual([0, [[MOSS.id, `ask-answer-${answeredId}`]]])
    expect(partOf(second.writer, answeredId)).toMatchObject({ state: { kind: "answered", letter: { handed: true } } })
  })
})

describe("a Tendy that waits on the person", () => {
  test("is waiting on its oldest open ask that blocks, from when it was raised; an assumption does not hold it", async () => {
    const b = await bench(recording().send)
    await raised(b, FERN, { kind: "assumption", assumption: "nightly" })
    b.fake.clock.advance(1_000)
    const blocking = await raised(b, FERN, BLOCKS)
    b.fake.clock.advance(1_000)
    await raised(b, FERN, BLOCKS)
    await raised(b, MOSS, { kind: "assumption", assumption: "hourly" })
    expect([b.asks.waiting(FERN.id), b.asks.waiting(MOSS.id)]).toEqual([{ ask: blocking, since: new Date(FAKE_START + 1_000).toISOString() }, null])
  })
})
