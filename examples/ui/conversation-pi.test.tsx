import { describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { ConversationToolBodyProps, ConversationToolDiffProps } from "tend/kit"
import { PiConversationTool, PiConversationToolBody } from "./conversation-pi"

const Diff = ({ file, lines }: ConversationToolDiffProps) => <div data-diff={file}>{lines.map(line => `${line.anchor ?? "_"}:${line.text}`).join("|")}</div>
const facts = (overrides: Partial<ConversationToolBodyProps["tool"]> = {}): ConversationToolBodyProps["tool"] => ({
  sessionId: "s", epoch: 2, entryKey: "e", toolCallId: "c", toolName: "read",
  call: { arguments: { path: "src/app.ts" }, completeness: "complete" },
  result: { content: [{ type: "text", text: "source words" }], details: null, isError: false, completeness: "complete" },
  partialText: null, phase: "completed", ...overrides,
})
const render = (tool: ConversationToolBodyProps["tool"]) => renderToStaticMarkup(<PiConversationToolBody tool={tool} Diff={Diff} fallback={<i>generic fallback</i>} />)

describe("the authored Pi conversation tool body", () => {
  test("codemode has one quiet tool title and a bounded live preview without surrounding controls", () => {
    const tool = facts({ toolName: "codemode", call: { arguments: { code: "const evidence =\n  await tools.read({" }, completeness: "preview" }, inputCompleteness: "preview", result: null, phase: "running" })
    const html = renderToStaticMarkup(<PiConversationTool tool={tool} Diff={Diff} fallback={<i>generic fallback</i>} />)
    expect(html).toContain(">codemode</p>")
    expect(html).toContain("data-code-preview")
    expect(html).toContain("data-code-caret")
    expect(html).not.toContain("generic fallback")
    expect(html).not.toContain("Follow")
    expect(html).not.toContain("Arguments")
    expect(html).not.toContain("Original tool data")
  })

  test("the empty first argument preview has only its tool title, and clipped complete calls never pretend to be writing", () => {
    const first = facts({ toolName: "codemode", call: { arguments: {}, completeness: "preview" }, inputCompleteness: "preview", result: null, phase: "running" })
    const html = renderToStaticMarkup(<PiConversationTool tool={first} Diff={Diff} fallback={<i>generic fallback</i>} />)
    expect(html).toContain(">codemode</p>")
    expect(html).not.toContain("generic fallback")
    expect(html).not.toContain("data-code-preview")
    expect(render(facts({ ...first, call: { arguments: { code: "text(1);" }, completeness: "preview" }, inputCompleteness: "complete" }))).not.toContain("data-code-caret")
  })

  test("failed codemode keeps its source, failure and original data", () => {
    const html = render(facts({ toolName: "codemode", call: { arguments: { code: "throw Error(\"failed\")" }, completeness: "complete" }, result: { content: [{ type: "text", text: "failed at source" }], details: { raw: true }, completeness: "complete", isError: true } }))
    expect(html).toContain("data-code-preview")
    expect(html).toContain("failed at source")
    expect(html).toContain("text-red")
    expect(html).toContain("Original tool data")
    expect(html).not.toContain("data-code-caret")
  })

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
