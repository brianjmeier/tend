import { afterEach, describe, expect, spyOn, test } from "bun:test"

import { isRecord } from "./wire-vocabulary"
import { sameJson, sameVisibleStation, type WireStation } from "./board-snapshot"

const canonicalJsonValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalJsonValue)
  if (!isRecord(value)) return value
  const sorted: Record<string, unknown> = Object.create(null)
  for (const key of Object.keys(value).sort()) sorted[key] = canonicalJsonValue(value[key])
  return sorted
}

const roundTripOracle = (left: WireStation, right: WireStation): boolean => {
  const serialize = (station: WireStation): string => {
    const { updatedRevision: _, ...visible } = station
    return JSON.stringify(canonicalJsonValue(JSON.parse(JSON.stringify(visible))))
  }
  return serialize(left) === serialize(right)
}

const seededRandom = (seed: number): (() => number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const leafChoices: readonly (() => unknown)[] = [
  () => null,
  () => undefined,
  () => NaN,
  () => Infinity,
  () => -0,
  () => 0,
  () => 1.5,
  () => "row",
  () => "",
  () => true,
  () => false,
  () => new Date(Date.UTC(2026, 9, 29)),
  () => "2026-10-29T00:00:00.000Z",
  () => () => "function",
]

const generate = (random: () => number, depth: number): unknown => {
  const pick = random()
  if (depth <= 0 || pick < 0.45) return leafChoices[Math.floor(random() * leafChoices.length)]!()
  if (pick < 0.7) {
    return Array.from({ length: Math.floor(random() * 4) }, () => generate(random, depth - 1))
  }
  const record: Record<string, unknown> = {}
  const keys = Math.floor(random() * 5)
  for (let index = 0; index < keys; index += 1) {
    record[`k${Math.floor(random() * 6)}`] = generate(random, depth - 1)
  }
  return record
}

const reordered = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(reordered)
  if (!isRecord(value) || value instanceof Date) return value
  const copy: Record<string, unknown> = {}
  for (const key of Object.keys(value).reverse()) copy[key] = reordered(value[key])
  return copy
}

const withOneLeafChanged = (value: unknown, random: () => number): unknown => {
  if (Array.isArray(value) && value.length > 0) {
    const index = Math.floor(random() * value.length)
    return value.map((entry, at) => (at === index ? withOneLeafChanged(entry, random) : entry))
  }
  if (isRecord(value) && !(value instanceof Date) && Object.keys(value).length > 0) {
    const keys = Object.keys(value)
    const target = keys[Math.floor(random() * keys.length)]!
    return { ...value, [target]: withOneLeafChanged(value[target], random) }
  }
  return leafChoices[Math.floor(random() * leafChoices.length)]!()
}

const stationWith = (draw: unknown, updatedRevision: number, extra: Record<string, unknown> = {}): WireStation => ({
  id: "prs",
  title: "PRs",
  updatedRevision,
  draw,
  childRoles: [],
  view: null,
  sessions: [],
  frame: null,
  ...extra,
})

describe("sameVisibleStation", () => {
  test("agrees with the JSON round-trip on generated equal, reordered and one-leaf-changed pairs", () => {
    const random = seededRandom(374)
    let equalPairs = 0
    let differentPairs = 0
    for (let round = 0; round < 3000; round += 1) {
      const draw = generate(random, 5)
      const extra = random() < 0.3 ? { agent: random() < 0.5 ? undefined : "claude" } : {}
      const left = stationWith(draw, round, extra)
      const variants = [
        stationWith(reordered(draw), round + 1, reordered(extra) as Record<string, unknown>),
        stationWith(withOneLeafChanged(draw, random), round, extra),
        stationWith(draw, round, { ...extra, agent: "codex" }),
      ]
      for (const right of variants) {
        const expected = roundTripOracle(left, right)
        expect({ round, same: sameVisibleStation(left, right) }).toEqual({ round, same: expected })
        expect(sameVisibleStation(right, left)).toBe(expected)
        if (expected) equalPairs += 1
        else differentPairs += 1
      }
    }
    expect(equalPairs).toBeGreaterThan(3000)
    expect(differentPairs).toBeGreaterThan(1000)
  })

  test("treats the JSON edge cases the way the round-trip does", () => {
    const pairs: readonly [unknown, unknown][] = [
      [{ a: 1, b: undefined }, { a: 1 }],
      [{ a: 1, f: () => 1 }, { a: 1 }],
      [[undefined, () => 1, Symbol("s")], [null, null, null]],
      [[NaN, Infinity, -Infinity], [null, null, null]],
      [{ at: new Date(Date.UTC(2026, 0, 1)) }, { at: "2026-01-01T00:00:00.000Z" }],
      [{ n: -0 }, { n: 0 }],
      [{ x: { toJSON: () => ({ b: 2, a: 1 }) } }, { x: { a: 1, b: 2 } }],
      [{ s: new String("s"), n: new Number(2), t: new Boolean(true) }, { s: "s", n: 2, t: true }],
      [new Map([["a", 1]]), {}],
      [Object.create({ inherited: 1 }), {}],
      [{ a: [1, 2] }, { a: [2, 1] }],
      [{ a: [] }, { a: {} }],
      [{ a: null }, {}],
      [{ a: "1" }, { a: 1 }],
    ]
    for (const [leftDraw, rightDraw] of pairs) {
      const left = stationWith(leftDraw, 1)
      const right = stationWith(rightDraw, 2)
      expect(sameVisibleStation(left, right)).toBe(roundTripOracle(left, right))
      expect(sameVisibleStation(right, left)).toBe(roundTripOracle(right, left))
    }
  })

  describe("on a large draw", () => {
    const rows = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        id: `row-${index}`,
        title: `Pull request ${index}`,
        state: index % 3 === 0 ? "open" : "merged",
        checks: { passed: index, failed: 0, pending: null },
        labels: ["tend", `lane-${index % 7}`],
      }))
    const left = stationWith({ regions: [{ rows: rows(5000) }] }, 1)
    const right = stationWith(reordered({ regions: [{ rows: rows(5000) }] }), 2)

    const spies: { mockRestore: () => void }[] = []
    afterEach(() => {
      for (const spy of spies.splice(0)) spy.mockRestore()
    })

    test("never serializes or parses JSON", () => {
      const stringify = spyOn(JSON, "stringify")
      const parse = spyOn(JSON, "parse")
      spies.push(stringify, parse)
      expect(sameVisibleStation(left, right)).toBe(true)
      expect(stringify).not.toHaveBeenCalled()
      expect(parse).not.toHaveBeenCalled()
    })
  })
})

describe("sameJson", () => {
  test("compares by JSON meaning and never walks a subtree both sides share", () => {
    let reads = 0
    const draw = { get rows() { reads += 1; return [1, 2, 3] } }
    expect(sameJson([{ id: "pr-station", draw }], [{ id: "pr-station", draw }])).toBe(true)
    expect(reads).toBe(0)
    expect(sameJson({ id: "a", skipped: undefined, at: 1 }, { at: 1, id: "a" })).toBe(true)
    expect(sameJson([{ id: "a", draw: { rows: [1] } }], [{ id: "a", draw: { rows: [2] } }])).toBe(false)
  })
})
