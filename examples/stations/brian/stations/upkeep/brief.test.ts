import { expect, test } from "bun:test"

import { buildBrief, rebuildWords } from "./brief"
import type { Case, Size, Spec } from "./memory"
import { upkeepSkill } from "./skill"

const SETUP = "/Users/someone/dev/ai-sharing/brian-setup/tend/contexts"
const held = { id: "R-9", title: "A Worker lands" } as Case
const specOf = (size: Size): Spec => ({ problem: "p", cause: "c", change: "x", tests: "t", size })
const briefsOf = (size: Size): string[] => [buildBrief(held, specOf(size), null, SETUP), rebuildWords(held, specOf(size), SETUP)]

test("every build brief syncs the live setup with sync-setup once the fix is on tend main, and none mirrors by hand while building", () => {
  for (const brief of [...briefsOf("reload"), ...briefsOf("install")]) {
    expect(brief).toContain(`bun examples/stations/brian/scripts/sync-setup.ts ${SETUP}`)
    expect(brief).toContain("Never copy station code into the live setup while you build")
    expect(brief).not.toContain("mirror it into")
  }
})

test("an install-size brief says station code reaches Brian before his install, so what it newly calls is feature-detected; a reload brief does not", () => {
  for (const brief of briefsOf("install")) {
    expect(brief).toContain("feature-detected")
    expect(brief).toContain("falls back to today's behaviour")
  }
  for (const brief of briefsOf("reload")) expect(brief).not.toContain("feature-detected")
})

test("the uplifter skill names the sync and the install rule, and no hand mirroring", () => {
  expect(upkeepSkill).toContain("scripts/sync-setup.ts")
  expect(upkeepSkill).toContain("feature-detected")
  expect(upkeepSkill).toContain("Never copy station code into the live setup while you build")
  expect(upkeepSkill).not.toContain("mirror it into")
})
