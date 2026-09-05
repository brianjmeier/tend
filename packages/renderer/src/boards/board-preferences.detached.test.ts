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

  test("a window of boards keeps its handle and its boards; the older one-board shape still reads", () => {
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
      { subject: { kind: "boards", id: "w1", boards: [{ sessionId: "ses_1", boardId: "b2" }, { sessionId: "ses_2", boardId: "c1" }] }, frame },
      { subject: { kind: "boards", id: "ses_2.c9", boards: [{ sessionId: "ses_2", boardId: "c9" }] }, frame },
      { subject: { kind: "boards", id: "w3", boards: [{ sessionId: "s", boardId: "b" }] }, frame },
    ])
    /* Told what it holds now, a window keeps its frame. */
    updateDetachedBoards("w1", [{ sessionId: "ses_2", boardId: "c1" }])
    expect(stored().detached[0]).toEqual({
      subject: { kind: "boards", id: "w1", boards: [{ sessionId: "ses_2", boardId: "c1" }] },
      frame,
    })
    forgetDetachedWindow({ kind: "boards", id: "ses_2.c9", boards: [] })
    expect(stored().detached.map((entry: { subject: { id?: string } }) => entry.subject.id)).toEqual(["w1", "w3"])
  })

  test("are remembered one per subject, with their frame, and forgotten one at a time", () => {
    rememberDetachedWindow({ subject: { kind: "context", contextId: "prs" }, frame })
    rememberDetachedWindow({ subject: { kind: "boards", id: "w1", boards: [{ sessionId: "ses_1", boardId: "b1" }] }, frame })
    rememberDetachedWindow({
      subject: { kind: "context", contextId: "prs" },
      frame: { ...frame, x: 400 },
    })

    expect(readBoardPreferences().detached).toEqual([
      { subject: { kind: "boards", id: "w1", boards: [{ sessionId: "ses_1", boardId: "b1" }] }, frame },
      { subject: { kind: "context", contextId: "prs" }, frame: { ...frame, x: 400 } },
    ])
    expect(stored().detached).toHaveLength(2)

    forgetDetachedWindow({ kind: "boards", id: "w1", boards: [] })
    expect(readBoardPreferences().detached).toEqual([
      { subject: { kind: "context", contextId: "prs" }, frame: { ...frame, x: 400 } },
    ])
    forgetDetachedWindow({ kind: "context", contextId: "prs" })
    expect(readBoardPreferences().detached).toBeUndefined()
    expect("detached" in stored()).toBe(false)
  })

  test("a malformed entry is dropped alone; the rest of the document stands", () => {
    writeDocument({
      collapsed: ["a"],
      orders: {},
      detached: [
        { subject: { kind: "context", contextId: "prs" }, frame },
        { subject: { kind: "context" }, frame },
        { subject: { kind: "boards", id: "s", boards: [{ sessionId: "s", boardId: "b" }] }, frame: { x: 1, y: 2 } },
        { subject: { kind: "desk", contextId: "x" }, frame },
        "noise",
      ],
    })
    const preferences = readBoardPreferences()
    expect(preferences.detached).toEqual([
      { subject: { kind: "context", contextId: "prs" }, frame },
    ])
    expect([...preferences.collapsedContextIds]).toEqual(["a"])
  })

  test("forgetting a window that was never remembered changes nothing", () => {
    writeDocument({ collapsed: [], orders: {}, zoom: 1.25 })
    const before = store().getItem("tend.board")
    forgetDetachedWindow({ kind: "context", contextId: "nobody" })
    expect(store().getItem("tend.board")).toBe(before)
  })
})
