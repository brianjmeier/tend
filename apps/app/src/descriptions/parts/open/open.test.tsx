import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("an Open opens the page it names and tells no Tendy", () => {
  const { view, seen } = drawnLive('root = Stack("row", [Open("Settings", "settings", "settings"), Open("Home", "home", "home"), Open("The kit", "list", "kit")])', fixture())
  fireEvent.click(view.getByRole("button", { name: "Settings" }))
  fireEvent.click(view.getByRole("button", { name: "Home" }))
  fireEvent.click(view.getByRole("button", { name: "The kit" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "settings" } }, { kind: "open", subject: { kind: "home" } }, { kind: "open", subject: { kind: "kit" } }])
  expect(seen.said).toEqual([])
})
