import { expect, test } from "bun:test"
import { Refusal } from "../../../../packages/tend/src/refusals"
import { actionFailureLine } from "./action-failure-line"

test("an action whose code broke is logged as an error that threw, naming the error", () => {
  expect(actionFailureLine("actions.prs.choose", new TypeError("Cannot read properties of undefined (reading 'head')"))).toEqual({
    level: "error", message: "[tend] actions.prs.choose threw TypeError: Cannot read properties of undefined (reading 'head')",
  })
})

test("an action that answered with its own refusal is logged as a warning, not an error", () => {
  expect(actionFailureLine("actions.prs.choose", new Error("#3820 is an ADR: its Push is your own, from its desk."))).toEqual({
    level: "warn", message: "[tend] actions.prs.choose answered: #3820 is an ADR: its Push is your own, from its desk.",
  })
})

test("a command that exited with git's 128 is an error whatever error carried it", () => {
  expect(actionFailureLine("actions.prs.pushPrepared", new Error("git push origin HEAD: fatal: not a git repository (or any of the parent directories): .git"))).toEqual({
    level: "error", message: "[tend] actions.prs.pushPrepared failed: git push origin HEAD: fatal: not a git repository (or any of the parent directories): .git",
  })
  expect(actionFailureLine("actions.prs.pushPrepared", "exit 128").level).toBe("error")
})

test("a station's Refusal, and any refusal built on it, is logged as a warning the action answered", () => {
  class ReportRefused extends Refusal {}
  expect(actionFailureLine("actions.prs.report", new Refusal("The report needs `land`."))).toEqual({
    level: "warn", message: "[tend] actions.prs.report answered: The report needs `land`.",
  })
  expect(actionFailureLine("actions.prs.report", new ReportRefused("The report gives “C” a 147-character `consequence`."))).toEqual({
    level: "warn", message: "[tend] actions.prs.report answered: The report gives “C” a 147-character `consequence`.",
  })
})

test("an error named Refusal, from station code that cannot import the SDK into its browser bundle, is logged as answered", () => {
  class LaneBusy extends Error { override readonly name = "Refusal" }
  expect(actionFailureLine("actions.prs.retry", new LaneBusy("#12's fix assignment is still held by its worker"))).toEqual({
    level: "warn", message: "[tend] actions.prs.retry answered: #12's fix assignment is still held by its worker",
  })
})

test("an error subclass that is not a Refusal is still logged as an error that threw", () => {
  class LaneJammed extends Error {}
  expect(actionFailureLine("actions.prs.report", new LaneJammed("the ledger is unreadable")).level).toBe("error")
  expect(actionFailureLine("actions.prs.report", new RangeError("Invalid array length")).message).toBe("[tend] actions.prs.report threw RangeError: Invalid array length")
})

test("a Refusal carrying git's 128 is still an error", () => {
  expect(actionFailureLine("actions.prs.pushPrepared", new Refusal("git push: fatal: not a git repository")).level).toBe("error")
})
