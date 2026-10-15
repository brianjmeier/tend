import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"

import { CodeModeTool, CodeModeToolBody } from "./code-mode"
import type { ConversationToolBodyProps, ConversationToolDiffProps } from "./conversation"

afterEach(cleanup)

type Facts = ConversationToolBodyProps["tool"]
type Run = { readonly outcome: Record<string, unknown>; readonly logs: readonly string[]; readonly calls: readonly { tool: string; count: number }[]; readonly elapsedMs: number | null }

const RUNNING: Run = { outcome: { kind: "running" }, logs: [], calls: [], elapsedMs: null }
const Diff = (_props: ConversationToolDiffProps) => null

const running = (code: string | undefined, overrides: Partial<Facts> = {}): Facts => ({
  sessionId: "s", epoch: 1, entryKey: "e", toolCallId: "cm", toolName: "any_code_mode_tool",
  call: { arguments: code === undefined ? {} : { code }, completeness: "preview" }, inputCompleteness: "preview",
  result: null, partialText: null, phase: "running", detail: { codeMode: RUNNING }, ...overrides,
})
const ended = (code: string, run: Run, isError = false): Facts => ({
  ...running(code), call: { arguments: { code }, completeness: "complete" }, inputCompleteness: "complete",
  result: { content: "the program's report", details: { codeMode: run }, isError, completeness: "complete" }, phase: "completed", detail: { codeMode: run },
})
const returned = (text: string, rest: Partial<Run> = {}): Run => ({ ...RUNNING, outcome: { kind: "returned", text }, ...rest })
const failed = (reason: string, rest: Partial<Run> = {}): Run => ({ ...RUNNING, outcome: { kind: "failed", reason }, ...rest })

const row = (tool: Facts) => render(<CodeModeTool tool={tool} Diff={Diff} fallback={<i>generic fallback</i>} original={<i>original data</i>} />)
const body = (tool: Facts) => renderToStaticMarkup(<CodeModeToolBody tool={tool} Diff={Diff} fallback={<i>generic fallback</i>} />)

describe("a code mode row, from the run its program's transport read", () => {
  test("a program being written says running and shows its code so far with a caret, and nothing to open yet", () => {
    const view = row(running("const evidence =\n  await tool(\"Read\", {"))
    expect(view.getByText("codemode")).toBeDefined()
    expect(view.getByText("running")).toBeDefined()
    expect(view.container.querySelector("[data-code-preview]")!.textContent).toContain("await tool(\"Read\"")
    expect(view.container.querySelector("[data-code-caret]")).not.toBeNull()
    expect(view.queryByRole("button", { name: "Original tool data" })).toBeNull()
    expect(view.queryByText("generic fallback")).toBeNull()
  })

  test("before any code arrives the row is its header alone, and a clipped complete call never pretends to be writing", () => {
    const view = row(running(undefined))
    expect(view.getByText("running")).toBeDefined()
    expect(view.container.querySelector("[data-code-preview]")).toBeNull()
    expect(body(running("text(1);", { inputCompleteness: "complete" }))).not.toContain("data-code-caret")
  })

  test("a running program shows the progress its program printed", () => {
    expect(row(running("text(1);", { partialText: "reading both sources" })).getByText("reading both sources")).toBeDefined()
  })

  test("a finished program reads done with its time, its log lines then its value, and the calls it made", () => {
    const view = row(ended("const a = await tool(\"Read\", {});", returned("Both sources agree.", { logs: ["read a.txt"], elapsedMs: 1200, calls: [{ tool: "Read", count: 2 }, { tool: "mcp__tend__sessions_messages", count: 1 }] })))
    expect(view.getByText("done")).toBeDefined()
    expect(view.getByText("1.2s")).toBeDefined()
    expect(view.container.querySelector("[data-tool-output]")!.textContent).toBe("read a.txt\nBoth sources agree.")
    expect(view.container.textContent).not.toContain("the program's report")
    expect([...view.container.querySelectorAll("[data-codemode-calls] li")].map(item => item.textContent)).toEqual(["Read ×2", "mcp__tend__sessions_messages"])
    cleanup()
    expect(row(ended("text(1);", returned("ok", { elapsedMs: 85 }))).getByText("85ms")).toBeDefined()
  })

  test("a failed program reads failed with its reason in red, and its original data opens from the header", () => {
    const view = row(ended("throw Error(\"no\")", failed("Error: failed at source", { calls: [{ tool: "Read", count: 1 }] }), true))
    expect(view.getByText("failed").className).toContain("text-red")
    expect(view.getByText("Error: failed at source").className).toContain("text-red")
    expect(view.container.querySelectorAll("[data-codemode-calls] li")).toHaveLength(1)
    expect(view.queryByText("original data")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Original tool data" }))
    expect(view.getByText("original data")).toBeDefined()
  })

  test("a one-line program has no line numbers and a longer one is numbered", () => {
    const numbers = (code: string) => [...row(ended(code, returned("ok"))).container.querySelectorAll("[data-code-preview] [aria-hidden='true']")].map(node => node.textContent)
    expect(numbers("text(1);")).toEqual([])
    cleanup()
    expect(numbers("const a = 1;\ntext(a);")).toEqual(["1", "2"])
  })

  test("the body alone draws the program and its output without a header or original-data row", () => {
    const html = body(ended("text(1);", returned("ok")))
    expect(html).toContain("data-code-preview")
    expect(html).toContain(">ok</p>")
    expect(html).not.toContain("codemode")
    expect(html).not.toContain("Original tool data")
  })

  test("a call without a run is the host's row, whatever its name", () => {
    const plain = { ...running("text(1);"), toolName: "codemode", detail: null }
    expect(row(plain).getByText("generic fallback")).toBeDefined()
    expect(body(plain)).toContain("generic fallback")
  })
})
