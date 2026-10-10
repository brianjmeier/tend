import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { factsOf, mergedFactsOf } from "../../examples/stations/brian/stations/prs/facts"
import { lanes, settle } from "../../examples/stations/brian/stations/prs/lanes"
import { asSeenBy } from "../../examples/stations/brian/lib/lanes/lane"
import { emptyMemory, presses, remember } from "../../examples/stations/brian/lib/lanes/memory"
import { readsOf, sampleOf, type Model } from "../../examples/stations/brian/lib/rules-engine/check"
import { ME, mineModel, theirsModel, type Code, type Seen } from "../../examples/stations/brian/stations/prs/testing/model"
import { laneNamed } from "../../examples/stations/brian/stations/prs/testing/properties"
import { resetProviderWall } from "../../examples/stations/brian/stations/prs/rules"
import { loadStationSources } from "./load"
import { analyzeReads, type RuleReads } from "./reads"

const code: Code = { factsOf, mergedFactsOf, lanes, settle, asSeenBy, emptyMemory, presses, remember }
const view = "examples/stations/brian/stations/prs/view.ts"
const expectedProblems = [
  `gaveUpOnMineRefused at ${view}:245 via ${view}:273`,
  `gaveUpOnTheirsRefused at ${view}:245 via ${view}:275`,
  `rule.name at ${view}:245 via ${view}:249`,
  `rule.name at ${view}:245 via ${view}:283`,
  `rule.name at ${view}:245 via ${view}:284`,
]
const identity = ({ name, at, via }: RuleReads) => `${name} at ${at} via ${via}`

test("static reads cover Proxy reads for every PR lane on the fidelity model samples", async () => {
  resetProviderWall()
  const analyzed = analyzeReads(await loadStationSources(resolve(import.meta.dir, "../.."), "examples/stations/brian/stations/prs"))
  expect(analyzed.filter(({ problems }) => problems.length > 0).map(identity).sort()).toEqual(expectedProblems)
  const mine = await mineModel(code)
  const theirs = await theirsModel(code)
  const verify = <A>(model: Model<A, Seen>, name: Code["lanes"][number]["name"], stride: number) => {
    const lane = laneNamed(code, name)
    const subjects = [...sampleOf(model, stride)].map((state) => model.concrete(state).forLane(lane))
    expect(subjects.length, `${name}: no samples`).toBeGreaterThan(0)
    const traced = readsOf(lane.rules, subjects, ME)
    for (const rule of lane.rules) {
      const candidates = analyzed.filter(({ name }) => name === rule.name)
      expect(candidates.length, `${name}/${rule.name}: missing or repeated static rule`).toBe(1)
      const staticRule = candidates[0]!
      if (!expectedProblems.includes(identity(staticRule))) expect(staticRule.problems, `${name}/${rule.name}`).toEqual([])
      const uncovered = [...traced.get(rule.name)!].filter((path) => !staticRule.reads.some((read) => path === read || path.startsWith(`${read}.`)))
      expect(uncovered, `${name}/${rule.name}: static ${staticRule.reads.join(", ")}`).toEqual([])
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
