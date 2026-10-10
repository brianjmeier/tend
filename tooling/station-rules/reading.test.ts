import { expect, test } from "bun:test"
import { READS } from "../../examples/stations/brian/stations/prs/rules.reads"
import { rulesReading } from "./reading"

const reads = {
  under: ["gh.head.sha", "gh.head.ref", "memory.head"],
  unrelated: ["gh.headline", "parent.gh.head"],
  over: ["gh"],
  input: ["input"],
  equal: ["gh.head", "gh.author"],
} as const

test("rulesReading returns sorted rules and matching reads for equal, child and parent paths", () => {
  expect(rulesReading(reads, "gh.head")).toEqual([
    { name: "equal", reads: ["gh.head"] },
    { name: "over", reads: ["gh"] },
    { name: "under", reads: ["gh.head.ref", "gh.head.sha"] },
  ])
})

test("rulesReading treats input as a read path", () => {
  expect(rulesReading(reads, "input")).toEqual([{ name: "input", reads: ["input"] }])
  expect(rulesReading(reads, "input.name")).toEqual([{ name: "input", reads: ["input"] }])
})

test("rulesReading returns no rules for an unrelated path", () => {
  expect(rulesReading(reads, "missing")).toEqual([])
})

test("the committed PR reads pin the rules reading gh.promoteFrom", () => {
  expect(rulesReading(READS, "gh.promoteFrom")).toEqual([
    { name: "doesOweFix", reads: ["gh.promoteFrom"] },
    { name: "gaveUpOnMineRefused", reads: ["gh.promoteFrom"] },
    { name: "isFixable", reads: ["gh.promoteFrom"] },
    { name: "isLeftToYou", reads: ["gh.promoteFrom"] },
    { name: "isNotPromoting", reads: ["gh.promoteFrom"] },
  ])
})

test("whole-subject rules are listed for every queried path", () => {
  expect(rulesReading({ whole: [""] }, "gh.head")).toEqual([{ name: "whole", reads: [""] }])
  expect(rulesReading({ whole: [""] }, "missing.path")).toEqual([{ name: "whole", reads: [""] }])
})
