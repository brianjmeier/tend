import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Next goes to what needs you from the garden in view, and shows its key", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Next("Next that needs you")])', fixture(), at("t-moss"))
  const press = view.getByRole("button", { name: /^Next that needs you/ })
  expect(press.textContent).toContain("N")
  fireEvent.click(press)
  expect(seen.acts).toEqual([{ kind: "next", tendy: at("t-moss") }])
})
