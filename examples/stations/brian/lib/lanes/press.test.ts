import { expect, test } from "bun:test"
import { evaluateSnapshot, obligations, rule, traceRule, wait } from "../rules-engine"
import { pressSkip, skipOnPress } from "./lane"

type Facts = { memory: { pressed: boolean }; ready: boolean }
const facts = (pressed: boolean): Facts => ({ memory: { pressed }, ready: false })

test("a declared press skip passes without reading the skipped predicate", () => {
  const check = skipOnPress(rule<Facts>("ready", "not ready", (f) => f.ready))
  const native = evaluateSnapshot([check], facts(true), "me")
  expect(native.decision).toEqual({ kind: "start" })
  expect(native.checks[0]).toMatchObject({ passed: true, skipped: "press" })
  expect(traceRule(check, facts(true), "me")).toEqual({ result: true, reads: [{ path: "memory.pressed", kind: "value", value: true }] })
  expect(evaluateSnapshot([check], facts(false), "me").decision).toMatchObject({ kind: "refused", reason: "not ready" })
  expect(traceRule(check, facts(false), "me").reads).toEqual([
    { path: "memory.pressed", kind: "value", value: false },
    { path: "ready", kind: "value", value: false },
  ])
})

test("a press leaves checks without a declared skip in force, including waits", () => {
  const checks = [skipOnPress(rule<Facts>("ready", "not ready", (f) => f.ready)), wait<Facts>("safe", "wait for safety", (f) => f.ready)]
  expect(evaluateSnapshot(checks, facts(true), "me").decision).toEqual({ kind: "refused", name: "safe", reason: "wait for safety", doesWait: true })
})

test("the engine accepts a generic skip independently of lane memory", () => {
  const check = { ...rule<{ manual: boolean }>("ready", "not ready", () => false), skip: { reason: "manual", when: (f: { manual: boolean }) => f.manual } }
  expect(evaluateSnapshot([check], { manual: true }, "me").checks[0]).toMatchObject({ passed: true, skipped: "manual" })
})

test("a press can skip an obligation suspension through its declared facts adapter", () => {
  const owed = obligations<{ subject: Facts }>([
    { name: "work", when: () => true, owed: () => [{ id: "work", reason: "work" }] },
  ], [{ name: "ready", holds: (f) => f.subject.ready, reason: () => "not ready", skip: pressSkip((f: { subject: Facts }) => f.subject) }], () => [])
  expect(owed({ subject: facts(false) }).suspended).toMatchObject({ reason: "not ready" })
  expect(owed({ subject: facts(true) })).toEqual({ owed: [{ id: "work", reason: "work" }], suspended: null })
})
