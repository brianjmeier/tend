import { expect, test } from "bun:test"
import { TEND_TOOL_DEFINITIONS } from "./catalogue"

test("board.patch names boardPlace before its shape list, once", () => {
  const description = TEND_TOOL_DEFINITIONS.find(tool => tool.name === "board.patch")!.description
  const place = description.indexOf("boardPlace")
  expect(place).toBeGreaterThan(-1)
  expect(place).toBeLessThan(description.indexOf("Shapes: rect/ellipse/diamond"))
  expect(place).toBeLessThan(description.indexOf("HTML: {id, kind: html"))
  expect(description.lastIndexOf("boardPlace")).toBeLessThan(description.indexOf("HTML: {id, kind: html"))
})
