import { describe, expect, test } from "bun:test"

import type { RawLaunchSessionRecord, StateDocument } from "../state/state-document"
import { sessionRecordOf, stateDocumentOf, stationRecordOf } from "../test-support/documents"
import { gatedSessionChanges, gatedSessionsOf } from "./gated-sessions"

type Board = Pick<StateDocument, "stations" | "tendies" | "agents">

const session = (id: string, program: string | null, alive = true) => ({ id, callsign: `${id}-owl`, alive, ...(program === null ? {} : { run: { kind: "conversation", program } }) })
const board = (gated: readonly string[], stations: Record<string, (ReturnType<typeof session> & { parentId?: string })[]>, checker = "safety"): Board => stateDocumentOf({
  agents: { permissions: { checker, gated: [...gated], warnAfter: 3, stopAfter: 5 } } as never,
  stations: Object.entries(stations).map(([id, sessions]) => ({
    ...stationRecordOf(id),
    sessions: sessions.map((each) => sessionRecordOf(each.id, each as Partial<RawLaunchSessionRecord>)),
  })),
})

describe("the sessions a checker judges", () => {
  test("a conversation whose program's door is gated is listed with its station; one on an open door, a terminal and the checker's own are not", () => {
    const document = board(["claude-code"], { workers: [session("a", "claude-code"), session("b", "pi"), session("c", null)], safety: [session("r", "claude-code")] })
    expect(gatedSessionsOf(document, "safety")).toEqual([{ sessionId: "a", callsign: "a-owl", station: "workers" }])
  })

  test("a delegated child is listed with the session that delegated it", () => {
    const document = board(["tend"], { workers: [session("a", "pi"), { ...session("b", "pi"), parentId: "a" }] })
    expect(gatedSessionsOf(document, "safety")).toEqual([{ sessionId: "a", callsign: "a-owl", station: "workers" }, { sessionId: "b", callsign: "b-owl", station: "workers", parentId: "a" }])
  })

  test("a gated tend door lists every session, and another checker hears nothing", () => {
    const document = board(["tend"], { workers: [session("a", "pi"), session("c", null)] })
    expect(gatedSessionsOf(document, "safety")?.map((entry) => entry.sessionId)).toEqual(["a", "c"])
    expect(gatedSessionsOf(document, "elsewhere")).toBeNull()
  })

  test("a session that has ended or rests is not listed, and coming back lists it again", () => {
    let current = board(["pi"], { workers: [session("a", "pi"), session("b", "pi", false)] })
    expect(gatedSessionsOf(current, "safety")?.map((entry) => entry.sessionId)).toEqual(["a"])
    const listeners = new Set<(document: Board) => void>()
    let heard = 0
    gatedSessionChanges({ current: () => current, subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } } }, "safety").subscribe(() => { heard += 1 })
    current = board(["pi"], { workers: [session("a", "pi"), session("b", "pi", true)] })
    for (const listener of listeners) listener(current)
    expect(heard).toBe(1)
    expect(gatedSessionsOf(current, "safety")?.map((entry) => entry.sessionId)).toEqual(["a", "b"])
  })

  test("the change signal fires only when the list changes", () => {
    let current = board(["pi"], { workers: [session("a", "pi")] })
    const listeners = new Set<(document: Board) => void>()
    const write = (next: Board) => { current = next; for (const listener of listeners) listener(next) }
    let heard = 0
    gatedSessionChanges({ current: () => current, subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener) } } }, "safety").subscribe(() => { heard += 1 })
    write(board(["pi"], { workers: [session("a", "pi"), session("c", null)] }))
    expect(heard).toBe(0)
    write(board(["pi"], { workers: [session("a", "pi"), session("b", "pi")] }))
    expect(heard).toBe(1)
  })
})
