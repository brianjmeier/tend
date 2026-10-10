import { expect, test } from "bun:test"

import { auditTokens } from "./token-audit"

test("the audit measures every pair in both themes", () => {
  const results = auditTokens()
  expect(results.filter((result) => result.theme === "light").length).toBe(results.filter((result) => result.theme === "dark").length)
  expect(results.length).toBeGreaterThan(0)
})
