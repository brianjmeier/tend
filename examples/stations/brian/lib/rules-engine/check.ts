
import type { Rule } from "./rules"

export type Space<A> = { readonly [K in keyof A]: readonly A[K][] }

export type Model<A, S> = { space: Space<A>; isPossible: (state: A) => boolean; concrete: (state: A) => S }

export type Violation<A> = { state: A; why: string }
export type Property<A, S> = { name: string; violation: (state: A, subject: S) => string | null }
export type Verdict<A> = { property: string; checked: number; violations: Violation<A>[] }

export function* statesOf<A>(space: Space<A>): Generator<A> {
  const keys = Object.keys(space) as (keyof A)[]
  const at = keys.map(() => 0)
  const sizes = keys.map((key) => space[key].length)
  if (sizes.some((size) => size === 0)) return
  while (true) {
    yield Object.fromEntries(keys.map((key, index) => [key, space[key][at[index]!]])) as A
    let digit = keys.length - 1
    while (digit >= 0 && at[digit] === sizes[digit]! - 1) { at[digit] = 0; digit -= 1 }
    if (digit < 0) return
    at[digit] = at[digit]! + 1
  }
}

export function* possibleStatesOf<A, S>(model: Model<A, S>): Generator<A> {
  for (const state of statesOf(model.space)) if (model.isPossible(state)) yield state
}

export const check = <A, S>(model: Model<A, S>, properties: readonly Property<A, S>[]): Verdict<A>[] => {
  const verdicts = properties.map((property) => ({ property: property.name, checked: 0, violations: [] as Violation<A>[] }))
  for (const state of possibleStatesOf(model)) {
    const subject = model.concrete(state)
    properties.forEach((property, index) => {
      const verdict = verdicts[index]!
      verdict.checked += 1
      const why = property.violation(state, subject)
      if (why !== null) verdict.violations.push({ state, why })
    })
  }
  return verdicts
}

export type Requirement = "start" | "hold" | "either"
export type Blind<A> = { starts: A; holds: A }

export const blindSpotsOf = <A, S>(model: Model<A, S>, require: (state: A) => Requirement, fingerprintOf: (subject: S) => string): Blind<A>[] => {
  const seen = new Map<string, { starts: A | null; holds: A | null }>()
  for (const state of possibleStatesOf(model)) {
    const need = require(state)
    if (need === "either") continue
    const key = fingerprintOf(model.concrete(state))
    const standing = seen.get(key) ?? { starts: null, holds: null }
    seen.set(key, need === "start" ? { ...standing, starts: standing.starts ?? state } : { ...standing, holds: standing.holds ?? state })
  }
  return [...seen.values()].flatMap(({ starts, holds }) => (starts === null || holds === null ? [] : [{ starts, holds }]))
}



const isTraceable = (value: unknown): value is object => typeof value === "object" && value !== null

const traced = <S>(subject: S, reads: Set<string>, path = ""): S => {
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

export const readsOf = <S, I>(rules: readonly Rule<S, I>[], subjects: Iterable<S>, input: NoInfer<I>): Map<string, Set<string>> => {
  const reads = new Map(rules.map((rule) => [rule.name, new Set<string>()]))
  for (const subject of subjects) for (const rule of rules) rule.holds(traced(subject, reads.get(rule.name)!), input)
  return reads
}

const leavesOf = (value: unknown, path: string, into: Map<string, unknown>) => {
  if (!isTraceable(value) || Array.isArray(value)) { into.set(path, Array.isArray(value) ? JSON.stringify(value) : value); return into }
  for (const [key, inner] of Object.entries(value)) leavesOf(inner, path === "" ? key : `${path}.${key}`, into)
  if (Object.keys(value).length === 0) into.set(path, "{}")
  return into
}

const differingLeaves = (a: unknown, b: unknown): string[] => {
  const left = leavesOf(a, "", new Map())
  const right = leavesOf(b, "", new Map())
  return [...new Set([...left.keys(), ...right.keys()])].filter((path) => left.get(path) !== right.get(path))
}

export const movedPathsOf = <A, S, V>(model: Model<A, S>, states: Iterable<A>, view: (subject: S) => V): Set<string> => {
  const moved = new Set<string>()
  for (const state of states) {
    const here = view(model.concrete(state))
    for (const key of Object.keys(model.space) as (keyof A)[]) {
      for (const value of model.space[key]) {
        const neighbour = { ...state, [key]: value }
        if (value === state[key] || !model.isPossible(neighbour)) continue
        for (const path of differingLeaves(here, view(model.concrete(neighbour)))) moved.add(path)
      }
    }
  }
  return moved
}

const isUnder = (read: string, moved: string) => read === moved || moved.startsWith(`${read}.`) || read.startsWith(`${moved}.`)
export const pinnedReadsOf = (reads: Map<string, Set<string>>, moved: Set<string>): Map<string, string[]> =>
  new Map([...reads].map(([rule, paths]) => [rule, [...paths].filter((read) => ![...moved].some((path) => isUnder(read, path))).sort()] as const).filter(([, paths]) => paths.length > 0))

export function* sampleOf<A, S>(model: Model<A, S>, stride: number): Generator<A> {
  let index = 0
  for (const state of possibleStatesOf(model)) {
    if (index % stride === 0) yield state
    index += 1
  }
}
