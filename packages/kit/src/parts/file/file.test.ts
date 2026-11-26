import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a File has a path, a size, a line, and two things to do", () => {
  expect(said(inStack('File("a.sql", "42 lines", "The new table.", @Do("look"), @Do("keep"))'))).toEqual([])
  expect(said(inStack('File("a.sql", "42 lines", "The new table.", @Do("look"), @OpenUrl("https://example.com"))'))).toEqual([expect.stringMatching(/^In root, File /)])
})
