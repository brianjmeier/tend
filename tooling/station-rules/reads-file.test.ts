import { expect, test } from "bun:test"
import { checkStationRules } from "../check-station-rules"
import { generateReadsFile } from "./reads-file"
import { analyzeClosureReads, type AnalysisInput, type Source } from "./reads"
import { readTypeScriptLibs } from "./typescript-lib"

const libs = await readTypeScriptLibs()
const station = "examples/stations/brian/stations/fixture"
const entry = `${station}/rules.ts`
const readsFile = `${station}/rules.reads.ts`
const api = { path: "examples/stations/brian/lib/rules-engine/rules.ts", text: `export const rule = <F, I>(name: string, reason: string, holds: (subject: F, input: I) => boolean) => ({ name, reason, holds })` }
const input = (text: string, files: readonly Source[]): AnalysisInput => ({
  sources: [api, { path: entry, text: `import { rule } from "../../lib/rules-engine/rules"\n${text}` }, ...files],
  libs,
  links: [],
  entries: [entry],
})
const ready = `export const ready = rule("ready", "held", (subject: { ready: boolean }) => subject.ready)`
const fresh = `export const READS = {\n  "ready": ["ready"],\n} as const\n`

test("generation sorts names and unique paths and is deterministic across analyzer order", () => {
  const rules = analyzeClosureReads(input(`export const zebra = rule("zebra", "held", (s: { z: boolean; a: boolean }) => s.z && s.a && s.z)
export const alpha = rule("alpha", "held", (s: { b: boolean }) => s.b)
export const empty = rule("empty", "held", (s: boolean) => true)`, []))
  const expected = `export const READS = {\n  "alpha": ["b"],\n  "empty": [],\n  "zebra": ["a", "z"],\n} as const\n`
  expect(generateReadsFile(rules)).toBe(expected)
  expect(generateReadsFile(rules)).toBe(expected)
  expect(generateReadsFile([...rules].reverse())).toBe(expected)
})

test("a missing reads file fails for a station with rules and identifies the write command", async () => {
  expect(await checkStationRules(async () => input(ready, []))).toEqual([
    `${station}: missing rules.reads.ts; run bun run station-rules write ${station}`,
  ])
})

test("a stale reads file fails with the station and write command", async () => {
  expect(await checkStationRules(async () => input(ready, [{ path: readsFile, text: fresh.replace('["ready"]', '["old"]') }]))).toEqual([
    `${station}: stale rules.reads.ts; run bun run station-rules write ${station}`,
  ])
})

test("changing a rule read in an in-memory scratch copy fails freshness", async () => {
  const before = input(ready, [{ path: readsFile, text: fresh }])
  expect(await checkStationRules(async () => before)).toEqual([])
  const after = { ...before, sources: before.sources.map(source => source.path === entry ? { ...source, text: source.text.replaceAll("subject.ready", "subject.changed").replace("ready: boolean", "changed: boolean") } : source) }
  expect(await checkStationRules(async () => after)).toEqual([
    `${station}: stale rules.reads.ts; run bun run station-rules write ${station}`,
  ])
})

test("the same name with different closure reads fails with both definition positions", async () => {
  const tree = input(`${ready}
export const other = rule("ready", "held", (subject: { other: boolean }) => subject.other)`, [{ path: readsFile, text: fresh }])
  const message = `${station}: rule ready has different closure-root reads at ${entry}:2 and ${entry}:3`
  expect(await checkStationRules(async () => tree)).toEqual([message])
  expect(() => generateReadsFile(analyzeClosureReads(tree))).toThrow(`${entry}:2 and ${entry}:3`)
})

test("the same name with identical closure reads passes and generates one entry", async () => {
  const tree = input(`${ready}
export const other = rule("ready", "held", (subject: { ready: boolean }) => subject.ready && subject.ready)`, [{ path: readsFile, text: fresh }])
  expect(generateReadsFile(analyzeClosureReads(tree))).toBe(fresh)
  expect(await checkStationRules(async () => tree)).toEqual([])
})

test("a rule reached through a view adapter shares its closure-root reads entry", async () => {
  const tree = input(`import { engineFor } from "../../lib/rules-engine/table"
type PullRequest = { gh: { author: string } }
const isMine = rule("isMine", "theirs", (pr: PullRequest, me: string) => pr.gh.author === me)
const engine = engineFor<{ pr: PullRequest; me: string }>()
const on = (name: string, reason: string, holds: typeof isMine.holds) => engine.check(name, reason, f => holds(f.pr, f.me))
const ruled = (source: typeof isMine) => on(source.name, source.reason, source.holds)
export const checked = ruled(isMine)`, [
    { path: "examples/stations/brian/lib/rules-engine/table.ts", text: `export const engineFor = <F>() => {
  const check = (name: string, reason: string, holds: (facts: F) => boolean) => ({ name, reason, holds })
  return { check }
}` },
    { path: readsFile, text: `export const READS = {\n  "isMine": ["gh.author", "input"],\n} as const\n` },
  ])
  expect(generateReadsFile(analyzeClosureReads(tree))).toBe(tree.sources.find(({ path }) => path === readsFile)!.text)
  expect(await checkStationRules(async () => tree)).toEqual([])
})

test("conflicting factory instances report their distinct call positions", async () => {
  const tree = input(`const make = (read: (s: { a: boolean; b: boolean }) => boolean) => rule("ready", "held", (s: { a: boolean; b: boolean }) => read(s))
export const a = make(s => s.a)
export const b = make(s => s.b)`, [{ path: readsFile, text: fresh }])
  expect(await checkStationRules(async () => tree)).toEqual([
    `${station}: rule ready has different closure-root reads at ${entry}:2 (via ${entry}:3) and ${entry}:2 (via ${entry}:4)`,
  ])
})

test("names are scoped to each station", async () => {
  const other = "examples/stations/brian/stations/another"
  const tree = input(ready, [
    { path: readsFile, text: fresh },
    { path: `${other}/rules.ts`, text: `import { rule } from "../../lib/rules-engine/rules"\nexport const ready = rule("ready", "held", (subject: { other: boolean }) => subject.other)` },
    { path: `${other}/rules.reads.ts`, text: fresh.replace('["ready"]', '["other"]') },
  ])
  expect(await checkStationRules(async () => ({ ...tree, entries: [entry, `${other}/rules.ts`] }))).toEqual([])
})

test("a station without rules needs no reads file and reads data is not analyzed as logic", async () => {
  expect(await checkStationRules(async () => input("export const ready = true", []))).toEqual([])
  const tree = input(ready, [{ path: readsFile, text: fresh }])
  expect(analyzeClosureReads({ ...tree, entries: [...tree.entries, readsFile] }).map(({ name }) => name)).toEqual(["ready"])
})
