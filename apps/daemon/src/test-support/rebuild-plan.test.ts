import { expect, test } from "bun:test"

test("the rebuild plan names the amended twelve-verb SDK consistently", async () => {
  const plan = await Bun.file(
    new URL("../../../../docs/rebuild-plan.md", import.meta.url),
  ).text()

  expect(plan).toContain("The twelve verbs are all writes")
  expect(plan).toContain("- permanently delete one archived session")
  expect(plan).toContain(
    "- permanently delete every archived session in scope",
  )
  expect(plan).toContain("- send a message to a session")
  expect(plan).toContain("`tend.manage` is public lifecycle machinery")
  expect(plan).toMatch(/not a verb, tool, or wire\s+procedure/)
  expect(plan).not.toContain("The nine verbs are all writes")
  expect(plan).not.toContain("The ten verbs are all writes")
})

test("the amended law admits the 2026-08-12 collaboration contract", async () => {
  const plan = await Bun.file(
    new URL("../../../../docs/rebuild-plan.md", import.meta.url),
  ).text()

  // actions replace context commands publicly — no alias survives.
  expect(plan).toContain("`actions.<contextId>.<action>`")
  expect(plan).toMatch(/pre-amendment `commands:` key receives one\s+targeted load error/)
  // authenticated action caller and user-only actions.
  expect(plan).toContain('access: "user"')
  expect(plan).toContain("ActionCaller")
  // the mail surface: one verb, two reads, bounded projection.
  expect(plan).toContain("sessions.messages")
  expect(plan).toContain("sessions.await")
  expect(plan).toContain("mail: { revision, count }")
  // generic context-owned session lifecycle dispatch.
  expect(plan).toContain("SessionLifecycleOwner")
  expect(plan).toContain("sessionLifecycle")
  // one implementation behind every projection.
  expect(plan).toMatch(
    /no\s+caller-specific archive, kill, restore, or cleanup paths/,
  )
  // Worker semantics stay out of core.
  expect(plan).toContain("Roles are userland")
})
