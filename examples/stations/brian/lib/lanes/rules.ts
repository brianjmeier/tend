
export type Holds<S> = (subject: S, me: string) => boolean
export type Rule<S> = { name: string; reason: string; holds: Holds<S>; doesWait: boolean }

export const rule = <S>(name: string, reason: string, holds: Holds<S>): Rule<S> => ({ name, reason, holds, doesWait: false })
export const wait = <S>(name: string, reason: string, holds: Holds<S>): Rule<S> => ({ ...rule(name, reason, holds), doesWait: true })

const PASSES: Rule<unknown> = rule("passes", "", () => true)
export const always = <S>(): Holds<S> => () => true

export const doesPass = <S>(rules: readonly Rule<S>[], subject: S, me: string) => rules.every((entry) => entry.holds(subject, me))
export const refusals = <S>(rules: readonly Rule<S>[], subject: S, me: string): Rule<S>[] => rules.filter((entry) => !entry.holds(subject, me))
export const stops = <S>(rules: readonly Rule<S>[], subject: S, me: string): Rule<S>[] => refusals(rules, subject, me).filter((entry) => !entry.doesWait)
export const waits = <S>(rules: readonly Rule<S>[], subject: S, me: string): Rule<S>[] => refusals(rules, subject, me).filter((entry) => entry.doesWait)
export const leadingRefusal = <S>(rules: readonly Rule<S>[], subject: S, me: string): Rule<S> => refusals(rules, subject, me)[0] ?? PASSES
export const reasonsOf = <S>(rules: readonly Rule<S>[]) => rules.map((entry) => entry.reason).join(", ")

export const pick = <S, T extends { holds: Holds<S> }>(table: readonly T[], subject: S, me: string): T =>
  table.find((entry) => entry.holds(subject, me)) ?? table[table.length - 1]!
export const pickAll = <S, T extends { holds: Holds<S> }>(table: readonly T[], subject: S, me: string): T[] => table.filter((entry) => entry.holds(subject, me))
