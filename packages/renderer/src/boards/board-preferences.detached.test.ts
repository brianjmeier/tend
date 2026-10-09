import "../../test-support/test-dom"

import { beforeEach, describe, expect, test } from "bun:test"

import {
  forgetDetachedWindow,
  installBoardStorePort,
  readBoardPreferences,
  reloadBoardPreferences,
  rememberDetachedWindow,
  updateDetachedBoards,
} from "./board-preferences"

const store = () => window.localStorage
const stored = () => JSON.parse(store().getItem("tend.board") ?? "null")
const writeDocument = (document: unknown) => {
  store().setItem("tend.board", JSON.stringify(document))
  reloadBoardPreferences()
}

beforeEach(() => {
  installBoardStorePort()
  store().clear()
  reloadBoardPreferences()
})

describe("the windows carried out of the main one", () => {
  const frame = { x: 40, y: 60, width: 960, height: 720 }

  test("a window of boards keeps its handle and its boards, a station's among them; the older shapes still read as conversation boards", () => {
    writeDocument({
      detached: [
        { subject: { kind: "boards", id: "w1", boards: [{ sessionId: "ses_1", boardId: "b2" }, { sessionId: "ses_2", boardId: "c1" }] }, frame },
        { subject: { kind: "board", sessionId: "ses_2", boardId: "c9" }, frame },
        { subject: { kind: "board", sessionId: "ses_3" }, frame },
        { subject: { kind: "boards", id: "w2", boards: [] }, frame },
        { subject: { kind: "boards", id: "w3", boards: [{ sessionId: "s", boardId: "" }, { sessionId: "s", boardId: "b" }] }, frame },
      ],
    })
    expect(readBoardPreferences().detached).toEqual([
      { subject: { kind: "boards", id: "w1", boards: [{ holder: { session: "ses_1" }, board: "b2" }, { holder: { session: "ses_2" }, board: "c1" }] }, frame },
      { subject: { kind: "boards", id: "ses_2.c9", boards: [{ holder: { session: "ses_2" }, board: "c9" }] }, frame },
      { subject: { kind: "boards", id: "w3", boards: [{ holder: { session: "s" }, board: "b" }] }, frame },
    ])
    updateDetachedBoards("w1", [{ holder: { station: "prs" }, board: "queue" }])
    expect(stored().detached[0]).toEqual({
      subject: { kind: "boards", id: "w1", boards: [{ holder: { station: "prs" }, board: "queue" }] },
      frame,
    })
    reloadBoardPreferences()
    expect(readBoardPreferences().detached?.[0]?.subject).toEqual({ kind: "boards", id: "w1", boards: [{ holder: { station: "prs" }, board: "queue" }] })
    forgetDetachedWindow({ kind: "boards", id: "ses_2.c9", boards: [] })
    expect(stored().detached.map((entry: { subject: { id?: string } }) => entry.subject.id)).toEqual(["w1", "w3"])
  })

  test("a board stored before the station rename reads its station window and stage, and writes them back as stations", () => {
    writeDocument({
      focus: { contextId: "workers", sessionId: "sess-w1" },
      detached: [{ subject: { kind: "context", contextId: "prs" }, frame }],
    })
    expect(readBoardPreferences().focus).toEqual({ stationId: "workers", sessionId: "sess-w1" })
    expect(readBoardPreferences().detached).toEqual([{ subject: { kind: "station", stationId: "prs" }, frame }])

    rememberDetachedWindow({ subject: { kind: "station", stationId: "prs" }, frame: { ...frame, x: 400 } })
    expect(stored().detached).toEqual([{ subject: { kind: "station", stationId: "prs" }, frame: { ...frame, x: 400 } }])
    expect(stored().focus).toEqual({ stationId: "workers", sessionId: "sess-w1" })
  })

  test("a sheet put away only because its board went into a window reads open again; one the person closed stays closed", () => {
    writeDocument({
      closedBoardSessions: ["ses_1", "ses_3"],
      hiddenBoards: [{ sessionId: "ses_2", boardId: "c1" }],
      detached: [{ subject: { kind: "boards", id: "w1", boards: [{ holder: { session: "ses_1" }, board: "b2" }, { holder: { session: "ses_2" }, board: "c1" }] }, frame }],
    })
    expect([...readBoardPreferences().closedBoardSessionIds]).toEqual(["ses_3"])
  })

  test("are remembered one per subject, with their frame, and forgotten one at a time", () => {
    rememberDetachedWindow({ subject: { kind: "station", stationId: "prs" }, frame })
    rememberDetachedWindow({ subject: { kind: "boards", id: "w1", boards: [{ holder: { session: "ses_1" }, board: "b1" }] }, frame })
    rememberDetachedWindow({
      subject: { kind: "station", stationId: "prs" },
      frame: { ...frame, x: 400 },
    })

    expect(readBoardPreferences().detached).toEqual([
      { subject: { kind: "boards", id: "w1", boards: [{ holder: { session: "ses_1" }, board: "b1" }] }, frame },
      { subject: { kind: "station", stationId: "prs" }, frame: { ...frame, x: 400 } },
    ])
    expect(stored().detached).toHaveLength(2)

    forgetDetachedWindow({ kind: "boards", id: "w1", boards: [] })
    expect(readBoardPreferences().detached).toEqual([
      { subject: { kind: "station", stationId: "prs" }, frame: { ...frame, x: 400 } },
    ])
    forgetDetachedWindow({ kind: "station", stationId: "prs" })
    expect(readBoardPreferences().detached).toBeUndefined()
    expect("detached" in stored()).toBe(false)
  })

  test("a malformed entry is dropped alone; the rest of the document stands", () => {
    writeDocument({
      collapsed: ["a"],
      orders: {},
      detached: [
        { subject: { kind: "station", stationId: "prs" }, frame },
        { subject: { kind: "station" }, frame },
        { subject: { kind: "boards", id: "s", boards: [{ sessionId: "s", boardId: "b" }] }, frame: { x: 1, y: 2 } },
        { subject: { kind: "desk", stationId: "x" }, frame },
        "noise",
      ],
    })
    const preferences = readBoardPreferences()
    expect(preferences.detached).toEqual([
      { subject: { kind: "station", stationId: "prs" }, frame },
    ])
    expect([...preferences.collapsedStationIds]).toEqual(["a"])
  })

  test("forgetting a window that was never remembered changes nothing", () => {
    writeDocument({ collapsed: [], orders: {}, zoom: 1.25 })
    const before = store().getItem("tend.board")
    forgetDetachedWindow({ kind: "station", stationId: "nobody" })
    expect(store().getItem("tend.board")).toBe(before)
  })
})
