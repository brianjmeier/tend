import { expect, test } from "bun:test"
import { emptyLedger, evaluateObligations, evaluateSnapshot, rule, wait, withReads } from "./index"

test("check evidence carries primitive facts and summarizes collections without changing the checks", () => {
  const subject = { facts: { title: "ready", count: 3, ready: true, empty: null, unset: undefined, items: ["private", "contents"], record: { secret: "contents", other: true } }, parent: null }
  const input = { name: "reader", roles: ["author"] }
  const checks = [rule<typeof subject, typeof input>("ready", "not ready", (facts) => facts.facts.ready)]
  const evaluation = evaluateSnapshot(checks, subject, input)
  const reads = { ready: ["", "facts.title", "facts.count", "facts.ready", "facts.empty", "facts.unset", "facts.missing", "parent.name", "missing.child", "facts.items", "facts.record", "input", "input.name", "input.roles", "input.missing"] } as const
  expect(withReads(evaluation.checks, reads, subject, input)).toEqual([{
    name: "ready", reason: "not ready", doesWait: false, passed: true,
    reads: [
      { path: "facts.title", kind: "value", value: "ready" },
      { path: "facts.count", kind: "value", value: 3 },
      { path: "facts.ready", kind: "value", value: true },
      { path: "facts.empty", kind: "value", value: null },
      { path: "facts.unset", kind: "absent" },
      { path: "facts.missing", kind: "absent" },
      { path: "parent.name", kind: "absent" },
      { path: "missing.child", kind: "absent" },
      { path: "facts.items", kind: "list", length: 2 },
      { path: "facts.record", kind: "record", size: 2 },
      { path: "input", kind: "record", size: 2 },
      { path: "input.name", kind: "value", value: "reader" },
      { path: "input.roles", kind: "list", length: 1 },
      { path: "input.missing", kind: "absent" },
    ],
  }])
  expect(evaluation.checks).toEqual([{ name: "ready", reason: "not ready", doesWait: false, passed: true }])
})

test("obligation check evidence resolves the whole input and distinguishes the subject's input field", () => {
  const subject = { allowed: false, inputValue: "subject" }
  const checks = [wait<typeof subject, string>("allowed", "held", (facts) => facts.allowed)]
  const evaluation = evaluateObligations({ checks, obligations: () => ({ owed: [], suspended: null }) }, subject, "reader", emptyLedger(), { route: "work", scope: "now" })
  expect(withReads(evaluation.checks, { allowed: ["allowed", "input", "inputValue"] }, subject, "reader")).toEqual([{
    name: "allowed", reason: "held", doesWait: true, passed: false,
    reads: [
      { path: "allowed", kind: "value", value: false },
      { path: "input", kind: "value", value: "reader" },
      { path: "inputValue", kind: "value", value: "subject" },
    ],
  }])
})

test("a check missing from the reads record throws with its name", () => {
  for (const name of ["unknownRule", "toString"]) {
    const evaluation = evaluateSnapshot([rule<null, undefined>(name, "", () => true)], null, undefined)
    expect(() => withReads(evaluation.checks, {}, null, undefined)).toThrow(name)
  }
})
