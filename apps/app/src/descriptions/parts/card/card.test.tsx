import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"

import { drawnFrom } from "../../../../test-support/descriptions/seen"
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("a Card holds what is put in it", () => {
  const view = drawnFrom('root = Stack("stack", [Card([Text("Inside a card")])])')
  expect(within(view.getByRole("article")).getByText("Inside a card")).toBeTruthy()
})

test("a note a Tendy wrote on its board is a card the person deletes: selected, its bar names it by its title, and Delete sends the erase of that note by its name, the same erase an agent's board.erase makes", () => {
  const moss = TendyId.spelled("t-moss")
  const { view, seen } = drawnLiveAt('root = Stack("stack", [projectOrder])\nprojectOrder = Card([Title("The order")])', fixture(), moss)
  fireEvent.click(view.getByRole("article"))
  expect(view.getByRole("toolbar", { name: "What you can do with The order" })).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: 'Delete "The order"' }))
  expect(seen.acts).toEqual([{ kind: "erase", tendy: moss, card: { kind: "note", name: "project-order" } }])
})

test("a card written inside another part, with no name of its own, is no note and offers no Delete", () => {
  const { view } = drawnLiveAt('root = Stack("stack", [Card([Title("Inline")])])', fixture(), TendyId.spelled("t-moss"))
  fireEvent.click(view.getByRole("article"))
  expect(view.queryByRole("button", { name: /^Delete/ })).toBeNull()
})
