import "../../../testing/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../../../../../packages/renderer/test-support/render"
import type { ConversationToolBodyProps } from "tend/kit"
import { FileCueBody } from "./desk-cue-renderer"

afterEach(cleanup)
const receipt = { kind: "file-cue", version: 1, sessionId: "s", at: "2026-09-14T08:00:00.000Z", target: { machine: "m", root: "work", rootPath: "/repo", path: "src/a.ts", range: { start: { line: 2, column: 0 }, end: { line: 3, column: 2 } } }, observedRevision: "a".repeat(64) }
const props = (value: unknown = receipt): ConversationToolBodyProps => ({ tool: { sessionId: "s", epoch: 1, entryKey: "entry", toolCallId: "call", toolName: "tend", call: null, result: { content: [{ type: "text", text: JSON.stringify(value) }], details: value, isError: false, completeness: "complete" }, partialText: null, phase: "completed" }, fallback: <p>Original result</p>, Diff: () => null })

test("successful real receipt stays readable without a dead return link", () => {
  const view = render(<FileCueBody {...props()} />)
  expect(view.getByText(/Pointed to/)).toBeDefined()
  expect(view.container.textContent).toContain("src/a.ts")
  expect(view.container.textContent).toContain("/repo")
  expect(view.queryByRole("button")).toBeNull()
})

test("only an explicit click calls the same-desk opener", () => {
  const calls: unknown[] = []
  const view = render(<FileCueBody {...props()} onReveal={value => calls.push(value)} />)
  expect(calls).toEqual([])
  fireEvent.click(view.getByRole("button", { name: "Reveal file" }))
  expect(calls).toEqual([receipt])
})

test("invalid, error, incomplete and mismatched receipts preserve selected fallback", () => {
  for (const change of [
    { result: { ...props().tool.result!, isError: true } },
    { result: { ...props().tool.result!, completeness: "preview" as const } },
    { phase: "running" as const },
    { sessionId: "other" },
    { result: null },
  ]) {
    const base = props()
    const view = render(<FileCueBody {...base} tool={{ ...base.tool, ...change }} Next={() => <p>Selected body</p>} />)
    expect(view.getByText("Selected body")).toBeDefined()
    cleanup()
  }
  for (const value of [{ ...receipt, version: 2 }, { ...receipt, target: { ...receipt.target, path: "../escape" } }, { ...receipt, observedRevision: "unknown" }]) {
    const view = render(<FileCueBody {...props(value)} />)
    expect(view.getByText("Original result")).toBeDefined()
    cleanup()
  }
})
