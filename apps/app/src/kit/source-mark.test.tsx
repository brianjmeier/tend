import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { SourceMark } from "./source-mark"

afterEach(cleanup)

test("a source mark says where the value comes from, and offers no press of its own", () => {
  const view = render(<SourceMark from="as Home" />)
  expect([view.getByText("as Home") !== null, view.queryByRole("button")]).toEqual([true, null])
})
