import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { CodePreview } from "./code-preview"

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
