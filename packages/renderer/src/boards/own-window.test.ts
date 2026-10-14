import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, renderHook, waitFor } from "../../test-support/render"

afterEach(cleanup)

import { installBoardStorePort, readBoardPreferences, reloadBoardPreferences } from "./board-preferences"
import { browserWindowDependencies, createBrowserDetachedWindowPort } from "./own-window-browser"
import { createTauriDetachedWindowPort } from "../../../../apps/desktop/src/adapters/own-window-shell"
import {
  DETACHED_BOARDS_EVENT,
  DETACHED_CARRY_OUT_EVENT,
  DETACHED_CLOSED_EVENT,
  DETACHED_MONITOR_EVENT,
  DETACHED_OPEN_SESSION_EVENT,
  detachedSubjectFromLabel,
  detachedSubjectFromSearch,
  detachedWindowLabel,
  detachedWindowUrl,
  dropTargetFor,
  droppedOutsideViewport,
  frameForDrop,
  installDetachedWindowPort,
  isDetachedWindowLabel,
  joinBoard,
  leaveBoard,
  newBoardWindowId,
  reorderBoard,
  sameDetachedSubject,
  windowHolding,
  boardsIn,
  carryOutIn,
  storedBoardRefIn,
  openSessionIn,
  type BoardWindowSubject,
  type DetachedWindowPort,
} from "./own-window"
import { type BoardRef } from "../../../boards/src/board-holder"
import { useOwnWindows } from "../shell/use-own-windows"

const b1: BoardRef = { holder: { session: "ses_1" }, board: "b1" }
const b2: BoardRef = { holder: { session: "ses_1" }, board: "b2" }
const c1: BoardRef = { holder: { session: "ses_2" }, board: "c1" }

describe("a detached window's subject", () => {
  test("rides the entry's URL and comes back as an opening", () => {
    const station = { kind: "station", stationId: "prs" } as const
    const boards: BoardWindowSubject = { kind: "boards", id: "w1", boards: [b1, c1] }
    expect(detachedWindowUrl(station)).toBe("index.html?detached=station%3Aprs")
    expect(detachedSubjectFromSearch("?detached=station%3Aprs")).toEqual(station)
    expect(detachedWindowUrl(boards)).toBe("index.html?detached=boards%3Aw1")
    expect(
      detachedSubjectFromSearch(new URL(`tauri://localhost/${detachedWindowUrl(boards)}`).search),
    ).toEqual({ kind: "boards", id: "w1" })
  })

  test("the main window has no subject, and a malformed one is none", () => {
    expect(detachedSubjectFromSearch("")).toBeUndefined()
    expect(detachedSubjectFromSearch("?detached=")).toBeUndefined()
    expect(detachedSubjectFromSearch("?detached=station:")).toBeUndefined()
    expect(detachedSubjectFromSearch("?detached=boards:")).toBeUndefined()
    expect(detachedSubjectFromSearch("?detached=desk:prs")).toBeUndefined()
    expect(detachedSubjectFromSearch("?detached=board:ses_1")).toBeUndefined()
  })

  test("names a window label the shell admits, and is found again by it", () => {
    const subject = { kind: "station", stationId: "pull requests/prs" } as const
    const label = detachedWindowLabel(subject)
    expect(label).toMatch(/^detached-station-[A-Za-z0-9_.:-]+$/)
    expect(isDetachedWindowLabel(label)).toBe(true)
    expect(isDetachedWindowLabel("main")).toBe(false)
    expect(detachedSubjectFromLabel(label)).toEqual(subject)
    expect(detachedSubjectFromLabel("detached-station-other")).toEqual({
      kind: "station",
      stationId: "other",
    })
    expect(detachedSubjectFromLabel("main")).toBeUndefined()
    expect(detachedSubjectFromLabel("detached-boards-")).toBeUndefined()
    const boards: BoardWindowSubject = { kind: "boards", id: "a b/c.d", boards: [b1] }
    expect(detachedWindowLabel(boards)).toBe("detached-boards-a:0020b:002fc:002ed")
    expect(detachedSubjectFromLabel(detachedWindowLabel(boards))).toEqual({
      kind: "boards",
      id: "a b/c.d",
    })
  })

  test("two windows are the same window by handle, whatever they hold", () => {
    const one: BoardWindowSubject = { kind: "boards", id: "w1", boards: [b1] }
    expect(sameDetachedSubject(one, { ...one, boards: [b1, b2] })).toBe(true)
    expect(sameDetachedSubject(one, { ...one, id: "w2" })).toBe(false)
    expect(sameDetachedSubject(one, { kind: "station", stationId: "w1" })).toBe(false)
    expect(newBoardWindowId(() => "0a1b2c3d-4e5f-6789-abcd-ef0123456789")).toBe("0a1b2c3d4e")
  })
})

describe("boards joining and leaving a window", () => {
  const window: BoardWindowSubject = { kind: "boards", id: "w1", boards: [b1] }

  test("a board joins at the end once, leaves, and an emptied window is none", () => {
    const joined = joinBoard(window, c1)
    expect(joined.boards).toEqual([b1, c1])
    expect(joinBoard(joined, c1)).toBe(joined)
    expect(leaveBoard(joined, b1)?.boards).toEqual([c1])
    expect(leaveBoard(window, b1)).toBeUndefined()
    expect(leaveBoard(window, c1)).toEqual(window)
  })

  test("a board is on one window at most, found by its ref", () => {
    const other: BoardWindowSubject = { kind: "boards", id: "w2", boards: [c1] }
    expect(windowHolding([window, other], c1)?.id).toBe("w2")
    expect(windowHolding([window, other], b2)).toBeUndefined()
  })

  test("a tab moves to another place in its strip", () => {
    const three: BoardWindowSubject = { kind: "boards", id: "w1", boards: [b1, b2, c1] }
    expect(reorderBoard(three, c1, 0).boards).toEqual([c1, b1, b2])
    expect(reorderBoard(three, b1, 5).boards).toEqual([b2, c1, b1])
    expect(reorderBoard(three, { holder: { session: "x" }, board: "y" }, 0)).toBe(three)
  })
})

describe("letting a tab go", () => {
  const viewport = { width: 1280, height: 820 }

  test("past any edge of the viewport is a carry-out", () => {
    expect(droppedOutsideViewport({ x: -1, y: 400 }, viewport)).toBe(true)
    expect(droppedOutsideViewport({ x: 1281, y: 400 }, viewport)).toBe(true)
    expect(droppedOutsideViewport({ x: 600, y: -4 }, viewport)).toBe(true)
    expect(droppedOutsideViewport({ x: 600, y: 821 }, viewport)).toBe(true)
  })

  test("inside, to the last pixel, is the tree's ordinary drop", () => {
    expect(droppedOutsideViewport({ x: 0, y: 0 }, viewport)).toBe(false)
    expect(droppedOutsideViewport({ x: 1280, y: 820 }, viewport)).toBe(false)
    expect(droppedOutsideViewport({ x: 640, y: 30 }, viewport)).toBe(false)
  })

  test("the window opens at the drop, never off the top or left", () => {
    expect(frameForDrop({ x: 1500.6, y: 90.2 }, { width: 960, height: 720 })).toEqual({
      x: 1501,
      y: 90,
      width: 960,
      height: 720,
    })
    expect(frameForDrop({ x: -40, y: -12 }, { width: 960, height: 720 })).toEqual({
      x: -40,
      y: -12,
      width: 960,
      height: 720,
    })
  })

  test("a drop inside a standing board window's frame joins it; the top one wins; never its own", () => {
    const frames = [
      { label: "detached-boards-w1", frame: { x: 0, y: 0, width: 900, height: 640 } },
      { label: "detached-station-prs", frame: { x: 800, y: 0, width: 960, height: 720 } },
      { label: "detached-boards-w2", frame: { x: 600, y: 300, width: 900, height: 640 } },
    ]
    expect(dropTargetFor({ x: 100, y: 100 }, frames)).toBe("detached-boards-w1")
    expect(dropTargetFor({ x: 700, y: 400 }, frames)).toBe("detached-boards-w2")
    expect(dropTargetFor({ x: 1700, y: 100 }, frames)).toBeUndefined()
    expect(dropTargetFor({ x: 3000, y: 100 }, frames)).toBeUndefined()
    expect(dropTargetFor({ x: 700, y: 400 }, frames, "detached-boards-w2")).toBe(
      "detached-boards-w1",
    )
    expect(dropTargetFor({ x: 100, y: 100 }, frames, "detached-boards-w1")).toBeUndefined()
  })
})

describe("a detached renderer carrying a board", () => {
  test("forwards the intent to the main window without writing its preferences", async () => {
    const writes: string[] = []
    const carried: Array<Parameters<DetachedWindowPort["carryOut"]>[0]> = []
    const port: DetachedWindowPort = {
      open: async () => {},
      onClosed: async () => () => {},
      closeThis: async () => {},
      setTitle: async () => {},
      frames: async () => [],
      tellBoards: async () => {},
      focus: async () => {},
      onBoards: async () => () => {},
      carryOut: async (intent) => {
        carried.push(intent)
      },
      onCarryOut: async () => () => {},
      openSession: async () => {},
      onOpenSession: async () => () => {},
      monitorName: async () => undefined,
      tellMonitor: async () => {},
      onMonitor: async () => () => {},
    }
    installBoardStorePort({ read: () => null, write: (document) => writes.push(document) })
    installDetachedWindowPort(port)
    try {
      const hook = renderHook(() =>
        useOwnWindows({
          active: false,
          snapshot: undefined,
          allStationIds: [],
          tabsOf: () => null,
          closeTab: () => {},
          returnTab: () => {},
        }),
      )
      await act(async () => {
        await hook.result.current.carryBoard(b1, { x: 12, y: 34 })
      })
      expect(carried).toHaveLength(1)
      expect(carried[0]).toMatchObject({ ref: b1, screen: { x: 12, y: 34 } })
      expect(writes).toEqual([])
      hook.unmount()
    } finally {
      installDetachedWindowPort()
      installBoardStorePort()
    }
  })
})

describe("the main window's hands on a board window (h4)", () => {
  test("brings a sheet back — the window told it holds nothing, forgotten, the pane's sheet open again — hears the display it stands on, and opens a session it asks for", async () => {
    const told: { label: string; boards: readonly BoardRef[] }[] = []
    let monitor: ((report: { readonly label: string; readonly name: string | undefined }) => void) | undefined
    let ask: ((sessionId: string, how: "replace" | "tab") => void) | undefined
    const port: DetachedWindowPort = {
      open: async () => {},
      onClosed: async () => () => {},
      closeThis: async () => {},
      setTitle: async () => {},
      frames: async () => [],
      tellBoards: async (label, boards) => {
        told.push({ label, boards })
      },
      focus: async () => {},
      onBoards: async () => () => {},
      carryOut: async () => {},
      onCarryOut: async () => () => {},
      openSession: async () => {},
      onOpenSession: async (listener) => {
        ask = listener
        return () => {}
      },
      monitorName: async () => undefined,
      tellMonitor: async () => {},
      onMonitor: async (listener) => {
        monitor = listener
        return () => {}
      },
    }
    installBoardStorePort({
      read: () =>
        JSON.stringify({
          collapsed: [],
          orders: {},
          closedBoardSessions: ["ses_1"],
          detached: [{ subject: { kind: "boards", id: "w1", boards: [b1] }, frame: { x: 0, y: 0, width: 900, height: 640 } }],
        }),
      write: () => {},
    })
    installDetachedWindowPort(port)
    try {
      const opened: string[] = []
      const hook = renderHook(() =>
        useOwnWindows({
          active: true,
          snapshot: undefined,
          allStationIds: [],
          tabsOf: () => null,
          closeTab: () => {},
          returnTab: () => {},
          openSession: (sessionId) => opened.push(sessionId),
        }),
      )
      await waitFor(() => expect(monitor).toBeDefined())
      expect(hook.result.current.monitorOf({ session: "ses_1" })).toBeUndefined()
      monitor!({ label: "detached-boards-w1", name: "Display 2" })
      await waitFor(() => expect(hook.result.current.monitorOf({ session: "ses_1" })).toBe("Display 2"))
      ask!("ses_9", "replace")
      expect(opened).toEqual(["ses_9"])
      hook.result.current.bringBack({ session: "ses_1" })
      expect(told).toEqual([{ label: "detached-boards-w1", boards: [] }])
      expect(readBoardPreferences().detached).toBeUndefined()
      expect(readBoardPreferences().closedBoardSessionIds.has("ses_1")).toBe(false)
      expect(hook.result.current.monitorOf({ session: "ses_1" })).toBeUndefined()
    } finally {
      installDetachedWindowPort()
      installBoardStorePort()
      reloadBoardPreferences()
    }
  })
})

describe("the Tauri port", () => {
  const aShell = () => {
    const invoked: { command: string; args: Record<string, unknown> }[] = []
    const heard = new Map<string, (event: { payload: unknown }) => void>()
    const emitted: { label: string; event: string; payload: unknown }[] = []
    const titles: string[] = []
    const focused: string[] = []
    const port = createTauriDetachedWindowPort({
      setCurrentTitle: async (title) => {
        titles.push(title)
      },
      currentMonitorName: async () => "Display 2",
      focusMain: async () => {},
      focusWindow: async (label) => {
        focused.push(label)
      },
      invoke: async (command, args) => {
        invoked.push({ command, args })
        if (command === "native_detached_window_frames") {
          return [
            { label: "detached-boards-w1", x: 1, y: 2, width: 900, height: 640 },
            { label: "odd", x: "no" },
          ]
        }
        return undefined
      },
      listen: async (name, listener) => {
        heard.set(name, listener)
        return () => {
          heard.delete(name)
        }
      },
      emitTo: async (label, event, payload) => {
        emitted.push({ label, event, payload })
      },
      closeCurrent: async () => {},
      currentLabel: () => "detached-boards-w9",
    })
    return { port, invoked, heard, emitted, titles, focused }
  }

  test("opens a window by label and URL at the frame, and hears it close", async () => {
    const { port, invoked, heard } = aShell()
    await port.open({ kind: "station", stationId: "prs" }, { x: 10, y: 20, width: 960, height: 720 })
    expect(invoked).toEqual([
      {
        command: "native_open_detached_window",
        args: {
          label: "detached-station-prs",
          url: "index.html?detached=station%3Aprs",
          title: "Tend",
          x: 10,
          y: 20,
          width: 960,
          height: 720,
        },
      },
    ])
    const closed: string[] = []
    const stop = await port.onClosed((label) => closed.push(label))
    heard.get(DETACHED_CLOSED_EVENT)?.({ payload: { label: "detached-station-prs" } })
    heard.get(DETACHED_CLOSED_EVENT)?.({ payload: "not a record" })
    expect(closed).toEqual(["detached-station-prs"])
    stop()
    expect(heard.has(DETACHED_CLOSED_EVENT)).toBe(false)
    expect(DETACHED_CLOSED_EVENT).toBe("tend://detached-closed")
  })

  test("reads the windows' frames, tells a window its boards, and carries a tab out in its own name", async () => {
    const { port, heard, emitted } = aShell()
    expect(await port.frames()).toEqual([
      { label: "detached-boards-w1", frame: { x: 1, y: 2, width: 900, height: 640 } },
    ])
    await port.tellBoards("detached-boards-w1", [b1, c1])
    const told: unknown[] = []
    await port.onBoards((boards) => told.push(boards))
    heard.get(DETACHED_BOARDS_EVENT)?.({ payload: { boards: [b1] } })
    heard.get(DETACHED_BOARDS_EVENT)?.({ payload: { boards: [{ sessionId: 1 }] } })
    expect(told).toEqual([[b1]])
    await port.carryOut({ from: "", ref: b1, screen: { x: 5, y: 6 } })
    const intents: unknown[] = []
    await port.onCarryOut((intent) => intents.push(intent))
    heard.get(DETACHED_CARRY_OUT_EVENT)?.({
      payload: { from: "detached-boards-w9", ref: b1, screen: { x: 5, y: 6 } },
    })
    heard.get(DETACHED_CARRY_OUT_EVENT)?.({ payload: { from: "x" } })
    expect(emitted).toEqual([
      { label: "detached-boards-w1", event: DETACHED_BOARDS_EVENT, payload: { boards: [b1, c1] } },
      {
        label: "main",
        event: DETACHED_CARRY_OUT_EVENT,
        payload: { from: "detached-boards-w9", ref: b1, screen: { x: 5, y: 6 } },
      },
    ])
    expect(intents).toEqual([{ from: "detached-boards-w9", ref: b1, screen: { x: 5, y: 6 } }])
  })

  test("tells a window a station's board and carries one out, and hears a window from before holders as its conversation's board", async () => {
    const { port, heard, emitted } = aShell()
    const queue: BoardRef = { holder: { station: "prs" }, board: "queue" }
    await port.tellBoards("detached-boards-w1", [queue])
    const told: unknown[] = []
    await port.onBoards((boards) => told.push(boards))
    heard.get(DETACHED_BOARDS_EVENT)?.({ payload: { boards: [queue] } })
    heard.get(DETACHED_BOARDS_EVENT)?.({ payload: { boards: [{ sessionId: "ses_1", boardId: "b1" }] } })
    await port.carryOut({ from: "", ref: queue, screen: { x: 5, y: 6 } })
    const intents: unknown[] = []
    await port.onCarryOut((intent) => intents.push(intent))
    heard.get(DETACHED_CARRY_OUT_EVENT)?.({ payload: { from: "detached-boards-w9", ref: queue, screen: { x: 5, y: 6 } } })
    expect(told).toEqual([[queue], [b1]])
    expect(emitted).toEqual([
      { label: "detached-boards-w1", event: DETACHED_BOARDS_EVENT, payload: { boards: [queue] } },
      { label: "main", event: DETACHED_CARRY_OUT_EVENT, payload: { from: "detached-boards-w9", ref: queue, screen: { x: 5, y: 6 } } },
    ])
    expect(intents).toEqual([{ from: "detached-boards-w9", ref: queue, screen: { x: 5, y: 6 } }])
  })

  test("asks the main window for a session and raises it; reports its display under its own label", async () => {
    const { port, heard, emitted } = aShell()
    await port.openSession("ses_2", "tab")
    expect(await port.monitorName()).toBe("Display 2")
    await port.tellMonitor("Display 2")
    const asked: string[] = []
    await port.onOpenSession((sessionId) => asked.push(sessionId))
    heard.get(DETACHED_OPEN_SESSION_EVENT)?.({ payload: { sessionId: "ses_3" } })
    heard.get(DETACHED_OPEN_SESSION_EVENT)?.({ payload: { sessionId: 4 } })
    const reports: unknown[] = []
    await port.onMonitor((report) => reports.push(report))
    heard.get(DETACHED_MONITOR_EVENT)?.({ payload: { label: "detached-boards-w1", name: "Display 2" } })
    heard.get(DETACHED_MONITOR_EVENT)?.({ payload: { label: "detached-boards-w1" } })
    heard.get(DETACHED_MONITOR_EVENT)?.({ payload: { name: "x" } })
    expect(emitted).toEqual([
      { label: "main", event: DETACHED_OPEN_SESSION_EVENT, payload: { sessionId: "ses_2", how: "tab" } },
      { label: "main", event: DETACHED_MONITOR_EVENT, payload: { label: "detached-boards-w9", name: "Display 2" } },
    ])
    expect(asked).toEqual(["ses_3"])
    expect(reports).toEqual([
      { label: "detached-boards-w1", name: "Display 2" },
      { label: "detached-boards-w1", name: undefined },
    ])
  })
})

describe("the browser stand-in", () => {
  test("opens a popup on the harness page per subject, focuses a standing one, and hears it close", async () => {
    const opened: { url: string; name: string; features: string }[] = []
    const messages: unknown[] = []
    const popup = {
      closed: false,
      focused: 0,
      focus() {
        this.focused += 1
      },
      postMessage: (message: unknown) => {
        messages.push(message)
      },
      screenX: 10,
      screenY: 20,
      outerWidth: 900,
      outerHeight: 640,
    }
    let tick: (() => void) | undefined
    const port = createBrowserDetachedWindowPort({
      open: (url, name, features) => {
        opened.push({ url, name, features })
        return popup
      },
      entry: "live.html",
      closeCurrent: () => {},
      every: (fn) => {
        tick = fn
        return () => {
          tick = undefined
        }
      },
      self: null,
    })
    const subject: BoardWindowSubject = { kind: "boards", id: "w1", boards: [b1] }
    await port.open(subject, { x: 10, y: 20, width: 900, height: 640 })
    expect(opened).toEqual([
      {
        url: "live.html?detached=boards%3Aw1",
        name: "detached-boards-w1",
        features: "popup,left=10,top=20,width=900,height=640",
      },
    ])
    await port.open(subject, { x: 0, y: 0, width: 1, height: 1 })
    expect(opened).toHaveLength(1)
    expect(popup.focused).toBe(1)
    expect(await port.frames()).toEqual([
      { label: "detached-boards-w1", frame: { x: 10, y: 20, width: 900, height: 640 } },
    ])
    await port.tellBoards("detached-boards-w1", [b1, c1])
    expect(messages).toEqual([{ kind: "boards", payload: [b1, c1] }])

    const closed: string[] = []
    await port.onClosed((label) => closed.push(label))
    tick?.()
    expect(closed).toEqual([])
    popup.closed = true
    tick?.()
    expect(closed).toEqual(["detached-boards-w1"])
    expect(tick).toBeUndefined()
  })

  test("a popup hears its boards and asks its opener to carry a tab out", async () => {
    const sent: unknown[] = []
    let deliver: ((data: unknown) => void) | undefined
    const port = createBrowserDetachedWindowPort({
      open: () => null,
      entry: "live.html",
      closeCurrent: () => {},
      every: () => () => {},
      self: {
        name: "detached-boards-w1",
        opener: { closed: false, focus() {}, postMessage: (message) => sent.push(message) },
        onMessage: (listener) => {
          deliver = listener
          return () => {
            deliver = undefined
          }
        },
      },
    })
    const heard: unknown[] = []
    const stop = await port.onBoards((boards) => heard.push(boards))
    deliver?.({ kind: "boards", payload: [b1] })
    deliver?.({ kind: "other", payload: [b1] })
    expect(heard).toEqual([[b1]])
    await port.carryOut({ from: "", ref: b1, screen: { x: 3, y: 4 } })
    expect(sent).toEqual([
      { kind: "carry-out", payload: { from: "detached-boards-w1", ref: b1, screen: { x: 3, y: 4 } } },
    ])
    stop()
    expect(deliver).toBeUndefined()
  })

  test("addresses both cross-window messages to this page's origin", async () => {
    const targets: string[] = []
    const popup = {
      closed: false,
      focus() {},
      postMessage: (_message: unknown, targetOrigin: string) => targets.push(targetOrigin),
    }
    const port = createBrowserDetachedWindowPort({
      open: () => popup,
      entry: "live.html",
      closeCurrent: () => {},
      every: () => () => {},
      self: {
        name: "detached-boards-w1",
        opener: popup,
        onMessage: () => () => {},
      },
    })
    const subject: BoardWindowSubject = { kind: "boards", id: "w1", boards: [b1] }
    await port.open(subject, { x: 0, y: 0, width: 900, height: 640 })
    await port.tellBoards(detachedWindowLabel(subject), [b1])
    await port.carryOut({ from: "", ref: b1, screen: { x: 3, y: 4 } })
    expect(targets).toEqual([window.location.origin, window.location.origin])
  })

  test("the default message listener ignores another origin", async () => {
    const port = createBrowserDetachedWindowPort(browserWindowDependencies())
    const heard: unknown[] = []
    const stop = await port.onBoards((boards) => heard.push(boards))
    window.dispatchEvent(
      new window.MessageEvent("message", {
        origin: "https://other.example",
        data: { kind: "boards", payload: [b1] },
      }),
    )
    window.dispatchEvent(
      new window.MessageEvent("message", {
        origin: window.location.origin,
        data: { kind: "boards", payload: [b1] },
      }),
    )
    expect(heard).toEqual([[b1]])
    stop()
  })
})

describe("the window events' decoders", () => {
  test("an empty id is not a board ref", () => {
    expect(storedBoardRefIn(b1)).toEqual(b1)
    expect(storedBoardRefIn({ holder: { session: "" }, board: "b1" })).toBeUndefined()
    expect(storedBoardRefIn({ holder: { session: "ses_1" }, board: "" })).toBeUndefined()
    expect(boardsIn([b1, { holder: { session: "" }, board: "b1" }])).toBeUndefined()
    expect(boardsIn([b1])).toEqual([b1])
  })

  test("a station's board is a board ref, and a ref stored before holders reads as its conversation's board", () => {
    const queue: BoardRef = { holder: { station: "prs" }, board: "queue" }
    expect(storedBoardRefIn(queue)).toEqual(queue)
    expect(storedBoardRefIn({ sessionId: "ses_1", boardId: "b1" })).toEqual(b1)
    expect(storedBoardRefIn({ holder: { session: "ses_1", station: "prs" }, board: "b1" })).toBeUndefined()
    expect(boardsIn([queue, { sessionId: "ses_1", boardId: "b1" }])).toEqual([queue, b1])
  })

  test("an empty session id is not a session to open", () => {
    expect(openSessionIn({ sessionId: "ses_1", how: "tab" })).toEqual({
      sessionId: "ses_1",
      how: "tab",
    })
    expect(openSessionIn({ sessionId: "", how: "tab" })).toBeUndefined()
  })

  test("a carry-out lands at a finite point on a real board, or nowhere", () => {
    expect(carryOutIn({ from: "detached-boards-w1", ref: b1, screen: { x: 3, y: 4 } })).toEqual({
      from: "detached-boards-w1",
      ref: b1,
      screen: { x: 3, y: 4 },
    })
    expect(
      carryOutIn({ from: "detached-boards-w1", ref: b1, screen: { x: Number.NaN, y: 4 } }),
    ).toBeUndefined()
    expect(
      carryOutIn({ from: "detached-boards-w1", ref: b1, screen: { x: 3, y: Number.POSITIVE_INFINITY } }),
    ).toBeUndefined()
    expect(
      carryOutIn({ from: "detached-boards-w1", ref: { holder: { session: "" }, board: "b1" }, screen: { x: 3, y: 4 } }),
    ).toBeUndefined()
  })
})
