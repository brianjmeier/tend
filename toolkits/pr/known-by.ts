import type { KnownBy, Tend, TendyId } from "tend"

import { allHeld, type Held } from "./holder"

export const KNOWN_BY_SOURCE = "knownBy"

// shortcut: a pull request taken is found in ⌘K up to a minute later, as a published value is read at most once a minute; upgrade when a toolkit can ask for its value to be read at once.
export const KNOWN_BY_EVERY_MS = 60_000

const wordsOf = (held: Held): readonly string[] => [`Holds ${held.owner}/${held.repo} #${held.number}`, held.link]

export const knownBy = async (tend: Tend): Promise<readonly KnownBy[]> => {
  const byTendy = new Map<TendyId, string[]>()
  for (const one of await allHeld(tend)) byTendy.set(one.tendy, [...(byTendy.get(one.tendy) ?? []), ...wordsOf(one.held)])
  return [...byTendy].map(([tendy, knownBy]) => ({ tendy, knownBy }))
}
