
import { compactOnTarget, type HandoffStrategy } from "../../../../packages/tend/src/index"

export const handoffStrategyOf = (
  id: string | undefined,
  supplied: readonly HandoffStrategy[],
): HandoffStrategy | undefined => {
  if (id === undefined || id === compactOnTarget.id) return compactOnTarget
  return supplied.find((strategy) => strategy.id === id)
}
