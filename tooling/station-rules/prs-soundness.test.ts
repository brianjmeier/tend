import { expect, test } from "bun:test"
import { factsOf, mergedFactsOf } from "../../examples/stations/brian/stations/prs/facts"
import { lanes, settle } from "../../examples/stations/brian/stations/prs/lanes"
import { asSeenBy } from "../../examples/stations/brian/lib/lanes/lane"
import { emptyMemory, presses, remember } from "../../examples/stations/brian/lib/lanes/memory"
import { pathsIntersect, sampleOf, type Model } from "../../examples/stations/brian/lib/rules-engine/check"
import { traceRule } from "../../examples/stations/brian/lib/rules-engine/trace"
import { doesPass } from "../../examples/stations/brian/lib/rules-engine/rules"
import { ME, mineModel, theirsModel, type Code, type Seen } from "../../examples/stations/brian/stations/prs/testing/model"
import { laneNamed } from "../../examples/stations/brian/stations/prs/testing/properties"

const code: Code = { factsOf, mergedFactsOf, lanes, settle, asSeenBy, emptyMemory, presses, remember }

const changeUnread = (value: unknown, path: string, reads: readonly string[], changed: { leaves: number }): unknown => {
  if (reads.some(read => read === "" || read === path || path.startsWith(`${read}.`))) return value
  if (typeof value === "boolean") { changed.leaves += 1; return !value }
  if (typeof value === "number") { changed.leaves += 1; return value + 1 }
  if (typeof value === "string") { changed.leaves += 1; return `${value}:changed` }
  if (value === null || value === undefined) {
    if (reads.some(read => pathsIntersect(read, path))) return value
    changed.leaves += 1
    return { changed: true }
  }
  if (Array.isArray(value)) {
    changed.leaves += 1
    return [...value.map((entry, index) => changeUnread(entry, `${path}.${index}`, reads, changed)), "changed"]
  }
  if (typeof value === "object") {
    const entries = Object.entries(value)
    if (entries.length === 0 && !reads.some(read => pathsIntersect(read, path))) { changed.leaves += 1; return { changed: true } }
    return Object.fromEntries(entries.map(([key, entry]) => [key, changeUnread(entry, path === "" ? key : `${path}.${key}`, reads, changed)]))
  }
  return value
}

test("changing every unrecorded PR fact leaves each sampled rule result unchanged", async () => {
  let checked = 0
  const changed = { leaves: 0 }
  const verify = <A>(model: Model<A, Seen>, name: Code["lanes"][number]["name"], stride: number) => {
    const lane = laneNamed(code, name)
    for (const state of sampleOf(model, stride)) {
      const subject = model.concrete(state).forLane(lane)
      for (const rule of lane.rules) {
        const recorded = traceRule(rule, subject, ME)
        const reads = recorded.reads.map(read => read.path)
        const altered = changeUnread(subject, "", reads, changed) as typeof subject
        const input = reads.includes("input") ? ME : `${ME}:changed`
        if (doesPass([rule], altered, input) !== recorded.result) throw new Error(`${lane.name}/${rule.name}: ${JSON.stringify(state)}`)
        checked += 1
      }
    }
  }
  const mine = await mineModel(code)
  const theirs = await theirsModel(code)
  for (const lane of lanes) {
    if (lane.name === "review") verify(theirs, lane.name, 7)
    else {
      verify(mine, lane.name, 53)
      if (lane.name !== "fix" && lane.name !== "self-review") verify(theirs, lane.name, 7)
    }
  }
  expect(checked).toBeGreaterThan(1000)
  expect(changed.leaves).toBeGreaterThan(1000)
}, 120_000)
