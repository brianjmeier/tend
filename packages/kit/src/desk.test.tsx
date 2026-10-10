import "../../renderer/test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"
import { Desk } from "./desk"

afterEach(cleanup)

test("a Desk opens chat and board without a file region", () => {
  const view = render(<Desk label="Planner" chat={<input aria-label="Message" />} board={<div>Drawing</div>} />)
  expect(view.getByRole("textbox", { name: "Message" })).toBeDefined()
  expect(view.getByText("Drawing")).toBeDefined()
  expect([...view.container.querySelectorAll("[data-region]")].map(node => node.getAttribute("data-region"))).toEqual(["board", "chat"])
})

test("an old file desk restores only chat and board, and opening a tucked board keeps the draft mounted", () => {
  const remembered = JSON.stringify({ v: 2, opened: ["files", "board", "chat"], sizes: { files: 6, board: 4, chat: 3 }, tucked: ["board", "chat"], file: "README.md" })
  const tree = (boardRequest?: { id: number }) => <Desk label="Planner" remembered={remembered} chat={<input aria-label="Message" defaultValue="Keep this draft" />} board={<div>Drawing</div>} {...(boardRequest === undefined ? {} : { boardRequest })} />
  const view = render(tree())
  expect(view.container.querySelector('[data-region="files"]')).toBeNull()
  const editor = view.getByRole("textbox", { name: "Message", hidden: true })
  fireEvent.click(view.getByRole("button", { name: "Bring Chat back" }))
  expect(view.queryByText("Drawing")).toBeNull()
  view.rerender(tree({ id: 1 }))
  expect(view.getByText("Drawing")).toBeDefined()
  expect(view.getByRole("textbox", { name: "Message" })).toBe(editor)
  expect((editor as HTMLInputElement).value).toBe("Keep this draft")
})

test("a restored tucked chat marks activity from its saved revision and clears it when brought back", () => {
  const remembered = JSON.stringify({ v: 2, opened: ["board", "chat"], sizes: { board: 4, chat: 3 }, tucked: ["chat"], chatTuckedAt: 1 })
  const writes: string[] = []
  const view = render(<Desk label="Planner" remembered={remembered} revision={2} onRemember={bytes => writes.push(bytes)} chat={<input aria-label="Message" />} board={<div>Drawing</div>} />)
  const stub = view.getByRole("button", { name: "Bring Chat back" })
  expect(stub.querySelector('[data-state="unread"]')).not.toBeNull()
  fireEvent.click(stub)
  expect(view.getByRole("textbox", { name: "Message" })).toBeDefined()
  expect(JSON.parse(writes[0]!).chatTuckedAt).toBeUndefined()
})

test("changing the session restores that session's layout", () => {
  const tree = (sessionId: string, remembered?: string) => <Desk sessionId={sessionId} label="Planner" chat={<div>Words</div>} board={<div>Drawing</div>} {...(remembered === undefined ? {} : { remembered })} />
  const view = render(tree("first", JSON.stringify({ v: 2, tucked: ["board"] })))
  expect(view.queryByText("Drawing")).toBeNull()
  view.rerender(tree("second"))
  expect(view.getByText("Drawing")).toBeDefined()
})
