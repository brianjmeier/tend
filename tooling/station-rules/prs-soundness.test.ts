import { expect, test } from "bun:test"
import { factsOf, mergedFactsOf } from "../../examples/stations/brian/lib/pr-station/facts"
import { settle, type Lane } from "../../examples/stations/brian/lib/pr-station/lanes"
import { ALL_LANES as lanes } from "../../examples/stations/brian/lib/pr-station/second-pass"
import type { PullRequest } from "../../examples/stations/brian/lib/pr-station/memory"
import { asSeenBy } from "../../examples/stations/brian/lib/lanes/lane"
import { emptyMemory, presses, remember } from "../../examples/stations/brian/lib/lanes/memory"
import { pathsIntersect, sampleOf, type Model } from "../../examples/stations/brian/lib/rules-engine/check"
import { traceRule } from "../../examples/stations/brian/lib/rules-engine/trace"
import { doesPass } from "../../examples/stations/brian/lib/rules-engine/rules"
import { ME, mineModel, theirsModel, type Code, type Seen } from "../../examples/stations/brian/lib/pr-station/testing/model"
import { laneNamed } from "../../examples/stations/brian/lib/pr-station/testing/properties"

const code: Code = { factsOf, mergedFactsOf, lanes, settle, asSeenBy, emptyMemory, presses, remember }
const long = process.env.TEND_LONG_PROPERTIES === "1"
const strides = long ? { mine: 53, theirs: 7, budgetMs: 600_000 } : { mine: 4001, theirs: 509, budgetMs: 60_000 }

type Changed = { value: unknown; leaves: number }

const changedWhole = new WeakMap<object, Changed>()

const changeAll = (value: unknown): Changed => {
  if (typeof value === "boolean") return { value: !value, leaves: 1 }
  if (typeof value === "number") return { value: value + 1, leaves: 1 }
  if (typeof value === "string") return { value: `${value}:changed`, leaves: 1 }
  if (value === null || value === undefined) return { value: { changed: true }, leaves: 1 }
  if (typeof value !== "object") return { value, leaves: 0 }
  const standing = changedWhole.get(value)
  if (standing !== undefined) return standing
  const made = changeEach(value, entry => changeAll(entry))
  changedWhole.set(value, made)
  return made
}

const changeEach = (value: object, change: (entry: unknown, key: string) => Changed): Changed => {
  if (Array.isArray(value)) {
    const entries = value.map((entry, index) => change(entry, String(index)))
    return { value: [...entries.map(entry => entry.value), "changed"], leaves: 1 + entries.reduce((sum, entry) => sum + entry.leaves, 0) }
  }
  const entries = Object.entries(value)
  if (entries.length === 0) return { value: { changed: true }, leaves: 1 }
  const changed = entries.map(([key, entry]) => [key, change(entry, key)] as const)
  return { value: Object.fromEntries(changed.map(([key, entry]) => [key, entry.value])), leaves: changed.reduce((sum, [, entry]) => sum + entry.leaves, 0) }
}

const changeUnread = (value: unknown, path: string, reads: readonly string[]): Changed => {
  if (reads.some(read => read === "" || read === path || path.startsWith(`${read}.`))) return { value, leaves: 0 }
  const isLeaf = typeof value === "boolean" || typeof value === "number" || typeof value === "string"
  if (isLeaf || !reads.some(read => pathsIntersect(read, path))) return changeAll(value)
  if (value === null || value === undefined || typeof value !== "object") return { value, leaves: 0 }
  if (!Array.isArray(value) && Object.keys(value).length === 0) return { value, leaves: 0 }
  return changeEach(value, (entry, key) => changeUnread(entry, path === "" ? key : `${path}.${key}`, reads))
}

test("changing every unrecorded PR fact leaves each sampled rule result unchanged", async () => {
  let checked = 0
  const changed = { leaves: 0 }
  const verified = new Map<PullRequest, Set<Lane["rules"][number]>>()
  const verify = <A>(model: Model<A, Seen>, sample: readonly A[], name: Code["lanes"][number]["name"]) => {
    const lane = laneNamed(code, name)
    for (const state of sample) {
      const subject = model.concrete(state).forLane(lane)
      const done = verified.get(subject) ?? new Set()
      verified.set(subject, done)
      for (const rule of lane.rules.filter(rule => !done.has(rule))) {
        done.add(rule)
        const recorded = traceRule(rule, subject, ME)
        const reads = recorded.reads.map(read => read.path)
        const unread = changeUnread(subject, "", reads)
        const altered = unread.value as typeof subject
        changed.leaves += unread.leaves
        const input = reads.includes("input") ? ME : `${ME}:changed`
        if (doesPass([rule], altered, input) !== recorded.result) throw new Error(`${lane.name}/${rule.name}: ${JSON.stringify(state)}`)
        checked += 1
      }
    }
  }
  const mine = await mineModel(code)
  const theirs = await theirsModel(code)
  const mineSample = [...sampleOf(mine, strides.mine)]
  const theirsSample = [...sampleOf(theirs, strides.theirs)]
  for (const lane of lanes) {
    if (lane.name === "review") verify(theirs, theirsSample, lane.name)
    else {
      verify(mine, mineSample, lane.name)
      if (lane.name !== "fix" && lane.name !== "self-review") verify(theirs, theirsSample, lane.name)
    }
  }
  expect(checked).toBeGreaterThan(1000)
  expect(changed.leaves).toBeGreaterThan(1000)
}, strides.budgetMs)
