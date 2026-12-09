import type { Json, Tend } from "tend"

import { allHeld, linkOf } from "./holder"
import type { PrRef } from "./reads"

export const KNOWN_BY_SOURCE = "knownBy"

// shortcut: a pull request taken is found in ⌘K up to a minute later, as a published value is read at most once a minute; upgrade when a toolkit can ask for its value to be read at once.
export const KNOWN_BY_EVERY_MS = 60_000

export const holdsWords = (ref: PrRef): string => `Holds ${ref.owner}/${ref.repo} #${ref.number}`

export const knownBy = async (tend: Tend): Promise<Json> => {
  const holds = await allHeld(tend)
  const holders = [...new Set(holds.map((one) => one.tendy))]
  return holders.map((tendy) => ({ tendy, knownBy: holds.filter((one) => one.tendy === tendy).flatMap((one) => [holdsWords(one.held), linkOf(one.held)]) }))
}
