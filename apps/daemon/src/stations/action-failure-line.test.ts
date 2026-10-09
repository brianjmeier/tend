import { expect, test } from "bun:test"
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
