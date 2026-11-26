import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup } from "@testing-library/react"

import { drawnFrom } from "../seen"

afterEach(cleanup)

test("a Badge draws its words", () => {
  expect(drawnFrom('root = Stack("stack", [Badge("Going", "good")])').getByText("Going")).toBeTruthy()
})
