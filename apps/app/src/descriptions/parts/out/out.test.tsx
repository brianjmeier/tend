import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("Out steps from the garden in view to the garden around it", () => {
  const { view, seen } = drawnLiveAt('root = Stack("row", [Out("Out")])', fixture(), TendyId.spelled("t-quiet-heron"))
  fireEvent.click(view.getByRole("button", { name: "Out" }))
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") } }])
})

test("at Home there is nowhere out to go", () => {
  const { view } = drawnLive('root = Stack("row", [Out("Out")])', fixture())
  expect((view.getByRole("button", { name: "Out" }) as HTMLButtonElement).disabled).toBe(true)
})
