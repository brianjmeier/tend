import "../../testing/test-dom"

import { describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import type { ConversationToolBodyProps, ConversationToolDiffProps } from "tend/kit"

import { ConversationToolBody } from "./conversation-tools"

const Diff = ({ file, lines }: ConversationToolDiffProps) => <div data-diff={file}>{lines.map(line => `${line.anchor ?? "_"}:${line.text}`).join("|")}</div>
const facts = (overrides: Partial<ConversationToolBodyProps["tool"]> = {}): ConversationToolBodyProps["tool"] => ({
  sessionId: "s", epoch: 2, entryKey: "e", toolCallId: "c", toolName: "read",
  call: { arguments: { path: "src/app.ts" }, completeness: "complete" },
  result: { content: [{ type: "text", text: "source words" }], details: null, isError: false, completeness: "complete" },
  partialText: null, phase: "completed", detail: null, ...overrides,
})
const render = (tool: ConversationToolBodyProps["tool"]) => renderToStaticMarkup(<ConversationToolBody tool={tool} Diff={Diff} fallback={<i>generic fallback</i>} />)

describe("the Workers conversation tool body", () => {
  test("a code mode run draws as its program and output, whichever program ran it", () => {
    const run = { codeMode: { outcome: { kind: "returned", text: "Both sources agree." }, logs: [], calls: [], elapsedMs: null } }
    const html = render(facts({ toolName: "mcp__codemode__run", call: { arguments: { code: "return 1" }, completeness: "complete" }, detail: run }))
    expect(html).toContain("data-code-preview")
    expect(html).toContain("Both sources agree.")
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
