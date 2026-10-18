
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
  let state = Object.fromEntries(keys.map((key) => [key, space[key][0]])) as A
  while (true) {
    yield state
    let digit = keys.length - 1
    while (digit >= 0 && at[digit] === sizes[digit]! - 1) { at[digit] = 0; digit -= 1 }
    if (digit < 0) return
    at[digit] = at[digit]! + 1
    state = { ...state }
    for (let index = digit; index < keys.length; index += 1) state[keys[index]!] = space[keys[index]!][at[index]!]!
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

const leavesOf = (value: unknown, path: string, into: Map<string, unknown>) => {
  if (!isTraceable(value) || Array.isArray(value)) { into.set(path, Array.isArray(value) ? JSON.stringify(value) : value); return into }
  for (const [key, inner] of Object.entries(value)) leavesOf(inner, path === "" ? key : `${path}.${key}`, into)
  if (Object.keys(value).length === 0) into.set(path, "{}")
  return into
}

const differing = (left: Map<string, unknown>, right: Map<string, unknown>): string[] =>
  [...new Set([...left.keys(), ...right.keys()])].filter((path) => left.get(path) !== right.get(path))

export const differingLeaves = (a: unknown, b: unknown): string[] => differing(leavesOf(a, "", new Map()), leavesOf(b, "", new Map()))

export const movedPathsOf = <A, S, V>(model: Model<A, S>, states: Iterable<A>, view: (subject: S) => V): Set<string> => {
  const moved = new Set<string>()
  const leaves = new Map<V, Map<string, unknown>>()
  const leavesAt = (state: A) => {
    const seen = view(model.concrete(state))
    const standing = leaves.get(seen)
    if (standing !== undefined) return standing
    const made = leavesOf(seen, "", new Map())
    leaves.set(seen, made)
    return made
  }
  for (const state of states) {
    const here = leavesAt(state)
    for (const key of Object.keys(model.space) as (keyof A)[]) {
      for (const value of model.space[key]) {
        const neighbour = { ...state, [key]: value }
        if (value === state[key] || !model.isPossible(neighbour)) continue
        for (const path of differing(here, leavesAt(neighbour))) moved.add(path)
      }
    }
  }
  return moved
}

export const pathsIntersect = (read: string, moved: string) => read === "" || moved === "" || read === moved || moved.startsWith(`${read}.`) || read.startsWith(`${moved}.`)
export const pinnedReadsOf = (reads: Map<string, Set<string>>, moved: Set<string>): Map<string, string[]> =>
  new Map([...reads].map(([rule, paths]) => [rule, [...paths].filter((read) => ![...moved].some((path) => pathsIntersect(read, path))).sort()] as const).filter(([, paths]) => paths.length > 0))

export function* sampleOf<A, S>(model: Model<A, S>, stride: number): Generator<A> {
  let index = 0
  for (const state of possibleStatesOf(model)) {
    if (index % stride === 0) yield state
    index += 1
  }
}
