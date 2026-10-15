import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { ConversationToolBodyProps, ConversationToolDiffProps } from "tend/kit"
import { cleanup, fireEvent, render as mount } from "../../packages/renderer/test-support/render"
import { PiConversationTool, PiConversationToolBody } from "./conversation-pi"

afterEach(cleanup)

const Diff = ({ file, lines }: ConversationToolDiffProps) => <div data-diff={file}>{lines.map(line => `${line.anchor ?? "_"}:${line.text}`).join("|")}</div>
const facts = (overrides: Partial<ConversationToolBodyProps["tool"]> = {}): ConversationToolBodyProps["tool"] => ({
  sessionId: "s", epoch: 2, entryKey: "e", toolCallId: "c", toolName: "read",
  call: { arguments: { path: "src/app.ts" }, completeness: "complete" },
  result: { content: [{ type: "text", text: "source words" }], details: null, isError: false, completeness: "complete" },
  partialText: null, phase: "completed", ...overrides,
})
const render = (tool: ConversationToolBodyProps["tool"]) => renderToStaticMarkup(<PiConversationToolBody tool={tool} Diff={Diff} fallback={<i>generic fallback</i>} />)

const codemode = (code: string, result: ConversationToolBodyProps["tool"]["result"], overrides: Partial<ConversationToolBodyProps["tool"]> = {}) => facts({
  toolName: "codemode", call: { arguments: { code }, completeness: "complete" }, inputCompleteness: "complete", result, phase: result === null ? "running" : "completed", ...overrides,
})
const done = (text: string, isError = false): ConversationToolBodyProps["tool"]["result"] => ({ content: [{ type: "text", text }], details: { raw: true }, completeness: "complete", isError })
const row = (tool: ConversationToolBodyProps["tool"]) => mount(<PiConversationTool tool={tool} Diff={Diff} fallback={<i>generic fallback</i>} original={<i>original data</i>} />)

describe("the authored codemode row", () => {
  test("a script being written has one header that says it is running, and its first lines with a caret", () => {
    const view = row(codemode("const evidence =\n  await tools.read({", null, { call: { arguments: { code: "const evidence =\n  await tools.read({" }, completeness: "preview" }, inputCompleteness: "preview" }))
    expect(view.getByText("codemode")).toBeDefined()
    expect(view.getByText("running")).toBeDefined()
    expect(view.container.querySelector("[data-code-caret]")).not.toBeNull()
    expect(view.queryByRole("button", { name: "Original tool data" })).toBeNull()
    expect(view.queryByText("generic fallback")).toBeNull()
  })

  test("the empty first argument preview is the header alone, and clipped complete calls never pretend to be writing", () => {
    const view = row(codemode("", null, { call: { arguments: {}, completeness: "preview" }, inputCompleteness: "preview" }))
    expect(view.getByText("codemode")).toBeDefined()
    expect(view.getByText("running")).toBeDefined()
    expect(view.container.querySelector("[data-code-preview]")).toBeNull()
    expect(view.queryByText("generic fallback")).toBeNull()
    expect(render(codemode("text(1);", null, { call: { arguments: { code: "text(1);" }, completeness: "preview" } }))).not.toContain("data-code-caret")
  })

  test("a finished script reads done with its wall time, and the preamble is not repeated", () => {
    const view = row(codemode("text(1);", done("Script completed\nWall time 0.1 seconds\nOutput:\nBoth sources agree.")))
    expect(view.getByText("done")).toBeDefined()
    expect(view.getByText("0.1s")).toBeDefined()
    expect(view.getByText("Both sources agree.")).toBeDefined()
    expect(view.container.textContent).not.toContain("Script completed")
    expect(view.container.textContent).not.toContain("Wall time")
    expect(view.container.textContent).not.toContain("Output:")
  })

  test("an MCP result in the output shows its text, pretty-printed when it is JSON", () => {
    const output = JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ id: "THE-12", state: "open" }) }] })
    const view = row(codemode("text(await tools.linear_get());", done(`Script completed\nWall time 0.4 seconds\nOutput:\n${output}`)))
    const shown = view.container.querySelector("[data-tool-output]")!.textContent
    expect(shown).toContain('"id": "THE-12",')
    expect(shown).not.toContain("content")
    expect(shown).not.toContain("\\n")
  })

  test("fenced output is drawn as code, not as its backticks", () => {
    const view = row(codemode("text(report);", done("Script completed\nOutput:\nTwo rows differ:\n```\nrow 4 | row 9\n```")))
    expect(view.getByText("Two rows differ:")).toBeDefined()
    expect(view.getByText("row 4 | row 9")).toBeDefined()
    expect(view.container.textContent).not.toContain("```")
  })

  test("a one-line script has no line numbers and a longer one is numbered", () => {
    const numbers = (code: string) => [...row(codemode(code, done("ok"))).container.querySelectorAll("[data-code-preview] [aria-hidden='true']")].map(node => node.textContent)
    expect(numbers("text(1);")).toEqual([])
    cleanup()
    expect(numbers("const a = 1;\ntext(a);")).toEqual(["1", "2"])
  })

  test("a failed script reads failed, its message is red, and the original data opens from the header", () => {
    const view = row(codemode("throw Error(\"failed\")", done("Script failed\nWall time 0.2 seconds\nError: failed at source")))
    expect(view.getByText("failed").className).toContain("text-red")
    expect(view.getByText("Error: failed at source").className).toContain("text-red")
    expect(view.queryByText("original data")).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Original tool data" }))
    expect(view.getByText("original data")).toBeDefined()
  })

  test("an error result without a failure preamble is still failed", () => {
    const view = row(codemode("text(1);", done("failed at source", true)))
    expect(view.getByText("failed")).toBeDefined()
    expect(view.getByText("failed at source").className).toContain("text-red")
  })

  test("long output shows its first rows and the rest on Show all", () => {
    const lines = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join("\n")
    const view = row(codemode("text(lines);", done(`Script completed\nOutput:\n${lines}`)))
    const shown = () => view.container.querySelector("[data-tool-output]")!.textContent!
    expect(shown()).toContain("line 12")
    expect(shown()).not.toContain("line 13")
    fireEvent.click(view.getByRole("button", { name: /Show all 30 lines/ }))
    expect(shown()).toContain("line 30")
  })

  test("a result that is not text falls back to the host row", () => {
    const view = row(codemode("text(1);", { content: [{ type: "image", data: "AAAA" }], details: null, completeness: "complete", isError: false }))
    expect(view.getByText("generic fallback")).toBeDefined()
  })

  test("a pi script's nested calls are listed under its output, counted by tool", () => {
    const nested = { nestedCalls: { complete: true, calls: [{ name: "mcp__tend__board_read", arguments: {}, status: "done" }, { name: "read", arguments: {}, status: "done" }, { name: "mcp__tend__board_read", arguments: {}, status: "done" }] } }
    const view = row(codemode("text(1);", { ...done("Script completed\nOutput:\nok")!, details: nested }))
    expect([...view.container.querySelectorAll("[data-codemode-calls] li")].map(item => item.textContent)).toEqual(["mcp__tend__board_read ×2", "read"])
  })

  const claudeRun = (outcome: Record<string, unknown>, isError: boolean) => codemode("const a = await tool(\"Read\", { file_path: \"a.txt\" }); return a.text", {
    content: [{ type: "text", text: "the program's report" }],
    details: { codeMode: { outcome, logs: ["read a.txt"], calls: [{ tool: "Read", count: 2 }, { tool: "mcp__tend__sessions_messages", count: 1 }] } },
    completeness: "complete", isError,
  }, { toolName: "mcp__codemode__run" })

  test("a Claude Code codemode run draws like pi's: the program, what it logged and returned, and the calls it made", () => {
    const view = row(claudeRun({ kind: "returned", text: "Both sources agree." }, false))
    expect(view.getByText("codemode")).toBeDefined()
    expect(view.getByText("done")).toBeDefined()
    expect(view.container.querySelector("[data-code-preview]")!.textContent).toContain("await tool(\"Read\"")
    expect(view.container.querySelector("[data-tool-output]")!.textContent).toBe("read a.txt\nBoth sources agree.")
    expect(view.container.textContent).not.toContain("the program's report")
    expect([...view.container.querySelectorAll("[data-codemode-calls] li")].map(item => item.textContent)).toEqual(["Read ×2", "mcp__tend__sessions_messages"])
  })

  test("a failed Claude Code run reads failed with its reason in red, and keeps the calls that already ran", () => {
    const view = row(claudeRun({ kind: "failed", reason: "Error: boom on purpose" }, true))
    expect(view.getByText("failed").className).toContain("text-red")
    expect(view.container.querySelector("[data-tool-output]")!.textContent).toBe("read a.txt\nError: boom on purpose")
    expect(view.container.querySelectorAll("[data-codemode-calls] li")).toHaveLength(2)
  })

  test("a Claude Code program being written is a codemode row that says running", () => {
    const view = row(codemode("", null, { toolName: "mcp__codemode__run", call: { arguments: {}, completeness: "preview" }, inputCompleteness: "preview" }))
    expect(view.getByText("codemode")).toBeDefined()
    expect(view.getByText("running")).toBeDefined()
    expect(view.queryByText("generic fallback")).toBeNull()
  })

  test("the body alone draws the script and output without a second header or original-data row", () => {
    const html = render(codemode("text(1);", done("Script completed\nOutput:\nok")))
    expect(html).toContain("data-code-preview")
    expect(html).toContain(">ok</p>")
    expect(html).not.toContain("codemode")
    expect(html).not.toContain("Original tool data")
  })
})

describe("the authored Pi conversation tool body", () => {
  test("renders exact known Pi read and bash schemas", () => {
    expect(render(facts())).toContain("source words")
    expect(render(facts({ toolName: "bash", call: { arguments: { command: "bun test" }, completeness: "complete" } }))).toContain("bun test")
  })

  test("falls back for unknown, misleading, malformed, preview and incomplete facts", () => {
    for (const tool of [
      facts({ toolName: "credit_reader" }),
      facts({ toolName: "read", call: { arguments: {}, completeness: "complete" } }),
      facts({ call: { arguments: { path: "src/app.ts" }, completeness: "preview" } }),
      facts({ result: { content: [], details: null, isError: false, completeness: "preview" } }),
      facts({ phase: "unknown" }),
    ]) expect(render(tool)).toContain("generic fallback")
  })

  test("renders old/new edit pairs through the supplied stable Diff", () => {
    const html = render(facts({ toolName: "edit", call: { arguments: { path: "src/app.ts", edits: [{ oldText: "one\ntwo", newText: "uno" }] }, completeness: "complete" } }))
    expect(html).toContain('data-diff="src/app.ts"')
    expect(html).toContain("_:-one|_:-two|_:+uno")
  })

  test("prefers a complete result details.diff and computes authored line anchors", () => {
    const diff = "@@ -3,2 +3,2 @@\n-old\n+new\n same"
    const html = render(facts({ toolName: "edit", call: { arguments: { path: "src/app.ts", oldText: "ignored", newText: "ignored" }, completeness: "complete" }, result: { content: [], details: { diff }, isError: false, completeness: "complete" } }))
    expect(html).toContain("_:@@ -3,2 +3,2 @@|-3:-old|3:+new|4: same")
  })

  test("keeps failed tools and unavailable complete schemas on the host fallback", () => {
    expect(render(facts({ result: { content: [], details: null, isError: true, completeness: "complete" } }))).toContain("generic fallback")
    expect(render(facts({ toolName: "edit", result: null }))).toContain("generic fallback")
  })

  test("bounds authored output with an explicit complete-text affordance", () => {
    const html = render(facts({ result: { content: [{ type: "text", text: "x".repeat(5000) }], details: null, isError: false, completeness: "complete" } }))
    expect(html).toContain("Show complete output")
    expect(html).not.toContain("x".repeat(5000))
  })

  test("falls back rather than dropping unknown result blocks or coercing malformed edit pairs", () => {
    expect(render(facts({ result: { content: [{ type: "text", text: "kept" }, { type: "image", data: "opaque" }], details: null, isError: false, completeness: "complete" } }))).toContain("generic fallback")
    expect(render(facts({ toolName: "edit", call: { arguments: { path: "src/app.ts", oldText: "old", newText: 7 }, completeness: "complete" } }))).toContain("generic fallback")
    expect(render(facts({ toolName: "edit", call: { arguments: { path: "src/app.ts", edits: [{ oldText: false, newText: "new" }] }, completeness: "complete" } }))).toContain("generic fallback")
  })

  test("keeps the Pi skill label inside an exact read body", () => {
    const html = render(facts({ call: { arguments: { path: "/work/skills/review/SKILL.md" }, completeness: "complete" } }))
    expect(html).toContain("Skill · review")
  })
})
