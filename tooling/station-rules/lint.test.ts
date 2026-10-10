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

test("missing entry sources cannot make an empty lint pass", () => {
  expect(() => lintStationRules({ sources: [api], libs, links: [], entries: [entry] })).toThrow(`Entry source not found: ${entry}`)
})
