import { expect, test } from "bun:test"
import { factsOf, mergedFactsOf } from "../../examples/stations/brian/lib/pr-station/facts"
import { settle, type Lane } from "../../examples/stations/brian/lib/pr-station/lanes"
import { ALL_LANES as lanes } from "../../examples/stations/brian/lib/pr-station/second-pass"
import { asSeenBy } from "../../examples/stations/brian/lib/lanes/lane"
import { emptyMemory, presses, remember } from "../../examples/stations/brian/lib/lanes/memory"
import { possibleStatesOf, type Model } from "../../examples/stations/brian/lib/rules-engine/check"
import { traceRule } from "../../examples/stations/brian/lib/rules-engine/trace"
import { doesPass } from "../../examples/stations/brian/lib/rules-engine/rules"
import type { PullRequest } from "../../examples/stations/brian/lib/pr-station/memory"
import { ME, mineModel, theirsModel, type Code, type Seen } from "../../examples/stations/brian/lib/pr-station/testing/model"

const code: Code = { factsOf, mergedFactsOf, lanes, settle, asSeenBy, emptyMemory, presses, remember }

const RULE_CHECKS_PER_MODEL = 500_000

test("every PR rule returns its native result at states spread evenly across each model, within a fixed number of rule checks", async () => {
  const rulesPerState = lanes.reduce((sum, lane) => sum + lane.rules.length, 0)
  const verify = <A>(model: Model<A, Seen>) => {
    let possible = 0
    for (const _ of possibleStatesOf(model)) possible += 1
    const stride = Math.max(1, Math.ceil(possible * rulesPerState / RULE_CHECKS_PER_MODEL))
    let checked = 0
    let index = 0
    const traced = new Map<PullRequest, Set<Lane["rules"][number]>>()
    for (const state of possibleStatesOf(model)) {
      index += 1
      if ((index - 1) % stride !== 0) continue
      const seen = model.concrete(state)
      for (const lane of lanes) {
        const subject = seen.forLane(lane)
        const done = traced.get(subject) ?? new Set()
        traced.set(subject, done)
        for (const rule of lane.rules.filter(rule => !done.has(rule))) {
          done.add(rule)
          const native = doesPass([rule], subject, ME)
          const recorded = traceRule(rule, subject, ME).result
          if (recorded !== native) throw new Error(`${lane.name}/${rule.name}: ${JSON.stringify(state)}`)
          checked += 1
        }
      }
    }
    return checked
  }
  for (const checked of [verify(await mineModel(code)), verify(await theirsModel(code))]) {
    expect(checked).toBeGreaterThan(1000)
    expect(checked).toBeLessThanOrEqual(RULE_CHECKS_PER_MODEL)
  }
}, 120_000)
