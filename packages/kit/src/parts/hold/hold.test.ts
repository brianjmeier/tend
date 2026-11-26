import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Hold names its holder, what it holds and why, and both its presses are @Do", () => {
  expect(said(inStack('Hold("t-pale-rush", "the migration", "It drops a column.", @Do("lift"), @Do("keep"))'))).toEqual([])
  expect(said(inStack('Hold("t-pale-rush", "the migration", "", @Do("lift"), @Do("keep"))')).length).toBe(1)
  expect(said(inStack('Hold("t-pale-rush", "the migration", "It drops a column.", @OpenUrl("https://example.com"), @Do("keep"))')).length).toBeGreaterThan(0)
})
