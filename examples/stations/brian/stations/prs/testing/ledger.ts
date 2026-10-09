import type { Ledger, ObligationId } from "../lib/rules-engine"

export const idOf = (standing: { id: ObligationId }): string => typeof standing.id === "string" ? standing.id : standing.id.mint

export const countingLedger = (ledger: Ledger): { ledger: Ledger; counted: { reads: number } } => {
  const counted = { reads: 0 }
  const assignments = new Proxy(ledger.assignments, {
    get: (target, key) => {
      if (key === "filter" || key === "find" || key === "some" || key === Symbol.iterator) counted.reads += 1
      return Reflect.get(target, key)
    },
  })
  return { ledger: { ...ledger, assignments }, counted }
}
