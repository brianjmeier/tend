import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Next goes to what needs you from the garden in view, shows its key and says in words where it goes", () => {
  const { view, seen } = drawnLiveAt('root = Stack("stack", [Next("Tend")])', fixture(), at("t-moss"))
  const press = view.getByRole("button", { name: "Tend" })
  expect([press.querySelector("kbd")?.textContent, press.getAttribute("aria-describedby") === null ? null : document.getElementById(press.getAttribute("aria-describedby")!)?.textContent]).toEqual(["T", "Go to the next thing that waits on you."])
  fireEvent.click(press)
  expect(seen.acts).toEqual([{ kind: "next", tendy: at("t-moss") }])
})
