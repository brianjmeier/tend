import "../../renderer/test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../renderer/test-support/render"
import { Desk } from "./desk"
import type { BoardAim } from "./desk"
import type { DeskFilesPort } from "./desk-files"
import type { SessionRevealed } from "../../protocol/src/session-reveal"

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

const oneFile: DeskFilesPort = {
  list: async (path) => ({ kind: "folder", root: "/work", path, entries: [{ name: "notes.txt", kind: "file" }], omitted: 0 }),
  read: async (path) => ({ kind: "text", root: "/work", path, text: "hello\n", stamp: { size: 6, modifiedMs: 1 } }),
  openInEditor: null,
}

test("given the session's files, the Desk holds a Files region that starts tucked and remembers being opened", async () => {
  const writes: string[] = []
  const view = render(<Desk label="Planner" files={oneFile} onRemember={bytes => writes.push(bytes)} chat={<div>Words</div>} board={<div>Drawing</div>} />)
  expect(view.queryByRole("tree")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Bring Files back" }))
  await waitFor(() => expect(view.getByRole("treeitem", { name: "notes.txt" })).toBeDefined())
  const saved = JSON.parse(writes.at(-1)!)
  expect(saved.v).toBe(3)
  expect(saved.tucked).not.toContain("files")
  cleanup()
  const again = render(<Desk label="Planner" files={oneFile} remembered={writes.at(-1)!} chat={<div>Words</div>} board={<div>Drawing</div>} />)
  await waitFor(() => expect(again.getByRole("treeitem", { name: "notes.txt" })).toBeDefined())
})

test("a revealed file brings the Files region back and opens it, once per reveal, and the chip shows it again", async () => {
  const writes: string[] = []
  const tree = (reveal: SessionRevealed | null, remembered?: string) => <Desk label="Planner" files={oneFile} reveal={reveal} onRemember={bytes => writes.push(bytes)} {...(remembered === undefined ? {} : { remembered })} chat={<div>Words</div>} board={<div>Drawing</div>} />
  const view = render(tree(null))
  expect(view.queryByRole("tree")).toBeNull()
  const shown: SessionRevealed = { nonce: 1, target: { kind: "file", path: "notes.txt", line: 1 } }
  view.rerender(tree(shown))
  await waitFor(() => expect(view.container.querySelector('[data-file-open="notes.txt"]')).not.toBeNull())
  expect(view.queryByRole("button", { name: "Bring Files back" })).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Back to the files" }))
  fireEvent.click(view.getByRole("button", { name: "notes.txt:1" }))
  await waitFor(() => expect(view.container.querySelector('[data-file-open="notes.txt"]')).not.toBeNull())
  const left = writes.at(-1)!
  expect(JSON.parse(left).revealSeen).toBe(1)
  cleanup()
  const again = render(tree(shown, JSON.stringify({ ...JSON.parse(left), tucked: ["files"] })))
  await waitFor(() => expect(again.getByRole("button", { name: "Bring Files back" })).toBeDefined())
  expect(again.queryByText("hello")).toBeNull()
})

test("a revealed board hands the board region its aim", () => {
  const aims: (BoardAim | null)[] = []
  const tree = (reveal: SessionRevealed | null) => <Desk label="Planner" boardOpen={false} reveal={reveal} chat={<div>Words</div>} board={(aim) => { aims.push(aim); return <div>Drawing {aim?.shape ?? "whole"}</div> }} />
  const view = render(tree(null))
  expect(view.queryByText(/Drawing/)).toBeNull()
  view.rerender(tree({ nonce: 3, target: { kind: "board", board: "plan", shape: "parse", element: null } }))
  expect(view.getByText("Drawing parse")).toBeDefined()
  expect(aims.at(-1)).toMatchObject({ board: "plan", shape: "parse", selector: null })
})

test("a board too narrow to read grows its region — the wider share is stored like a drag's", () => {
  const writes: string[] = []
  let ask: ((px: number) => void) | undefined
  const view = render(<Desk label="Planner" onRemember={bytes => writes.push(bytes)} chat={<div>Words</div>} board={(_aim, needsRoom) => { ask = needsRoom; return <div>Drawing</div> }} />)
  for (const section of view.container.querySelectorAll<HTMLElement>("[data-region]")) {
    const width = section.getAttribute("data-region") === "board" ? 400 : 600
    const box = { top: 0, bottom: 900, height: 900, left: 0, right: width, width, x: 0, y: 0 }
    section.getBoundingClientRect = () => ({ ...box, toJSON: () => box }) as DOMRect
  }
  act(() => ask?.(900))
  const saved = JSON.parse(writes.at(-1)!)
  expect(saved.sizes.board).toBeCloseTo(4.48, 10)
  expect(saved.sizes.chat).toBeCloseTo(2.52, 10)
})
