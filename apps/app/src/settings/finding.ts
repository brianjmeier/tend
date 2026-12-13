import { createContext, useContext } from "react"

import type { ListedSetting } from "../../../../packages/protocol/src/index"
import { findableSetting, findScorer } from "../../../../packages/view/src/settings-find"

export const FindingContext = createContext("")

export const useFinding = (): string => useContext(FindingContext)

export const foundIn = (find: string, listed: readonly ListedSetting[]): readonly ListedSetting[] => {
  const scored = findScorer(find)
  return listed.filter((one) => scored(findableSetting(one)) !== null)
}
