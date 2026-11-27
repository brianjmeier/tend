import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent } from "@testing-library/react"

import type { Done, Pressed } from "../../description"
import { drawnPressing } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const told = (): { readonly heard: [string, Done][]; readonly onDo: (pressed: Pressed) => void } => {
  const heard: [string, Done][] = []
  return { heard, onDo: ({ what, done }) => heard.push([what, done]) }
}

test("a FolderField shows its path, and choosing a folder is handed to the page as a press", () => {
  const { heard, onDo } = told()
  const view = drawnPressing('root = Stack("stack", [FolderField("Code", "~/work/shop", @Do("code-folder")), FolderField("Own", "", @Do("own-folder"))])', onDo)
  expect(view.getByText("~/work/shop")).toBeTruthy()
  expect(view.getByText("No folder chosen")).toBeTruthy()
  fireEvent.click(view.getByRole("button", { name: "Choose a folder for Code" }))
  expect(heard).toEqual([["code-folder", { kind: "pressed" }]])
})
