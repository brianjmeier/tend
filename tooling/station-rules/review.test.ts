import { expect, test } from "bun:test"
import { analyzeClosureReads, lintStationRules } from "./reads"
import { generateReadsFile } from "./reads-file"
import { readTypeScriptLibs } from "./typescript-lib"

const libs = await readTypeScriptLibs()
const lib = "examples/stations/brian/lib/rules-engine"
const entry = "examples/stations/brian/stations/fixture/rules.ts"
const api = { path: `${lib}/rules.ts`, text: `export const rule = <F>(name: string, reason: string, holds: (f: F) => boolean) => ({ name, reason, holds })` }
const inputOf = (body: string, extra: readonly { path: string; text: string }[]) => ({ sources: [api, { path: entry, text: `import { rule } from "../../lib/rules-engine/rules"
type PR = { gh: { head: string; isDraft: boolean; number: number }; memory: { owed: boolean } }
${body}` }, ...extra], libs, links: [], entries: [entry] })

test.each([
  ['object', 'const box = { until: 0 }; const bump = () => { box.until++ }', 'box.until <= pr.gh.number'],
  ['Map', 'const box = new Map<number, boolean>()', 'box.get(pr.gh.number) === true'],
  ['Set', 'const box = new Set<number>()', 'box.has(pr.gh.number)'],
  ['WeakMap', 'const box = new WeakMap<object, boolean>()', 'box.has(pr)'],
  ['array', 'const box: number[] = []', 'box.includes(pr.gh.number)'],
  ['iterated array', 'const box: number[] = []', 'box.some(n => n === pr.gh.number)'],
  ['closure', 'const make = () => { let n = 0; return () => ++n }; const box = make()', 'box() > pr.gh.number'],
  ['global regexp', 'const box = /draft/g', 'box.test(pr.gh.head)'],
  ['sticky regexp', 'const box = /draft/y', 'box.test(pr.gh.head)'],
  ['nested mutable', 'const box: { readonly inner: { until: number } } = { inner: { until: 0 } }', 'box.inner.until <= pr.gh.number'],
])("rules refuse module const state: %s", (_name, setup, holds) => {
  const findings = lintStationRules(inputOf(`${setup}\nexport const r = rule("r", "held", (pr: PR) => ${holds})`, []))
  expect(findings.some(({ finding }) => /rule r must not read mutable module-level binding box/.test(finding))).toBe(true)
})

test.each([
  ['const box = { until: 0 } as const', 'box.until'],
  ['const box: { readonly inner: { readonly until: number } } = { inner: { until: 0 } }', 'box.inner.until'],
  ['const box: readonly number[] = [0]', 'box[0]'],
  ['const box = Object.freeze({ inner: Object.freeze({ until: 0 }) })', 'box.inner.until'],
  ['const box = /draft/i', 'box.test(pr.gh.head)'],
  ['const box = (n: number) => { if (n > 0) return n; return 0 }', 'box(pr.gh.number)'],
])("rules allow immutable module values and branching helpers: %s", (setup, value) => {
  expect(lintStationRules(inputOf(`${setup}\nexport const r = rule("r", "held", (pr: PR) => Boolean(${value}))`, []))).toEqual([])
})

test.each([
  ['const draft = (x: { s: PR }) => x.s.gh.isDraft', 'draft({ s: pr })', 'gh.isDraft'],
  ['const draft = (x: PR) => x.gh.isDraft', 'draft({ ...pr })', 'gh.isDraft'],
  ['const draft = (x: PR["gh"]) => x.isDraft', 'draft({ ...pr.gh })', 'gh.isDraft'],
  ['const draft = (x: [PR]) => x[0].gh.isDraft', 'draft([pr])', 'gh.isDraft'],
  ['const draft = (x: PR[]) => x.some(p => p.gh.isDraft)', 'draft([pr])', 'gh.isDraft'],
  ['const draft = (x: { s: { gh: PR["gh"] } }) => x.s.gh.isDraft', 'draft({ s: { gh: pr.gh } })', 'gh.isDraft'],
])("helper literals preserve subject reads: %s", (setup, holds, read) => {
  const [rule] = analyzeClosureReads(inputOf(`${setup}\nexport const r = rule("r", "held", (pr: PR) => ${holds})`, []))
  expect(rule!.reads).toEqual([read])
  expect(rule!.problems).toEqual([])
})

test.each(['JSON.stringify(pr).length > 0', 'Object.values(pr).length > 0'])("whole uses retain the whole subject: %s", holds => {
  expect(analyzeClosureReads(inputOf(`export const r = rule("r", "held", (pr: PR) => ${holds})`, []))[0]!.reads).toEqual([""])
})

test("opaque helpers receiving wrapped subjects are refused", () => {
  const [rule] = analyzeClosureReads(inputOf(`declare const opaque: (x: { s: PR }) => boolean
export const r = rule("r", "held", (pr: PR) => opaque({ s: pr }))`, []))
  expect(rule!.problems).toEqual([`${entry}:4: cannot see what opaque reads`])
})

test("imported library rule definitions are linted and recorded for their station", () => {
  const shared = "examples/stations/brian/lib/lanes/extra.ts"
  const input = inputOf(`import { isLate } from "../../lib/lanes/extra"
export const lane = { rules: [isLate] }`, [{ path: shared, text: `import { rule } from "../rules-engine/rules"
export const isLate = rule("isLate", "late", (s: { at: number }) => Date.now() > s.at)` }])
  const rules = analyzeClosureReads(input)
  expect(rules.map(({ name, reads, via }) => ({ name, reads, via }))).toEqual([{ name: "isLate", reads: ["at"], via: `${entry}:3` }])
  expect(lintStationRules(input).map(({ finding }) => finding)).toEqual([`${shared}:2: rule isLate must not call Date.now`])
  expect(generateReadsFile(rules)).toContain('"isLate": ["at"]')
})

test.each(['Bun.env', 'globalThis.process.env', 'import.meta.env'])("rules refuse environment source %s", env => {
  expect(lintStationRules(inputOf(`export const r = rule("r", "held", (pr: PR) => ${env}.X === pr.gh.head)`, [])).map(({ finding }) => finding)).toEqual([`${entry}:3: rule r must not read ${env}`])
})

test("block body findings say the required fix as a refusal", () => {
  expect(lintStationRules(inputOf(`export const r = rule("r", "held", (pr: PR) => { return pr.gh.isDraft })`, [])).map(({ finding }) => finding)).toEqual([`${entry}:3: rule r must be one expression over its subject`])
})

test("a copied subject returned by a helper preserves downstream leaf reads", () => {
  const [rule] = analyzeClosureReads(inputOf(`const copy = (pr: PR) => ({ ...pr, memory: { ...pr.memory, owed: true } })
const draft = (x: PR) => x.gh.isDraft
export const r = rule("r", "held", (pr: PR) => draft(copy(pr)))`, []))
  expect(rule!.reads).toEqual(["gh.isDraft"])
})

test.each([
  ['const declared = (n: number) => n; const box = declared', 'box(pr.gh.number) > 0'],
  ['const box = Number', 'box(pr.gh.head) > 0'],
  ['const box = Object.keys', 'box(pr.memory).length > 0'],
])("function aliases retain their declared function identity: %s", (setup, holds) => {
  expect(lintStationRules(inputOf(`${setup}\nexport const r = rule("r", "held", (pr: PR) => ${holds})`, []))).toEqual([])
})

test.each([
  ['const box: Readonly<Map<number, boolean>> = new Map()', 'box.get(pr.gh.number) === true'],
  ['const box = Object.freeze({ inner: { until: 0 } })', 'box.inner.until <= pr.gh.number'],
  ['const box = new RegExp(/draft/g)', 'box.test(pr.gh.head)'],
])("shallow readonly values cannot conceal mutable state: %s", (setup, holds) => {
  expect(lintStationRules(inputOf(`${setup}\nexport const r = rule("r", "held", (pr: PR) => ${holds})`, [])).some(({ finding }) => finding.includes("must not read mutable module-level binding box"))).toBe(true)
})

test("a shared library rule is recorded once for each station that imports it", () => {
  const shared = "examples/stations/brian/lib/lanes/extra.ts"
  const other = "examples/stations/brian/stations/other/rules.ts"
  const input = inputOf(`import { ready } from "../../lib/lanes/extra"
export const lane = { rules: [ready] }`, [
    { path: shared, text: `import { rule } from "../rules-engine/rules"
export const ready = rule("ready", "held", (s: { at: number }) => s.at > 0)` },
    { path: other, text: `import { ready } from "../../lib/lanes/extra"
export const lane = { rules: [ready] }` },
  ])
  const rules = analyzeClosureReads({ ...input, entries: [entry, other] })
  expect(rules.map(({ name, reads, via }) => ({ name, reads, via }))).toEqual([
    { name: "ready", reads: ["at"], via: `${entry}:3` },
    { name: "ready", reads: ["at"], via: `${other}:1` },
  ])
})

test("an imported rule in another station entry is also recorded for its consuming station", () => {
  const other = "examples/stations/brian/stations/other/rules.ts"
  const input = inputOf(`export const ready = rule("ready", "held", (s: { at: number }) => s.at > 0)`, [
    { path: other, text: `import { ready } from "../fixture/rules"
export const lane = { rules: [ready] }` },
  ])
  const rules = analyzeClosureReads({ ...input, entries: [entry, other] })
  expect(rules.map(({ name, reads, via }) => ({ name, reads, via }))).toEqual([
    { name: "ready", reads: ["at"], via: `${entry}:3` },
    { name: "ready", reads: ["at"], via: `${other}:1` },
  ])
})

test("a helper's whole use of a wrapped subject retains the whole subject read", () => {
  const [rule] = analyzeClosureReads(inputOf(`const serialize = (x: { s: PR }) => JSON.stringify(x).length > 0
export const r = rule("r", "held", (pr: PR) => serialize({ s: pr }))`, []))
  expect(rule!.reads).toEqual([""])
})
