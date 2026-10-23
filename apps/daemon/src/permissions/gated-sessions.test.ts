import { describe, expect, test } from "bun:test"

import type { StateDocument } from "../state/state-document"
import { gatedSessionChanges, gatedSessionsOf } from "./gated-sessions"

type Board = Pick<StateDocument, "stations" | "agents">

const session = (id: string, program: string | null) => ({ id, callsign: `${id}-owl`, ...(program === null ? {} : { run: { kind: "conversation", program } }) })
const board = (gated: readonly string[], stations: Record<string, ReturnType<typeof session>[]>, checker = "safety"): Board => ({
  agents: { permissions: { checker, gated: [...gated], warnAfter: 3, stopAfter: 5 } },
  stations: Object.entries(stations).map(([id, sessions]) => ({ id, sessions })),
} as never)

describe("the sessions a checker judges", () => {
  test("a conversation whose program's door is gated is listed with its station; one on an open door, a terminal and the checker's own are not", () => {
    const document = board(["claude-code"], { workers: [session("a", "claude-code"), session("b", "pi"), session("c", null)], safety: [session("r", "claude-code")] })
    expect(gatedSessionsOf(document, "safety")).toEqual([{ sessionId: "a", callsign: "a-owl", station: "workers" }])
  })

  test("a gated tend door lists every session, and another checker hears nothing", () => {
    const document = board(["tend"], { workers: [session("a", "pi"), session("c", null)] })
    expect(gatedSessionsOf(document, "safety")?.map((entry) => entry.sessionId)).toEqual(["a", "c"])
    expect(gatedSessionsOf(document, "elsewhere")).toBeNull()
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
