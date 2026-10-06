import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "../../renderer/test-support/render"
import { MarkdownPreview } from "./markdown-preview"

afterEach(cleanup)

test("bare URLs remain readable while explicit link destinations stay behind their labels", () => {
  const address = `https://example.test/${"a".repeat(350)}`
  const view = render(<MarkdownPreview text={`Read ${address} then continue.\n\n[Guide](https://example.test/guide)\n\n![Diagram](https://example.test/diagram.png)`} />)
  expect(view.container.textContent).toContain(`Read ${address} then continue.`)
  expect(view.getByRole("link", { name: address }).getAttribute("href")).toBe(address)
  expect(view.getByRole("link", { name: "Guide" }).getAttribute("href")).toBe("https://example.test/guide")
  expect(view.container.textContent).not.toContain("https://example.test/guide")
  expect(view.container.textContent).toContain("Diagram")
  expect(view.container.querySelector("img")).toBeNull()
})
