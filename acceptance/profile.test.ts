/**
 * A16–A17 are deliberately NOT re-implemented here.
 *
 * The Tend profile's promise — no subagent tools served, one refusal sentence
 * on the code-mode path, no Tend credential in a hand-launched child, and a
 * native profile that is untouched — is already automated at the API level by
 * Arc P's own suites. What is left is only what needs a real Pi: the served
 * tool list of a live session, and one real native subagent run. Those stay on
 * the residual live checklist in `docs/live-acceptance.md`.
 *
 * This file keeps the pointer honest: the suites it names must exist.
 */

import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"

import { BRIAN_SETUP_ROOT, TEST_TIMEOUT_MS } from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  describe("A16/A17 — the profile promises", () => {
    test.skip(
      "A16/A17 are covered by brian-setup/pi/tests and one live checklist item",
      () => {},
    )

    test("Arc P's suites are where this suite says they are", () => {
      for (const suite of [
        "workflow-profile-config.test.ts",
        "workflow-profile-surface.test.ts",
        "ai-pr-review-tend-mode.test.ts",
      ]) {
        expect(existsSync(join(BRIAN_SETUP_ROOT, "pi", "tests", suite))).toBe(true)
      }
    }, TEST_TIMEOUT_MS)
  })
}
