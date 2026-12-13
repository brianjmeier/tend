import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, within } from "@testing-library/react"

import { TendyId } from "../../../../../../packages/protocol/src/index"
import { fixture } from "../../../../../../packages/view/src/fake"
import { drawnLive, drawnLiveAt } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

const at = (id: string) => TendyId.spelled(id)

test("a Bar says where it sits and holds what is put in it", () => {
  const { view } = drawnLive('root = Stack("stack", [Bar("foot", [Text("One"), Text("Two")])])', fixture())
  const bar = view.container.querySelector<HTMLElement>('[data-bar="foot"]')!
  expect(within(bar).getByText("One")).toBeTruthy()
  expect(within(bar).getByText("Two")).toBeTruthy()
})
