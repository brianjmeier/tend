import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import type { Done } from "../../description"
import { drawnPressing } from "../seen"

afterEach(cleanup)

const told = (): { readonly heard: [string, Done][]; readonly onDo: (what: string, done: Done) => void } => {
  const heard: [string, Done][] = []
  return { heard, onDo: (what, done) => heard.push([what, done]) }
}

test("a Switch says whether it is on, and flipping it hands on the other side", () => {
  const { heard, onDo } = told()
  const view = drawnPressing('root = Stack("stack", [Switch("Starts work by itself", true, @Do("auto"))])', onDo)
  const flip = view.getByRole("switch", { name: "Starts work by itself" })
  expect(flip.getAttribute("aria-checked")).toBe("true")
  fireEvent.click(flip)
  expect(heard).toEqual([["auto", { kind: "set", value: false }]])
  expect(flip.getAttribute("aria-checked")).toBe("false")
})
