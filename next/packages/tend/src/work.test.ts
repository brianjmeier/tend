import { expect, test } from "bun:test"

import { briefNames, report, REPORT_CHARS } from "./work"

test("a brief names a call in code style, or as a whole word when the call is not one plain lowercase word", () => {
  expect(briefNames("Write it down with `notes.add`.", "notes.add")).toBe(true)
  expect(briefNames("Then call hours.now.", "hours.now")).toBe(true)
  expect(briefNames("Then call hours.nowhere.", "hours.now")).toBe(false)
  expect(briefNames("Please push when ready.", "push")).toBe(false)
  expect(briefNames("Please `push` when ready.", "push")).toBe(true)
})

test("a report keeps an agent's words up to its limit and cuts the rest", () => {
  expect(report("stuck on CI")).toBe(report("stuck on CI"))
  expect([...report("é".repeat(REPORT_CHARS + 5))].length).toBe(REPORT_CHARS)
})
