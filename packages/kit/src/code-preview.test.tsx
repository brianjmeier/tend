import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { CodePreview, ToolOutput } from "./code-preview"

test("live code keeps its first twelve lines and never inserts controls or a header", () => {
  const source = Array.from({ length: 20 }, (_, index) => `const line${index + 1} = ${index};`).join("\n")
  const html = renderToStaticMarkup(<CodePreview source={source} streaming />)
  expect(html).toContain("line1")
  expect(html).toContain("line12")
  expect(html).not.toContain("line13")
  expect(html).not.toContain("button")
  expect(html).not.toContain("header")
  expect(html).not.toContain("data-code-caret")
})

test("an incomplete visible line follows the real source, without executing or coercing it", () => {
  const html = renderToStaticMarkup(<CodePreview source={'const result = "<script>";\n  text(result.'} streaming />)
  expect(html).toContain("&lt;script&gt;")
  expect(html).toContain("  text")
  expect(html).toContain("data-code-caret")
  expect(renderToStaticMarkup(<CodePreview source="text(1);" />)).not.toContain("data-code-caret")
})

test("a complete script wraps its long lines, numbers only when it has more than one, and shows the rest on Show all", () => {
  const long = `text("${"x".repeat(300)}");`
  const one = renderToStaticMarkup(<CodePreview source={long} />)
  expect(one).toContain("x".repeat(300))
  expect(one).toContain("whitespace-pre-wrap")
  expect(one).not.toContain("aria-hidden=\"true\" class=\"select-none")
  const source = Array.from({ length: 20 }, (_, index) => `const line${index + 1} = ${index};`).join("\n")
  const html = renderToStaticMarkup(<CodePreview source={source} />)
  expect(html).toContain(">12</span>")
  expect(html).not.toContain("line13")
  expect(html).toContain("Show all 20 lines")
})

test("tool output draws JSON and fences as code blocks and prose as wrapped text, red when it failed", () => {
  const html = renderToStaticMarkup(<ToolOutput text={"Rows:\n```\na | b\n```"} />)
  expect(html).toContain(">Rows:</p>")
  expect(html).toContain("a | b")
  expect(html).not.toContain("```")
  expect(renderToStaticMarkup(<ToolOutput text="broke" tone="error" />)).toContain("text-red")
  expect(renderToStaticMarkup(<ToolOutput text={'{"id":7}'} />)).toContain("text-amber")
})
