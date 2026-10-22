import { expect, test } from "bun:test"
import { lintStationRules } from "./lint"
import { readTypeScriptLibs } from "./typescript-lib"

const libs = await readTypeScriptLibs()
const entry = "examples/stations/brian/stations/fixture/rules.ts"
const api = { path: "examples/stations/brian/lib/rules-engine/rules.ts", text: `export const rule = <F>(name: string, reason: string, holds: (subject: F) => boolean) => ({ name, reason, holds })` }
const run = (text: string, files: readonly { path: string; text: string }[]) => lintStationRules({
  sources: [api, { path: entry, text: `import { rule } from "../../lib/rules-engine/rules"
${text}` }, ...files], libs, links: [], entries: [entry],
}).map(({ finding }) => finding)
const unknownCalls = (findings: readonly string[]) => findings.filter(finding => finding.includes("cannot see what"))

for (const type of ["string", "number", "boolean", "bigint", "null", "undefined", "string | number | boolean | bigint | null | undefined"]) {
  test(`unknown helpers accept primitive subject arguments: ${type}`, () => {
    expect(unknownCalls(run(`type Subject = { value: ${type} }
declare const opaque: (value: unknown, extra: object) => boolean
export const ready = rule("ready", "held", (s: Subject) => opaque(s.value, {}))`, []))).toEqual([])
  })
}

for (const type of ["{ head: string }", "string[]", "() => string", "string | { head: string }", "unknown", "any"]) {
  test(`unknown helpers refuse subject state: ${type}`, () => {
    expect(unknownCalls(run(`type Subject = { value: ${type} }
declare const opaque: (value: unknown) => boolean
export const ready = rule("ready", "held", (s: Subject) => opaque(s.value))`, []))).toEqual([`${entry}:4: cannot see what opaque reads`])
  })
}

test("wrapping a subject cannot conceal an unknown helper", () => {
  expect(unknownCalls(run(`type Subject = { ready: boolean }
declare const opaque: (value: { subject: Subject }) => boolean
export const ready = rule("ready", "held", (s: Subject) => opaque({ subject: s }))`, []))).toEqual([`${entry}:4: cannot see what opaque reads`])
})

test("primitive arguments cannot excuse a subject object receiver", () => {
  expect(unknownCalls(run(`type Subject = { remote: { check(value: string): boolean }; text: string }
export const ready = rule("ready", "held", (s: Subject) => s.remote.check(s.text))`, []))).toEqual([`${entry}:3: cannot see what s.remote.check reads`])
})

test("an unknown primitive receiver remains visible to the lint", () => {
  expect(unknownCalls(run(`interface String { opaque(): boolean }
export const ready = rule("ready", "held", (s: { text: string }) => s.text.opaque())`, []))).toEqual([])
})

test("names must be literal at the rule constructor", () => {
  expect(run(`const name = "ready"
export const ready = rule(name, "held", (s: { ready: boolean }) => s.ready)`, [])).toEqual([`${entry}:3: rule name must be a string literal`])
})

test("clock and randomness aliases in helpers retain their impurity", () => {
  const helper = entry.replace("rules.ts", "helpers.ts")
  expect(run(`import { sample } from "./helpers"
export const ready = rule("ready", "held", (s: { head: string }) => sample(s.head) > 0)`, [
    { path: helper, text: `const now = Date.now
const random = Math.random
const Clock = Date
export const sample = (head: string) => now() + random() + Number(new Clock(head))` },
  ])).toEqual([`${helper}:4: rule ready must not call Date.now`, `${helper}:4: rule ready must not call Math.random`, `${helper}:4: rule ready must not call new Date`])
})

test("local names for clock and randomness are analyzed as local helpers", () => {
  expect(run(`const Math = { random: (s: { ready: boolean }) => s.ready } as const
const Date = { now: (s: { ready: boolean }) => s.ready } as const
export const ready = rule("ready", "held", (s: { ready: boolean }) => Math.random(s) && Date.now(s))`, [])).toEqual([])
})

test("unresolved factory arguments are refused at the hidden call", () => {
  const helper = entry.replace("rules.ts", "helpers.ts")
  expect(unknownCalls(run(`import { make } from "./helpers"
declare const opaque: (s: { ready: boolean }) => boolean
export const ready = make(opaque)`, [
    { path: helper, text: `import { rule } from "../../lib/rules-engine/rules"
export const make = (headOf: (s: { ready: boolean }) => boolean) =>
  rule("ready", "held", (s: { ready: boolean }) => headOf(s))` },
  ]))).toEqual([`${helper}:3: cannot see what headOf reads`])
})

const nestedFactory = (stamp: string) => {
  const helper = entry.replace("rules.ts", "helpers.ts")
  return run(`import { memory } from "./helpers"
${stamp}
export const { isNotParked } = memory(stampOf)
export const parked = isNotParked("fix")`, [
    { path: helper, text: `import { rule } from "../../lib/rules-engine/rules"
export const memory = (stampOf: (s: { head: string; lane: string }) => string) => ({
  isNotParked: (lane: string) => rule("isNotParked", "parked", (s: { head: string; lane: string }) => s.lane !== lane || stampOf(s) === ""),
})` },
  ])
}

test("a factory returned from a factory keeps the outer arguments it closes over", () => {
  expect(unknownCalls(nestedFactory(`const stampOf = (s: { head: string; lane: string }) => s.head`))).toEqual([])
})

test("an opaque outer argument is still refused inside a returned factory", () => {
  expect(unknownCalls(nestedFactory(`declare const stampOf: (s: { head: string; lane: string }) => string`))).toEqual([`${entry.replace("rules.ts", "helpers.ts")}:3: cannot see what stampOf reads`])
})

test("missing entry sources cannot make an empty lint pass", () => {
  expect(() => lintStationRules({ sources: [api], libs, links: [], entries: [entry] })).toThrow(`Entry source not found: ${entry}`)
})

test.each(["Date.now() > 0", "Math.random() > 0", "process.env.PRESSED === '1'"])("skip predicates retain purity lint: %s", when => {
  expect(run(`const base = rule("ready", "held", (s: { ready: boolean }) => s.ready)
export const ready = { ...base, skip: { reason: "press", when: (s: { ready: boolean }) => ${when} } }`, []).some(finding => finding.includes("must not"))).toBe(true)
})

test("skip predicates cannot read mutable module state", () => {
  expect(run(`const state = { pressed: false }
export const ready = { ...rule("ready", "held", (s: { ready: boolean }) => s.ready), skip: { reason: "press", when: (s: { ready: boolean }) => state.pressed } }`, []).some(finding => finding.includes("mutable module-level binding state"))).toBe(true)
})

test("skip predicates retain rule shape restrictions", () => {
  expect(run(`export const ready = { ...rule("ready", "held", (s: { ready: boolean }) => s.ready), skip: { reason: "press", when: (s: { ready: boolean }) => { return s.ready } } }`, []).some(finding => finding.includes("must be one expression"))).toBe(true)
})

const evaluationApi = { path: api.path, text: `${api.text}
export const doesPass = <F>(checks: readonly { holds: (facts: F) => boolean; skip: { reason: string; when: (facts: F) => boolean } | null }[], facts: F) => checks.every(check => check.skip !== null && check.skip.when(facts) || check.holds(facts))` }
const evaluated = (text: string) => lintStationRules({ sources: [evaluationApi, { path: entry, text: `import { rule, doesPass } from "../../lib/rules-engine/rules"
${text}` }], libs, links: [], entries: [entry] }).map(({ finding }) => finding)

test("a known rule array with a declared skip can be evaluated from another rule", () => {
  expect(evaluated(`const ready = { ...rule("ready", "held", (s: { ready: boolean }) => s.ready), skip: { reason: "press", when: (s: { pressed: boolean }) => s.pressed } } as const
export const admitted = rule("admitted", "held", (s: { ready: boolean; pressed: boolean }) => doesPass([ready], s))`)).toEqual([])
})

test("engine evaluation refuses an unknown rule array", () => {
  expect(unknownCalls(evaluated(`declare const checks: readonly { holds: (s: { ready: boolean }) => boolean; skip: null }[]
export const ready = rule("ready", "held", (s: { ready: boolean }) => doesPass(checks, s))`)).length).toBeGreaterThan(0)
})

test("a local evaluator with the same name cannot hide an opaque check", () => {
  expect(unknownCalls(run(`declare const opaque: (s: { ready: boolean }) => boolean
const doesPass = (checks: unknown[], s: { ready: boolean }) => opaque(s)
export const ready = rule("ready", "held", (s: { ready: boolean }) => doesPass([], s))`, []))).toEqual([`${entry}:3: cannot see what opaque reads`])
})

test("engine evaluation keeps an impure held predicate visible", () => {
  expect(evaluated(`const ready = { ...rule("ready", "held", (s: { ready: boolean }) => Date.now() > 0), skip: null }
export const admitted = rule("admitted", "held", (s: { ready: boolean }) => doesPass([ready], s))`).some(finding => finding.includes("must not call Date.now"))).toBe(true)
})

test("engine evaluation refuses mutable module rule arrays", () => {
  expect(evaluated(`const checks = [rule("ready", "held", (s: { ready: boolean }) => s.ready)]
export const admitted = rule("admitted", "held", (s: { ready: boolean }) => doesPass(checks, s))`).some(finding => finding.includes("mutable module-level binding checks"))).toBe(true)
})

test("engine evaluation refuses mutable evaluator containers", () => {
  expect(evaluated(`const evaluator = { run: doesPass }
const ready = { ...rule("ready", "held", (s: { ready: boolean }) => s.ready), skip: null } as const
export const admitted = rule("admitted", "held", (s: { ready: boolean }) => evaluator.run([ready], s))`).some(finding => finding.includes("mutable module-level binding evaluator"))).toBe(true)
})

test("engine evaluation keeps rule construction effects visible", () => {
  expect(evaluated(`const make = () => { Date.now(); return rule("ready", "held", (s: { ready: boolean }) => s.ready) }
export const admitted = rule("admitted", "held", (s: { ready: boolean }) => doesPass([make()], s))`).some(finding => finding.includes("must not call Date.now"))).toBe(true)
})

test("an unresolved later spread can override a known held predicate", () => {
  expect(unknownCalls(evaluated(`declare const override: { readonly holds: (s: { ready: boolean }) => boolean; readonly skip: null }
const ready = { ...rule("ready", "held", (s: { ready: boolean }) => s.ready), ...override } as const
export const admitted = rule("admitted", "held", (s: { ready: boolean }) => doesPass([ready], s))`)).length).toBeGreaterThan(0)
})

test("an unresolved union spread can override a known held predicate", () => {
  expect(unknownCalls(evaluated(`declare const makeOverride: () => { readonly holds: (s: { ready: boolean }) => boolean; readonly skip: null } | { readonly other: boolean }
const override = makeOverride()
const ready = { ...rule("ready", "held", (s: { ready: boolean }) => s.ready), ...override } as const
export const admitted = rule("admitted", "held", (s: { ready: boolean }) => doesPass([ready], s))`)).length).toBeGreaterThan(0)
})

const evaluatedNestedFactory = (stamp: string) => lintStationRules({ sources: [evaluationApi, { path: entry, text: `import { rule, doesPass } from "../../lib/rules-engine/rules"
${stamp}
const memory = (stampOf: (s: { head: string; lane: string }) => string) => ({
  isNotParked: (lane: string) => ({ ...rule("isNotParked", "parked", (s: { head: string; lane: string }) => s.lane !== lane || stampOf(s) === ""), skip: null }),
})
const { isNotParked } = memory(stampOf)
const rules = [isNotParked("fix")] as const
export const admitted = rule("admitted", "held", (s: { head: string; lane: string }) => doesPass(rules, s))` }], libs, links: [], entries: [entry] }).map(({ finding }) => finding)

test("engine evaluation sees through a factory returned from a factory", () => {
  expect(unknownCalls(evaluatedNestedFactory(`const stampOf = (s: { head: string; lane: string }) => s.head`))).toEqual([])
})

test("engine evaluation still refuses an opaque outer argument of a returned factory", () => {
  expect(unknownCalls(evaluatedNestedFactory(`declare const stampOf: (s: { head: string; lane: string }) => string`)).length).toBeGreaterThan(0)
})

test("unrelated station data can have a skip property", () => {
  expect(run(`export const options = { skip: true } as const
export const ready = rule("ready", "held", (s: { ready: boolean }) => s.ready)`, [])).toEqual([])
})

test("a shorthand skip retains purity lint", () => {
  expect(run(`const skip = { reason: "press", when: (s: { ready: boolean }) => Date.now() > 0 } as const
export const ready = { ...rule("ready", "held", (s: { ready: boolean }) => s.ready), skip } as const`, []).some(finding => finding.includes("must not call Date.now"))).toBe(true)
})

test.each(['["holds"]', '[key]'])("computed overrides stay visible to evaluation: %s", key => {
  expect(unknownCalls(evaluated(`declare const opaque: (s: { ready: boolean }) => boolean
declare const key: string
const ready = { ...rule("ready", "held", (s: { ready: boolean }) => s.ready), ${key}: opaque } as const
export const admitted = rule("admitted", "held", (s: { ready: boolean }) => doesPass([ready], s))`)).length).toBeGreaterThan(0)
})
