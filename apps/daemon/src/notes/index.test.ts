import { describe, expect, test } from "bun:test"

import { TendyId, type AskHeld, type Described, type Reading, type SourceBinding, type SourceRead } from "../../../../packages/protocol/src/index"
import { KIT_DESCRIBER } from "../../../../packages/kit/src/index"
import { describedBy, type Describing } from "../../../../packages/tend/src/describe"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import { openWriter, type Writer } from "../state/index"
import { notes, type Notes } from "./index"

const DIR = "/home/someone/tend/state"
const FERN = TendyId.spelled("t-fern")
const REED = TendyId.spelled("t-reed")
const AT = "2026-12-16T10:00:00.000Z"

const PLAN = [
  'root = Stack("stack", [release, started, decision, summary])',
  'release = Fact("release", "Release", "shop.change", "change=41", "state")',
  'started = Fact("started", "Started", "shop.jobs", "", "counts.started")',
  'decision = Fact("decision", "Decision", "garden.ask", "ask=ask-7", "state")',
  'summary = Cited("summary", ["release", "decision"], "Waiting for your decision before the release.")',
].join("\n")

const GARDEN = 'root = Stack("stack", [page])\npage = Stack("stack", [])'

type Bench = {
  readonly notes: Notes
  readonly values: Map<string, SourceRead>
  readonly asks: Map<string, AskHeld>
  readonly reads: () => number
  write(tendy: TendyId, describing: Describing): Promise<void>
}

const keyOf = (binding: SourceBinding): string => `${binding.name}?${new URLSearchParams(binding.params).toString()}`

const bench = async (): Promise<Bench> => {
  const opened = await openWriter(fakeWorld(FAKE_START).world, DIR, "notes test")
  if (opened.kind !== "opened") throw new Error("the state folder did not open")
  const writer: Writer = opened.writer
  const shown = new Map<TendyId, Described>([[FERN, { kind: "described", text: GARDEN, kit: 8 }], [REED, { kind: "described", text: GARDEN, kit: 8 }]])
  const values = new Map<string, SourceRead>()
  const asks = new Map<string, AskHeld>()
  let reads = 0
  const made = notes({
    clock: { now: () => Date.parse(AT) },
    describer: KIT_DESCRIBER,
    writer,
    described: (tendy) => shown.get(tendy) ?? { kind: "none" },
    readings: (_garden, sources): readonly Reading[] => {
      reads += 1
      return sources.flatMap((source) => {
        const read = values.get(keyOf(source))
        return read === undefined ? [] : [{ source, every: 60_000, read }]
      })
    },
    ask: (id) => asks.get(id) ?? null,
    published: (name) => name.startsWith("shop."),
    touched: () => {},
  })
  return {
    notes: made,
    values,
    asks,
    reads: () => reads,
    write: async (tendy, describing) => {
      await writer.commit((doc) => {
        const written = describedBy(KIT_DESCRIBER, (shown.get(tendy) as { text: string }).text, describing, { standingOf: () => "here", kept: () => [] })
        if (written.described === null) throw new Error(JSON.stringify(written.answer))
        shown.set(tendy, written.described)
        return made.written(doc, tendy, written.described, describing)
      })
    },
  }
}

const read = (value: Record<string, unknown>): SourceRead => ({ kind: "read", value: value as never, at: AT })

const plan = (statements: string = PLAN): Describing => ({ kind: "note", name: "plan", title: "Plan", statements })

describe("a note's live facts", () => {
  test("the sources a garden's notes read, each once however many Facts name it", async () => {
    const on = await bench()
    const many = Array.from({ length: 100 }, (_, at) => `f${at} = Fact("f${at}", "Release", "shop.change", "change=41", "state")`)
    await on.write(FERN, plan([`root = Stack("stack", [${many.map((_, at) => `f${at}`).join(", ")}, other])`, ...many, 'other = Fact("other", "Other", "shop.change", "change=42", "state")'].join("\n")))
    expect(on.notes.sources(FERN)).toEqual([{ name: "shop.change", params: { change: "41" } }, { name: "shop.change", params: { change: "42" } }])
  })

  test("pending before the first read, then each value with when it was read, and an Ask by its state", async () => {
    const on = await bench()
    on.asks.set("ask-7", { from: FERN, state: "open" })
    await on.write(FERN, plan())
    expect(on.notes.facts(FERN).facts.map((one) => [one.id, one.observed.kind])).toEqual([["release", "pending"], ["started", "pending"], ["decision", "now"]])
    on.values.set(keyOf({ name: "shop.change", params: { change: "41" } }), read({ state: "open" }))
    on.values.set(keyOf({ name: "shop.jobs", params: {} }), read({ counts: { started: 2 } }))
    expect(on.notes.facts(FERN).facts.map((one) => one.observed)).toEqual([
      { kind: "now", value: "open", at: AT },
      { kind: "now", value: "2", at: AT },
      { kind: "now", value: "waits on the person", at: null },
    ])
  })

  test("an answered or withdrawn Ask shows that, and an Ask of another garden shows nothing of it", async () => {
    const on = await bench()
    await on.write(FERN, plan())
    on.asks.set("ask-7", { from: FERN, state: "answered" })
    const answered = on.notes.facts(FERN).facts.find((one) => one.id === "decision")?.observed
    on.asks.set("ask-7", { from: FERN, state: "withdrawn" })
    const withdrawn = on.notes.facts(FERN).facts.find((one) => one.id === "decision")?.observed
    on.asks.set("ask-7", { from: REED, state: "open" })
    const others = on.notes.facts(FERN).facts.find((one) => one.id === "decision")?.observed
    expect([answered, withdrawn, others]).toEqual([
      { kind: "now", value: "answered", at: null },
      { kind: "now", value: "withdrawn", at: null },
      { kind: "unavailable", why: "ask-7 is not an ask of this garden" },
    ])
  })

  test("a source no toolkit publishes is unavailable, never pending forever", async () => {
    const on = await bench()
    await on.write(FERN, plan('root = Fact("gone", "Gone", "old.thing", "", "state")'))
    expect(on.notes.facts(FERN).facts.map((one) => one.observed)).toEqual([{ kind: "unavailable", why: "no toolkit in use publishes old.thing" }])
  })
})

describe("authored words on a note", () => {
  const releaseIs = (on: Bench, state: string): void => {
    on.values.set(keyOf({ name: "shop.change", params: { change: "41" } }), read({ state }))
  }

  test("stay current while what they cite stays, and are marked when a cited value changes, not when an uncited one does", async () => {
    const on = await bench()
    on.asks.set("ask-7", { from: FERN, state: "open" })
    releaseIs(on, "open")
    await on.write(FERN, plan())
    const first = on.notes.facts(FERN).cited
    on.values.set(keyOf({ name: "shop.jobs", params: {} }), read({ counts: { started: 2 } }))
    const unrelated = on.notes.facts(FERN).cited
    on.asks.set("ask-7", { from: FERN, state: "answered" })
    const answered = on.notes.facts(FERN).cited
    expect([first[0]?.cited, unrelated[0]?.cited, answered[0]?.cited]).toEqual([
      { kind: "current" },
      { kind: "current" },
      { kind: "stale", changed: [{ fact: "decision", label: "Decision", was: "waits on the person", now: "answered" }] },
    ])
  })

  test("writing another note certifies nothing, and rewriting the note itself takes the values it was written against now", async () => {
    const on = await bench()
    on.asks.set("ask-7", { from: FERN, state: "open" })
    releaseIs(on, "open")
    await on.write(FERN, plan())
    releaseIs(on, "closed")
    await on.write(FERN, { kind: "note", name: "other", title: "Other", statements: 'Markdown("Something else")' })
    const after = on.notes.facts(FERN).cited[0]?.cited.kind
    await on.write(FERN, plan())
    expect([after, on.notes.facts(FERN).cited[0]?.cited.kind]).toEqual(["stale", "current"])
  })

  test("words written before a cited value was first read take that first read as what they were written against, when it comes within minutes", async () => {
    const on = await bench()
    on.asks.set("ask-7", { from: FERN, state: "open" })
    await on.write(FERN, plan())
    const before = on.notes.facts(FERN).cited[0]?.cited
    on.values.set(keyOf({ name: "shop.change", params: { change: "41" } }), { kind: "read", value: { state: "open" }, at: "2026-12-16T10:01:00.000Z" })
    await on.notes.adopt()
    const adopted = on.notes.facts(FERN).cited[0]?.cited
    on.values.set(keyOf({ name: "shop.change", params: { change: "41" } }), { kind: "read", value: { state: "closed" }, at: "2026-12-16T10:02:00.000Z" })
    await on.notes.adopt()
    expect([before, adopted, on.notes.facts(FERN).cited[0]?.cited.kind]).toEqual([{ kind: "unverified", unread: ["Release"] }, { kind: "current" }, "stale"])
  })

  test("a first read that comes long after the words were written never certifies them", async () => {
    const on = await bench()
    on.asks.set("ask-7", { from: FERN, state: "open" })
    await on.write(FERN, plan())
    on.values.set(keyOf({ name: "shop.change", params: { change: "41" } }), { kind: "read", value: { state: "open" }, at: "2026-12-16T11:00:00.000Z" })
    await on.notes.adopt()
    on.values.set(keyOf({ name: "shop.change", params: { change: "41" } }), { kind: "read", value: { state: "open" }, at: "2026-12-16T11:01:00.000Z" })
    await on.notes.adopt()
    expect(on.notes.facts(FERN).cited[0]?.cited).toEqual({ kind: "unverified", unread: ["Release"] })
  })

  test("an erased note keeps nothing of what it was written against, so the same name written again starts fresh", async () => {
    const on = await bench()
    on.asks.set("ask-7", { from: FERN, state: "open" })
    releaseIs(on, "open")
    await on.write(FERN, plan())
    await on.write(FERN, { kind: "unnote", name: "plan" })
    expect([on.notes.facts(FERN), on.notes.sources(FERN)]).toEqual([{ facts: [], cited: [] }, []])
    releaseIs(on, "closed")
    await on.write(FERN, plan())
    expect(on.notes.facts(FERN).cited[0]?.cited).toEqual({ kind: "current" })
  })
})
