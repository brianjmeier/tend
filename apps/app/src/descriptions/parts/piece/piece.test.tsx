import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive } from "../../../../test-support/descriptions/seen-live"
import { boxHeightPx, PHONE_LIGHT } from "../../../../test-support/drawn-style"

afterEach(cleanup)

test("a Piece shows its work, the Tendy who has it read live, its state, its reference and how many checks pass, and its Step in press steps into that garden", () => {
  const { view, seen } = drawnLive('root = Stack("stack", [Piece("Rate limiter per endpoint", "t-reed", "Carrying it to main.", "#482", 11, 12, [])])', fixture())
  const piece = within(view.getByRole("article"))
  expect(piece.getByRole("heading", { name: "Rate limiter per endpoint" })).toBeTruthy()
  expect(piece.getByText("Thistle")).toBeTruthy()
  expect(piece.getByText("Builder")).toBeTruthy()
  expect(piece.getByText("Carrying it to main.")).toBeTruthy()
  expect(piece.getByText("#482")).toBeTruthy()
  const meter = piece.getByRole("progressbar", { name: "11 of 12 checks pass" })
  expect([meter.getAttribute("aria-valuenow"), meter.getAttribute("aria-valuemax")]).toEqual(["11", "12"])
  fireEvent.click(piece.getByRole("button", { name: "Step in" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-reed") } }])
})

test("a Piece with no reference and no checks draws neither, and holds its Ties and Holds", () => {
  const { view } = drawnLive('root = Stack("stack", [Piece("Drop legacy charge columns", "t-moss", "Written.", "", 0, 0, [Tie("waits for the cap", "t-tidal-wren"), Hold("t-pale-rush", "the migration", "It drops a column.", @Do("lift"), @Do("keep"))])])', fixture())
  const piece = within(view.getAllByRole("article")[0]!)
  expect(piece.queryByRole("progressbar")).toBeNull()
  expect(piece.getByRole("button", { name: "waits for the cap Linden" })).toBeTruthy()
  expect(piece.getByRole("button", { name: "Keep it held" })).toBeTruthy()
})

test("a Piece whose Tendy is not here draws one plain line", () => {
  const { view } = drawnLive('root = Stack("stack", [Piece("Rate limiter", "t-nobody", "Written.", "", 0, 0, [])])', fixture())
  expect(view.queryByRole("article")).toBeNull()
  expect([view.container.querySelector("[data-unread]")?.textContent, view.queryByText("t-nobody")]).toEqual(["That Tendy is no longer there.", null])
})

test("on a touch screen a Tie a Piece holds is a line at least 40 px tall", () => {
  const { view } = drawnLive('root = Stack("stack", [Piece("Drop legacy charge columns", "t-moss", "Written.", "", 0, 0, [Tie("waits for the cap", "t-tidal-wren")])])', fixture())
  const tie = within(view.getByRole("article")).getByRole("button", { name: "waits for the cap Linden" })
  expect(boxHeightPx(tie, PHONE_LIGHT) >= 40).toBe(true)
})
