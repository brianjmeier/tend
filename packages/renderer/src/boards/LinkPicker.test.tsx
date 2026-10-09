import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "../../test-support/render"

import type { BoardRecord, BoardTarget } from "../../../boards/src/board-geometry"
import type { TendBoardSession, TendBoardStation } from "../../../protocol/src/client"
import { boardChoices, LinkPicker } from "./LinkPicker"

afterEach(cleanup)

const board = (name: string): BoardRecord => ({ name, revision: 1, shapes: [] })
const conversation = (id: string, displayName: string, boards?: Record<string, BoardRecord>): TendBoardSession =>
  ({
    id,
    displayName,
    alive: true,
    conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0, ...(boards === undefined ? {} : { boards }) },
  }) as unknown as TendBoardSession

const stations = [
  {
    id: "workers",
    title: "Workers",
    boards: { queue: board("Queue") },
    sessions: [
      conversation("s-lead", "Lead", { index: board("Index"), notes: board("Notes") }),
      conversation("s-w1", "Worker one", { explainer: board("Explainer") }),
      conversation("s-w2", "Worker two"),
      { ...conversation("s-hidden", "Hidden", { secret: board("Secret") }), unlisted: true },
    ],
  },
] as unknown as readonly TendBoardStation[]

const here = { holder: { session: "s-lead" }, name: "Lead", boards: { index: board("Index"), notes: board("Notes") }, board: "index" } as const

describe("the Boards in Link…", () => {
  test("list this holder's other boards first, then every listed conversation's and station's, by name", () => {
    expect(boardChoices(stations, here).map((group) => [group.label, group.items.map((item) => item.label)])).toEqual([
      ["Lead", ["Notes"]],
      ["Worker one", ["Explainer"]],
      ["Workers", ["Queue"]],
    ])
    expect(boardChoices(stations, here)[2]!.items[0]!.to).toEqual({ station: "workers", board: "queue" })
  })

  test("choosing one hands back the board it names, and the board a box goes to now is the checked one", () => {
    const chosen: BoardTarget[] = []
    const view = render(
      <LinkPicker
        stations={stations}
        owner="s-lead"
        boards={{ here, current: { session: "s-w1", board: "explainer" }, onChoose: (to) => chosen.push(to) }}
        onChoose={() => {}}
        onClose={() => {}}
      />,
    )
    const boards = within(view.getByRole("group", { name: "Boards" }))
    const explainer = boards.getByRole("menuitemradio", { name: /Explainer/ })
    expect(explainer.getAttribute("aria-checked")).toBe("true")
    fireEvent.click(boards.getByRole("menuitemradio", { name: /Queue/ }))
    expect(chosen).toEqual([{ station: "workers", board: "queue" }])
  })
})
