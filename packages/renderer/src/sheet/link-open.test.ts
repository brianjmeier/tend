import { describe, expect, test } from "bun:test"

import type { BoardRecord } from "../../../boards/src/board-geometry"
import type { TendBoardStation, TendBoardSession } from "../../../protocol/src/client"
import { linkChipOf, linkOpeningOf } from "./link-open"

const session = (id: string, boards?: Readonly<Record<string, BoardRecord>>): TendBoardSession => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  ...(boards === undefined
    ? {}
    : { conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 }, boards } }),
})
const station = (id: string, sessions: readonly TendBoardSession[]): TendBoardStation => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  sessions,
  frame: null,
})

describe("opening a linked session", () => {
  test("click = beside; ⌘-click or ctrl-click = a tab here", () => {
    expect(linkOpeningOf({})).toBe("beside")
    expect(linkOpeningOf({ metaKey: true })).toBe("tab")
    expect(linkOpeningOf({ ctrlKey: true })).toBe("tab")
  })

  test("the header chip names the board and the box that stand for the session", () => {
    const stations = [
      station("workers", [
        session("w-extract", {
          proof: {
            name: "diagram-proof",
            revision: 3,
            shapes: [
              { id: "s1", kind: "rect", x: 0, y: 0, w: 10, h: 10, text: "supervisor" },
              { id: "s2", kind: "rect", x: 0, y: 0, w: 10, h: 10, text: "rank by project\nsecond line", link: { session: "c-rank" } },
              { id: "s3", kind: "ellipse", x: 0, y: 0, w: 10, h: 10, link: { session: "c-spike" } },
            ],
          },
        }),
        session("c-rank"),
      ]),
    ]
    expect(linkChipOf("c-rank", stations)).toEqual({ owner: "w-extract", boardId: "proof", board: "diagram-proof", shape: "s2", box: "rank by project", words: "rank by project" })
    expect(linkChipOf("c-spike", stations)?.box).toBe("s3")
    expect(linkChipOf("w-extract", stations)).toBeUndefined()
  })
})
