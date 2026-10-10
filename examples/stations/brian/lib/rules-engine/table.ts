export type Check<F, G extends F = F, K extends string = "refused"> = { readonly name: string; readonly reason: string; readonly hold: K; readonly waits: boolean; readonly holds: (f: F) => f is G; readonly readSubject: (f: F) => unknown }
export type Refusal<K extends string> = { name: string; hold: K; reason: string }
export type Evidence = { name: string; reason: string; passed: boolean }
export type Branch<F, R> = { name: string; checks: readonly Check<F, F, string>[]; value: (f: F) => R }
export type Table<F, R> = { rows: readonly Branch<F, R>[]; otherwise: Branch<F, R> }
export type Shown<R> = { value: R; matched: string; passedOver: readonly { row: string; failed: Refusal<string> }[] }
export type Gate<K extends string> = { kind: "open"; checks: Evidence[] } | { kind: "held"; refusal: Refusal<K>; checks: Evidence[] }

type UnionToIntersection<U> = (U extends unknown ? (k: U) => void : never) extends (k: infer I) => void ? I : never
type GuardOf<C> = C extends Check<any, infer G, any> ? G : never
export type Narrowed<F, Cs extends readonly Check<F, any, any>[]> = F & UnionToIntersection<GuardOf<Cs[number]>>

export const engineFor = <F>() => {
  const check = (name: string, reason: string, holds: (f: F) => boolean): Check<F, F> =>
    ({ name, reason, hold: "refused", waits: false, holds: holds as (f: F) => f is F, readSubject: (f) => f })
  const wait = (name: string, reason: string, holds: (f: F) => boolean): Check<F, F> =>
    ({ name, reason, hold: "refused", waits: true, holds: holds as (f: F) => f is F, readSubject: (f) => f })
  const refuse = <K extends string>(name: string, hold: K, reason: string, holds: (f: F) => boolean): Check<F, F, K> =>
    ({ name, reason, hold, waits: false, holds: holds as (f: F) => f is F, readSubject: (f) => f })
  const guard = <G extends F>(name: string, reason: string, holds: (f: F) => f is G): Check<F, G> =>
    ({ name, reason, hold: "refused", waits: false, holds, readSubject: (f) => f })
  const branch = <const Cs extends readonly Check<F, any, any>[], R>(name: string, checks: Cs, value: (f: Narrowed<F, Cs>) => R): Branch<F, R> =>
    ({ name, checks, value: value as unknown as (f: F) => R })
  const otherwise = <R>(name: string, value: (f: F) => R): Branch<F, R> => ({ name, checks: [], value })
  const table = <R>(rows: readonly Branch<F, R>[], last: Branch<F, R>): Table<F, R> => ({ rows, otherwise: last })
  const failing = (row: Branch<F, unknown>, f: F) => row.checks.find((c) => !c.holds(f))
  const show = <R>(t: Table<F, R>, f: F): Shown<R> => {
    const passedOver: { row: string; failed: Refusal<string> }[] = []
    for (const row of t.rows) {
      const failed = failing(row, f)
      if (failed === undefined) return { value: row.value(f), matched: row.name, passedOver }
      passedOver.push({ row: row.name, failed: { name: failed.name, hold: failed.hold, reason: failed.reason } })
    }
    return { value: t.otherwise.value(f), matched: t.otherwise.name, passedOver }
  }
  const gate = <K extends string>(checks: readonly Check<F, F, K>[], f: F): Gate<K> => {
    const evidence = checks.map((c) => ({ name: c.name, reason: c.reason, passed: c.holds(f) }))
    const first = checks.find((_c, index) => !evidence[index]!.passed)
    if (first === undefined) return { kind: "open", checks: evidence }
    return { kind: "held", refusal: { name: first.name, hold: first.hold, reason: first.reason }, checks: evidence }
  }
  return { check, wait, refuse, guard, branch, otherwise, table, show, gate }
}
