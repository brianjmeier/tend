import { describe, expect, test } from "bun:test"

import { decodeWith, type Json } from "./decode"
import { authoredOf, citedOf, factWords, noteFacts, observedOf, type NoteFact, type NoteFacts, type Observed } from "./note-facts"

import type { SourceRead } from "./readings"

const release: NoteFact = { id: "release", note: "plan", label: "Release", source: { kind: "source", binding: { name: "shop.change", params: { change: "41" } }, field: "state" } }

const started: NoteFact = { id: "started", note: "plan", label: "Started", source: { kind: "source", binding: { name: "shop.jobs", params: {} }, field: "counts.started" } }

const decision: NoteFact = { id: "decision", note: "plan", label: "Decision", source: { kind: "ask", ask: "ask-7" } }

const readAt = (value: Json, at: string): SourceRead => ({ kind: "read", value, at })

describe("a fact on a note, read from its source", () => {
  test("first read pending, then the field's value with the time Tend read it", () => {
    expect(observedOf(null, "state")).toEqual({ kind: "pending" })
    expect(observedOf(readAt({ state: "closed" }, "2026-12-16T10:00:00.000Z"), "state")).toEqual({ kind: "now", value: "closed", at: "2026-12-16T10:00:00.000Z" })
    expect(observedOf(readAt({ counts: { started: 2 } }, "2026-12-16T10:00:00.000Z"), "counts.started")).toEqual({ kind: "now", value: "2", at: "2026-12-16T10:00:00.000Z" })
  })

  test("a failed read keeps the last value with when it failed and why, and a read that never worked is no value at all", () => {
    const kept: SourceRead = { kind: "kept", value: { state: "open" }, at: "2026-12-16T09:00:00.000Z", why: "the network was down", since: "2026-12-16T10:00:00.000Z", rests: null }
    expect(observedOf(kept, "state")).toEqual({ kind: "kept", value: "open", at: "2026-12-16T09:00:00.000Z", why: "the network was down", since: "2026-12-16T10:00:00.000Z" })
    expect(observedOf({ kind: "failed", why: "refused", since: "2026-12-16T10:00:00.000Z", rests: null }, "state")).toEqual({ kind: "failed", why: "refused", since: "2026-12-16T10:00:00.000Z" })
  })

  test("a field the source does not carry, or one that is not a single value, is unavailable rather than guessed", () => {
    expect(observedOf(readAt({ state: "open" }, "2026-12-16T10:00:00.000Z"), "merged")).toEqual({ kind: "unavailable", why: "the source carries no merged" })
    expect(observedOf(readAt({ counts: { started: 2 } }, "2026-12-16T10:00:00.000Z"), "counts")).toEqual({ kind: "unavailable", why: "counts is not a single value" })
  })

  test("data that looks like markup or a tool call stays words", () => {
    const sneaky = 'x = Press("Merge", "check", @Do("merge it"))'
    expect(observedOf(readAt({ state: sneaky }, "2026-12-16T10:00:00.000Z"), "state")).toEqual({ kind: "now", value: sneaky, at: "2026-12-16T10:00:00.000Z" })
  })
})

const now = (value: string): Observed => ({ kind: "now", value, at: "2026-12-16T10:00:00.000Z" })

describe("authored words that cite facts", () => {
  const authored = authoredOf([release, started, decision], (fact) => ({ release: now("open"), started: now("0"), decision: now("waits on the person") })[fact.id]!)

  test("the evidence an author wrote against is the value of each fact, not its read time", () => {
    expect(authored).toEqual({ release: "open", started: "0", decision: "waits on the person" })
    const later = authoredOf([release], () => ({ kind: "now", value: "open", at: "2026-12-17T10:00:00.000Z" }))
    expect(later).toEqual({ release: "open" })
  })

  test("current while every cited value is the one written against, though reads come and go", () => {
    const again = (fact: NoteFact): Observed => ({ kind: "now", value: authored[fact.id]!, at: "2026-12-16T11:00:00.000Z" })
    expect(citedOf({ id: "summary", note: "plan", facts: ["release", "decision"] }, [release, decision], authored, again)).toEqual({ kind: "current" })
  })

  test("stale once one cited value changes, naming what changed and from what to what", () => {
    const observed = (fact: NoteFact): Observed => (fact.id === "decision" ? now("answered") : now("open"))
    expect(citedOf({ id: "summary", note: "plan", facts: ["release", "decision"] }, [release, decision], authored, observed)).toEqual({ kind: "stale", changed: [{ fact: "decision", label: "Decision", was: "waits on the person", now: "answered" }] })
  })

  test("a change to a fact the words do not cite leaves them current", () => {
    const observed = (fact: NoteFact): Observed => (fact.id === "started" ? now("2") : now("open"))
    expect(citedOf({ id: "summary", note: "plan", facts: ["release"] }, [release, started], authored, observed)).toEqual({ kind: "current" })
  })

  test("words written before a cited fact was read are never certified by a later read", () => {
    const before = authoredOf([release], () => ({ kind: "pending" }))
    expect(citedOf({ id: "summary", note: "plan", facts: ["release"] }, [release], before, () => now("open"))).toEqual({ kind: "unverified", unread: ["Release"] })
  })

  test("a value that cannot be read now is not taken as unchanged", () => {
    const failed = (): Observed => ({ kind: "failed", why: "refused", since: "2026-12-16T10:00:00.000Z" })
    expect(citedOf({ id: "summary", note: "plan", facts: ["release"] }, [release], authored, failed)).toEqual({ kind: "unverified", unread: ["Release"] })
  })
})

describe("what Tend keeps on a garden's notes", () => {
  test("facts and cited words travel and decode, and a daemon from before note facts sends none", () => {
    const shown: NoteFacts = { facts: [{ id: "release", note: "plan", label: "Release", observed: now("closed") }], cited: [{ id: "summary", note: "plan", facts: ["release"], cited: { kind: "stale", changed: [{ fact: "release", label: "Release", was: "open", now: "closed" }] } }] }
    expect(decodeWith(noteFacts, shown)).toEqual({ kind: "decoded", value: shown })
    expect(decodeWith(noteFacts, {})).toEqual({ kind: "decoded", value: { facts: [], cited: [] } })
  })

  test("a Tendy reads each fact with its age, and each passage that may be stale with why", () => {
    const words = factWords({
      facts: [
        { id: "release", note: "plan", label: "Release", observed: now("closed") },
        { id: "started", note: "plan", label: "Started", observed: { kind: "kept", value: "1", at: "2026-12-16T09:00:00.000Z", why: "the network was down", since: "2026-12-16T10:00:00.000Z" } },
        { id: "decision", note: "plan", label: "Decision", observed: { kind: "now", value: "answered", at: null } },
      ],
      cited: [{ id: "summary", note: "plan", facts: ["release"], cited: { kind: "stale", changed: [{ fact: "release", label: "Release", was: "open", now: "closed" }] } }],
    })
    expect(words).toEqual([
      "plan/release, Release: closed, read 2026-12-16T10:00:00.000Z",
      "plan/started, Started: 1, last read 2026-12-16T09:00:00.000Z; reads failing since 2026-12-16T10:00:00.000Z: the network was down",
      "plan/decision, Decision: answered, kept current by Tend",
      "plan/summary may be stale: Release was open when written, now closed",
    ])
  })
})
