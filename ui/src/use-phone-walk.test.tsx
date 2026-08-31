import "./test-dom"

import { describe, expect, test } from "bun:test"
import { renderHook } from "@testing-library/react"

import type { TendBoardContext, TendBoardSession } from "./client"
import type { PhoneHistoryPort } from "./phone-route"
import { usePhoneWalk } from "./use-phone-walk"

/** A history the test winds by hand: entries stamped with their depth. */
const fakeHistory = () => {
  const stack: number[] = [0]
  let listener: ((depth: number) => void) | undefined
  const port: PhoneHistoryPort = {
    depth: () => stack[stack.length - 1]!,
    push: (depth) => {
      stack.push(depth)
    },
    go: (delta) => {
      stack.splice(stack.length + delta)
    },
    onPop: (next) => {
      listener = next
      return () => {
        listener = undefined
      }
    },
  }
  return {
    port,
    stack,
    /** The hardware back: the browser pops one entry and says its depth. */
    pop: () => {
      stack.pop()
      listener?.(stack[stack.length - 1]!)
    },
  }
}

const session = (id: string, boards: readonly string[]): TendBoardSession => ({
  id,
  displayName: `worker ${id}`,
  alive: true,
  machine: "local",
  terminal: "t",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
  conversation: {
    program: "pi",
    status: "idle",
    revision: 1,
    epoch: 1,
    pendingRequests: 0,
    boards: Object.fromEntries(
      boards.map((board) => [board, { name: board, revision: 1, shapes: [] }]),
    ) as never,
  },
})

const context = (id: string, sessions: readonly TendBoardSession[]): TendBoardContext => ({
  id,
  title: `Context ${id}`,
  updatedRevision: 1,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

describe("the phone's walk", () => {
  test("stands where the focus and the current context say, and back walks one depth up", () => {
    const worker = session("s1", ["pipeline"])
    const ctx = context("c1", [worker])
    const contextsById = new Map([[ctx.id, ctx]])
    const calls: string[] = []
    const history = fakeHistory()
    let focus: { contextId: string; sessionId: string } | null = { contextId: "c1", sessionId: "s1" }
    let active: string | null = "c1"
    const { result, rerender } = renderHook(() =>
      usePhoneWalk({
        phone: true,
        focusContextId: focus?.contextId ?? null,
        focusSessionId: focus?.sessionId ?? null,
        workspaceActive: active,
        contextsById,
        focusedContext: ctx,
        focusedSession: focus === null ? undefined : worker,
        closeFocus: () => {
          calls.push("closeFocus")
          focus = null
        },
        openContext: (id) => {
          calls.push(`openContext:${id}`)
          active = id
        },
        history: history.port,
      }),
    )
    expect(result.current.route).toEqual({ depth: 2, contextId: "c1" })
    expect(result.current.backLabel).toBe("Context c1")
    /* The history mirrors the depth: one entry per step. */
    expect(history.stack).toEqual([0, 1, 2])

    result.current.back()
    rerender()
    expect(calls).toEqual(["closeFocus"])
    expect(result.current.route).toEqual({ depth: 1, contextId: "c1" })
    expect(result.current.backLabel).toBe("Home")
    expect(history.stack).toEqual([0, 1])

    result.current.back()
    rerender()
    expect(calls).toEqual(["closeFocus", "openContext:null"])
    expect(result.current.route).toEqual({ depth: 0 })
  })

  test("a board opened from the bar returns to the session; from a card's mark, to the context", () => {
    const worker = session("s1", ["pipeline"])
    const ctx = context("c1", [worker])
    const contextsById = new Map([[ctx.id, ctx]])
    const history = fakeHistory()
    let focus: { contextId: string; sessionId: string } | null = { contextId: "c1", sessionId: "s1" }
    const { result, rerender } = renderHook(() =>
      usePhoneWalk({
        phone: true,
        focusContextId: focus?.contextId ?? null,
        focusSessionId: focus?.sessionId ?? null,
        workspaceActive: "c1",
        contextsById,
        focusedContext: ctx,
        focusedSession: focus === null ? undefined : worker,
        closeFocus: () => {
          focus = null
        },
        openContext: () => {},
        history: history.port,
      }),
    )
    result.current.openBoard("pipeline", 2)
    rerender()
    expect(result.current.route).toEqual({ depth: 3, contextId: "c1", boardId: "pipeline" })
    expect(result.current.backLabel).toBe("worker s1")
    result.current.back()
    rerender()
    expect(result.current.route).toEqual({ depth: 2, contextId: "c1" })

    result.current.openBoard("pipeline", 1)
    rerender()
    expect(result.current.backLabel).toBe("Context c1")
    result.current.back()
    rerender()
    /* Straight to the context: the stage folded on the way. */
    expect(focus).toBeNull()
    expect(result.current.route).toEqual({ depth: 1, contextId: "c1" })
  })

  test("the hardware back walks up too, and a pop the app already walked past walks nothing", () => {
    const worker = session("s1", ["pipeline"])
    const ctx = context("c1", [worker])
    const contextsById = new Map([[ctx.id, ctx]])
    const history = fakeHistory()
    const calls: string[] = []
    let focus: { contextId: string; sessionId: string } | null = { contextId: "c1", sessionId: "s1" }
    const { result, rerender } = renderHook(() =>
      usePhoneWalk({
        phone: true,
        focusContextId: focus?.contextId ?? null,
        focusSessionId: focus?.sessionId ?? null,
        workspaceActive: "c1",
        contextsById,
        focusedContext: ctx,
        focusedSession: focus === null ? undefined : worker,
        closeFocus: () => {
          calls.push("closeFocus")
          focus = null
        },
        openContext: (id) => calls.push(`openContext:${id}`),
        history: history.port,
      }),
    )
    expect(history.stack).toEqual([0, 1, 2])
    history.pop()
    rerender()
    expect(calls).toEqual(["closeFocus"])
    expect(result.current.route).toEqual({ depth: 1, contextId: "c1" })
    /* The app is already at depth 1; a stray pop naming 1 walks nothing. */
    history.port.push(1)
    history.pop()
    rerender()
    expect(calls).toEqual(["closeFocus"])
  })

  test("a board that its session no longer holds is no depth, and another stage drops it", () => {
    const worker = session("s1", ["pipeline"])
    const other = session("s2", [])
    const ctx = context("c1", [worker, other])
    const contextsById = new Map([[ctx.id, ctx]])
    let focused = worker
    const { result, rerender } = renderHook(() =>
      usePhoneWalk({
        phone: true,
        focusContextId: "c1",
        focusSessionId: focused.id,
        workspaceActive: "c1",
        contextsById,
        focusedContext: ctx,
        focusedSession: focused,
        closeFocus: () => {},
        openContext: () => {},
        history: fakeHistory().port,
      }),
    )
    result.current.openBoard("gone", 2)
    rerender()
    expect(result.current.route.depth).toBe(2)
    result.current.openBoard("pipeline", 2)
    rerender()
    expect(result.current.route.depth).toBe(3)
    focused = other
    rerender()
    expect(result.current.route.depth).toBe(2)
  })

  test("off the phone the walk is idle", () => {
    const { result } = renderHook(() =>
      usePhoneWalk({
        phone: false,
        focusContextId: "c1",
        focusSessionId: "s1",
        workspaceActive: "c1",
        contextsById: new Map(),
        focusedContext: undefined,
        focusedSession: undefined,
        closeFocus: () => {},
        openContext: () => {},
      }),
    )
    expect(result.current.route).toEqual({ depth: 0 })
  })
})
