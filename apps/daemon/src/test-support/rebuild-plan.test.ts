import { expect, test } from "bun:test"

test("the rebuild plan names the catalogued SDK consistently", async () => {
  const plan = await Bun.file(
    new URL("../../../../docs/rebuild-plan.md", import.meta.url),
  ).text()

  expect(plan).toContain("The thirty-one verbs are all writes")
  expect(plan).toContain("- rest a conversation")
  expect(plan).toContain("- show a session spawned unlisted")
  expect(plan).toContain("- permanently delete one session, live or archived")
  expect(plan).not.toContain("- permanently delete one archived session")
  expect(plan).not.toContain("archive it first")
  expect(plan).toContain(
    "- permanently delete every archived session in scope",
  )
  expect(plan).toContain("- send a message to a session")
  expect(plan).toContain("`tend.manage` is public lifecycle machinery")
  expect(plan).toMatch(/not a verb, tool, or wire\s+procedure/)
  expect(plan).not.toContain("The nine verbs are all writes")
  expect(plan).not.toContain("The ten verbs are all writes")
  expect(plan).not.toContain("The twenty-nine verbs are all writes")
  expect(plan).not.toContain("The thirty verbs are all writes")
})

test("the amended law admits the 2026-08-12 collaboration contract", async () => {
  const plan = await Bun.file(
    new URL("../../../../docs/rebuild-plan.md", import.meta.url),
  ).text()

  // actions replace station commands publicly — no alias survives.
  expect(plan).toContain("`actions.<stationId>.<action>`")
  expect(plan).toMatch(/pre-amendment `commands:` key receives one\s+targeted load error/)
  // authenticated action caller and user-only actions.
  expect(plan).toContain('access: "user"')
  expect(plan).toContain("ActionCaller")
  // the mail surface: one verb, two reads, bounded projection.
  expect(plan).toContain("sessions.messages")
  expect(plan).toContain("sessions.await")
  expect(plan).toContain("mail: { revision, count }")
  // generic station-owned session lifecycle dispatch.
  expect(plan).toContain("SessionLifecycleOwner")
  expect(plan).toContain("sessionLifecycle")
  // one implementation behind every projection.
  expect(plan).toMatch(
    /no\s+caller-specific archive, restore, or cleanup paths/,
  )
  // Worker semantics stay out of core.
  expect(plan).toContain("Roles are userland")
})
