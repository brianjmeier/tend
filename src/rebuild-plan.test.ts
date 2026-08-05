import { expect, test } from "bun:test"

test("the rebuild plan names the amended nine-verb SDK consistently", async () => {
  const plan = await Bun.file(
    new URL("../docs/rebuild-plan.md", import.meta.url),
  ).text()

  expect(plan).toContain("The nine verbs are all writes")
  expect(plan).toContain("`tend.manage` is public lifecycle machinery")
  expect(plan).toMatch(/not a tenth verb, tool, or wire\s+procedure/)
  expect(plan).not.toContain("The six verbs are all writes")
})
