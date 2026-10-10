import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { factsOf, mergedFactsOf } from "../../examples/stations/brian/stations/prs/facts"
import { lanes, settle } from "../../examples/stations/brian/stations/prs/lanes"
import { asSeenBy } from "../../examples/stations/brian/lib/lanes/lane"
import { emptyMemory, presses, remember } from "../../examples/stations/brian/lib/lanes/memory"
import { sampleOf, type Model } from "../../examples/stations/brian/lib/rules-engine/check"
import type { Rule } from "../../examples/stations/brian/lib/rules-engine/rules"
import { ME, mineModel, theirsModel, type Code, type Seen } from "../../examples/stations/brian/stations/prs/testing/model"
import { laneNamed } from "../../examples/stations/brian/stations/prs/testing/properties"
import { READS } from "../../examples/stations/brian/stations/prs/rules.reads"
import { loadStationSources } from "./load"
import { analyzeReads, type RuleReads } from "./reads"

const code: Code = { factsOf, mergedFactsOf, lanes, settle, asSeenBy, emptyMemory, presses, remember }
const view = "examples/stations/brian/stations/prs/view.ts"
const expectedProblems: string[] = []
const identity = ({ name, at, via }: RuleReads) => `${name} at ${at} via ${via}`
const committed: ReadonlyMap<string, readonly string[]> = new Map(Object.entries(READS))

const isTraceable = (value: unknown): value is object => typeof value === "object" && value !== null

const traced = <S>(subject: S, reads: Set<string>, path: string): S => {
  if (!isTraceable(subject)) return subject
  if (Array.isArray(subject)) {
    reads.add(path)
    return subject
  }
  return new Proxy(subject, {
    get: (target, key) => {
      const value = Reflect.get(target, key)
      if (typeof key === "symbol") return value
      const at = path === "" ? key : `${path}.${key}`
      if (!isTraceable(value) || Array.isArray(value)) reads.add(at)
      return traced(value, reads, at)
    },
    ownKeys: (target) => { reads.add(path); return Reflect.ownKeys(target) },
    has: (target, key) => { if (typeof key === "string") reads.add(path === "" ? key : `${path}.${key}`); return Reflect.has(target, key) },
  })
}

const readsOf = <S, I>(rules: readonly Rule<S, I>[], subjects: Iterable<S>, input: NoInfer<I>): Map<string, Set<string>> => {
  const reads = new Map(rules.map((rule) => [rule.name, new Set<string>()]))
  for (const subject of subjects) for (const rule of rules) rule.holds(traced(subject, reads.get(rule.name)!, ""), input)
  return reads
}

test("analyzed and committed reads cover Proxy reads for every PR lane on the fidelity model samples", async () => {
  const analyzed = analyzeReads(await loadStationSources(resolve(import.meta.dir, "../.."), "examples/stations/brian/stations/prs"))
  expect(analyzed.filter(({ problems }) => problems.length > 0).map(identity).sort()).toEqual(expectedProblems)
  expect(analyzed.flatMap(({ mutable }) => mutable)).toEqual([])
  const mine = await mineModel(code)
  const theirs = await theirsModel(code)
  const verify = <A>(model: Model<A, Seen>, name: Code["lanes"][number]["name"], stride: number) => {
    const lane = laneNamed(code, name)
    const subjects = [...sampleOf(model, stride)].map((state) => model.concrete(state).forLane(lane))
    expect(subjects.length, `${name}: no samples`).toBeGreaterThan(0)
    const traced = readsOf(lane.rules, subjects, ME)
    for (const rule of lane.rules) {
      const candidates = analyzed.filter(({ name, at }) => name === rule.name && !at.startsWith(`${view}:`))
      expect(candidates.length, `${name}/${rule.name}: missing or repeated static rule`).toBe(1)
      const staticRule = candidates[0]!
      expect(staticRule.problems, `${name}/${rule.name}`).toEqual([])
      const uncovered = [...traced.get(rule.name)!].filter((path) => !staticRule.reads.some((read) => read === "" || path === read || path.startsWith(`${read}.`)))
      expect(uncovered, `${name}/${rule.name}: static ${staticRule.reads.join(", ")}`).toEqual([])
      const paths = committed.get(rule.name)
      if (paths === undefined) throw new Error(`${name}/${rule.name}: missing committed reads`)
      const uncommitted = [...traced.get(rule.name)!].filter((path) => !paths.some((read) => read === "" || path === read || path.startsWith(`${read}.`)))
      expect(uncommitted, `${name}/${rule.name}: committed ${paths.join(", ")}`).toEqual([])
    }
  }
  for (const lane of lanes) {
    if (lane.name === "review") verify(theirs, lane.name, 7)
    else {
      verify(mine, lane.name, 37)
      if (lane.name !== "fix" && lane.name !== "self-review") verify(theirs, lane.name, 7)
    }
  }
}, 30_000)
