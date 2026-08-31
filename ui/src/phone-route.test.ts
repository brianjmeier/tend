import { describe, expect, test } from "bun:test"

import {
  createBrowserPhoneHistory,
  depthOfHistoryState,
  historyPlanFor,
  phoneRouteOf,
} from "./phone-route"

describe("the phone's depth", () => {
  const contextIds = new Set(["prs", "workers"])

  test("a staged focus is the stage, whatever else is remembered", () => {
    expect(
      phoneRouteOf({ focusContextId: "prs", openedContextId: "workers", contextIds }),
    ).toEqual({ depth: 2, contextId: "prs" })
  })

  test("a stage whose context left the board still stands", () => {
    expect(
      phoneRouteOf({ focusContextId: "gone", openedContextId: null, contextIds }),
    ).toEqual({ depth: 2, contextId: "gone" })
  })

  test("the current context is depth 1 while the board holds it", () => {
    expect(
      phoneRouteOf({ focusContextId: null, openedContextId: "workers", contextIds }),
    ).toEqual({ depth: 1, contextId: "workers" })
    expect(
      phoneRouteOf({ focusContextId: null, openedContextId: "gone", contextIds }),
    ).toEqual({ depth: 0 })
  })

  test("a whiteboard opened on a staged session is the board, depth 3", () => {
    expect(
      phoneRouteOf({ focusContextId: "prs", openedContextId: "prs", contextIds, boardId: "plan" }),
    ).toEqual({ depth: 3, contextId: "prs", boardId: "plan" })
    /* A board remembered with no stage under it is nothing. */
    expect(
      phoneRouteOf({ focusContextId: null, openedContextId: "prs", contextIds, boardId: "plan" }),
    ).toEqual({ depth: 1, contextId: "prs" })
  })

  test("nothing remembered is Home", () => {
    expect(
      phoneRouteOf({ focusContextId: null, openedContextId: null, contextIds }),
    ).toEqual({ depth: 0 })
  })
})

describe("history in step with the depth", () => {
  test("deeper pushes one entry per step", () => {
    expect(historyPlanFor(1, 0)).toEqual({ kind: "push", depths: [1] })
    expect(historyPlanFor(2, 0)).toEqual({ kind: "push", depths: [1, 2] })
  })

  test("shallower goes back as many as the stack still holds", () => {
    expect(historyPlanFor(0, 2)).toEqual({ kind: "go", delta: -2 })
    expect(historyPlanFor(1, 2)).toEqual({ kind: "go", delta: -1 })
  })

  test("in step is nothing", () => {
    expect(historyPlanFor(1, 1)).toEqual({ kind: "stay" })
  })

  test("an entry's depth reads back, and anything else is Home", () => {
    expect(depthOfHistoryState({ tendDepth: 2 })).toBe(2)
    expect(depthOfHistoryState({ tendDepth: 3 })).toBe(3)
    expect(depthOfHistoryState(null)).toBe(0)
    expect(depthOfHistoryState({ tendDepth: 7 })).toBe(0)
    expect(depthOfHistoryState({ other: 1 })).toBe(0)
  })

  test("the browser port pushes stamped entries and answers pops by depth", () => {
    const pushed: unknown[] = []
    let popListener: ((event: PopStateEvent) => void) | undefined
    const history = {
      state: { tendDepth: 1 },
      pushState: (state: unknown) => pushed.push(state),
      go: () => {},
    } as unknown as History
    const target = {
      addEventListener: (_: string, listener: (event: PopStateEvent) => void) => {
        popListener = listener
      },
      removeEventListener: () => {
        popListener = undefined
      },
    } as unknown as Window
    const port = createBrowserPhoneHistory(history, target)
    expect(port.depth()).toBe(1)
    port.push(2)
    expect(pushed).toEqual([{ tendDepth: 2 }])
    const popped: number[] = []
    const stop = port.onPop((depth) => popped.push(depth))
    popListener?.({ state: { tendDepth: 1 } } as PopStateEvent)
    popListener?.({ state: null } as PopStateEvent)
    expect(popped).toEqual([1, 0])
    stop()
    expect(popListener).toBeUndefined()
  })
})
