/**
 * The page's one scroll box remembers where each station was left (ledger
 * 322): a tab switch or a remount brings the page back at that scroll, and
 * a redraw that empties the page for a beat — the box clamps to the top
 * while the rows are away — does not lose it.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../test-support/render"

import { createFakeTendClient, type TendBoardStation } from "../../../protocol/src/client"
import { StationPage } from "./StationPage"

afterEach(cleanup)

const station = (id: string): TendBoardStation => ({
  id,
  title: "Backlog",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions: [],
  frame: null,
})

const verbs = { release: () => {}, reload: () => {}, history: () => {}, archiveResting: () => {}, openPage: () => {}, closeTab: () => {} }

const page = (id: string, rows: number) => (
  <StationPage
    now={0}
    station={station(id)}
    pin={undefined}
    client={createFakeTendClient({ status: "connecting" })}
    verbs={verbs}
    onRefuse={() => {}}
    renderBody={() => <div>{Array.from({ length: rows }, (_, index) => <p key={index}>row {index}</p>)}</div>}
  />
)

const boxOf = () => document.querySelector("div.overflow-y-auto") as HTMLDivElement

/** happy-dom lays nothing out: the box is told how tall its rows stand. */
const holding = (scrollHeight: number, clientHeight = 400) => {
  const box = boxOf()
  Object.defineProperty(box, "scrollHeight", { configurable: true, get: () => scrollHeight })
  Object.defineProperty(box, "clientHeight", { configurable: true, get: () => clientHeight })
}

const leftAt = (top: number) => {
  boxOf().scrollTop = top
  fireEvent.scroll(boxOf())
}

describe("the page's scroll memory", () => {
  test("a page comes back at the scroll it was left at", () => {
    const first = render(page("backlog", 40))
    holding(1600)
    leftAt(520)
    first.unmount()

    const again = render(page("backlog", 40))
    holding(1600)
    again.rerender(page("backlog", 40))

    expect(boxOf().scrollTop).toBe(520)
  })

  test("a redraw that empties the page for a beat does not lose the scroll", () => {
    const view = render(page("prs", 40))
    holding(1600)
    leftAt(520)

    view.rerender(page("prs", 0))
    holding(400)
    leftAt(0)

    view.rerender(page("prs", 40))
    holding(1600)
    view.rerender(page("prs", 40))

    expect(boxOf().scrollTop).toBe(520)
  })

  test("each station's page keeps its own scroll", () => {
    const view = render(page("workers", 40))
    holding(1600)
    leftAt(300)
    view.unmount()

    const other = render(page("shells", 40))
    holding(1600)
    other.rerender(page("shells", 40))

    expect(boxOf().scrollTop).toBe(0)
  })
})
