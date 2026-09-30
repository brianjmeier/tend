import { describe, expect, test } from "bun:test"

import { textName } from "./block"
import { EMPTY_STATE, type State } from "./memory"
import { askRowSpec, askSpec, decodeSpec, encodeSpec, heardSpecs, heardWithdraws, specLinesOf, specRequestOfTitle, withdrawingSpecs, withdrawOpeningsOf } from "./spec"

const NOW = Date.parse("2026-09-30T10:00:00Z")
const ROW = { id: "l-1", name: textName("Fold the intake notes", false), at: NOW, isParked: false, isFiling: false, reason: "" }
const day: State = { ...EMPTY_STATE, later: [ROW] }
const FILED = { item: { kind: "ticket", id: "t-9", key: "ONE-9", title: "Fold the intake notes", isDone: false, url: "", repository: "" }, source: "Tracker · ONE", sessionId: "s-spec" }

describe("a spec Day asks of Backlog", () => {
  test("the assistant's is keyed by its title, so asking again reopens the same request", () => {
    const asked = askSpec(day, { id: specRequestOfTitle("Intake notes"), title: "  Intake notes ", notes: "  ", later: "" }, NOW)
    expect(asked.request).toEqual({ id: specRequestOfTitle("Intake notes"), kind: "file-and-spec", input: { title: "Intake notes" } })
    expect(asked.state.specs).toMatchObject([{ state: "asked", title: "Intake notes", later: "" }])
    expect(asked.state.log.at(-1)!.what).toBe("asked Backlog to spec · Intake notes")
    expect(askSpec(asked.state, { id: specRequestOfTitle("Intake notes"), title: "Intake notes", later: "" }, NOW).state.specs).toHaveLength(1)
  })

  test("once specced, asking again is refused, saying where it is", () => {
    const asked = askRowSpec(day, "l-1", NOW)
    const heard = heardSpecs(asked.state, new Map([["spec-l-1", { state: "settled" as const, result: FILED, at: "" }]]), NOW)
    expect(heard.heard).toEqual(["spec-l-1"])
    expect(heard.state.later[0]!.name).toMatchObject({ kind: "ticket", key: "ONE-9" })
    expect(heard.state.log.at(-1)).toMatchObject({ what: "Backlog specs · ONE-9 · Fold the intake notes", refers: { kind: "session", id: "s-spec" } })
    expect(() => askSpec(heard.state, { id: "spec-l-1", title: "Fold the intake notes", later: "l-1" }, NOW)).toThrow("is filed as ONE-9")
  })

  test("a row that is not an idea is not specced from Day", () => {
    const ticket = { ...ROW, name: { kind: "ticket" as const, id: "t-1", key: "ONE-1", title: "A ticket", isDone: false } }
    expect(() => askRowSpec({ ...day, later: [ticket] }, "l-1", NOW)).toThrow("already a ticket")
    expect(() => askRowSpec({ ...day, later: [{ ...ROW, purpose: "afk" }] }, "l-1", NOW)).toThrow("AFK")
  })

  test("an answer with no ticket is a refusal; a pending one is left to wait", () => {
    const asked = askRowSpec(day, "l-1", NOW)
    expect(heardSpecs(asked.state, new Map(), NOW)).toEqual({ state: asked.state, heard: [] })
    const heard = heardSpecs(asked.state, new Map([["spec-l-1", { state: "settled" as const, result: { item: null, source: "" }, at: "" }]]), NOW)
    expect(heard.state.specs[0]).toMatchObject({ state: "refused", reason: "Backlog answered with no ticket and no conversation." })
    expect(heard.state.later[0]!.name.kind).toBe("text")
  })

  test("the assistant reads a spec as open with Brian until Backlog publishes its ticket Specced (ruling 6)", () => {
    const spec = { id: "spec-l-1", title: "Fold the intake notes", later: "l-1", state: "speccing" as const, key: "ONE-9", sessionId: "s-spec", reason: "", at: NOW }
    expect(specLinesOf([spec])).toEqual(["ONE-9 · Fold the intake notes · Backlog's spec conversation s-spec is open with Brian"])
    const items = { source: "Tracker · ONE", publishedAt: NOW, items: [{ kind: "ticket" as const, id: "t-9", key: "ONE-9", title: "Fold the intake notes", isDone: false, url: "", repository: "", spec: "specced" as const }] }
    expect(specLinesOf([spec], items)).toEqual(["ONE-9 · Fold the intake notes · Specced"])
  })

  test("reads back as written", () => {
    const spec = { id: "spec-l-1", title: "x", later: "l-1", state: "speccing" as const, key: "ONE-9", sessionId: "s-spec", reason: "", at: NOW }
    expect(decodeSpec(JSON.parse(JSON.stringify(encodeSpec(spec))))).toEqual(spec)
    expect(() => decodeSpec({ id: "x" })).toThrow("spec Day asked")
  })
})

describe("a spec Brian took back (needs-you rulings: every Take undoes)", () => {
  const settled = (result: unknown) => ({ state: "settled" as const, result, at: "" })
  const speccing = heardSpecs(askSpec(day, { id: "spec-a", title: "Intake notes", later: "" }, NOW).state, new Map([["spec-a", settled(FILED)]]), NOW).state

  test("one Backlog filed is asked back by its key, and forgotten once Backlog withdrew it", () => {
    const back = { ...speccing, specs: withdrawingSpecs(speccing.specs, ["spec-a"]) }
    expect(withdrawOpeningsOf(back)).toEqual([{ id: "withdraw-spec-a", kind: "withdraw-ticket", input: { key: "ONE-9" } }])
    const heard = heardWithdraws(back, new Map([["withdraw-spec-a", settled({ withdrawn: "ONE-9" })]]), NOW)
    expect(heard.heard).toEqual(["withdraw-spec-a"])
    expect(heard.state.specs).toEqual([])
    expect(heard.state.log.at(-1)!.what).toBe("Backlog withdrew ONE-9 · Intake notes")
  })

  test("one Backlog has not answered yet waits for its key, then is asked back; one Backlog refused is forgotten at once", () => {
    const asked = askSpec(day, { id: "spec-a", title: "Intake notes", later: "" }, NOW).state
    const back = { ...asked, specs: withdrawingSpecs(asked.specs, ["spec-a"]) }
    expect(withdrawOpeningsOf(back)).toEqual([])
    const filed = heardSpecs(back, new Map([["spec-a", settled(FILED)]]), NOW)
    expect(filed.state.specs).toMatchObject([{ state: "withdrawing", key: "ONE-9" }])
    expect(withdrawOpeningsOf(filed.state).map((opening) => opening.id)).toEqual(["withdraw-spec-a"])
    const refused = heardSpecs(back, new Map([["spec-a", { state: "refused" as const, refusal: "No such repository.", at: "" }]]), NOW)
    expect(refused.state.specs).toEqual([])
  })

  test("a withdraw Backlog refused stays, with its words, and is not asked again; asking the same spec again waits until it is gone", () => {
    const back = { ...speccing, specs: withdrawingSpecs(speccing.specs, ["spec-a"]) }
    const refused = heardWithdraws(back, new Map([["withdraw-spec-a", { state: "refused" as const, refusal: "It was not filed for Day.", at: "" }]]), NOW)
    expect(refused.state.specs).toMatchObject([{ state: "withdrawing", key: "", reason: "It was not filed for Day." }])
    expect(withdrawOpeningsOf(refused.state)).toEqual([])
    expect(() => askSpec(back, { id: "spec-a", title: "Intake notes", later: "" }, NOW)).toThrow("Backlog is taking it back")
  })
})
