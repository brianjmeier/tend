import type { KnownBy, Tend, TendyId } from "tend";

import { allTended, type Tended } from "./tender";

export const KNOWN_BY_SOURCE = "knownBy";

// shortcut: a pull request taken is found in ⌘K up to a minute later, as a published value is read at most once a minute; upgrade when a toolkit can ask for its value to be read at once.
export const KNOWN_BY_EVERY_MS = 60_000;

const wordsOf = (tended: Tended): readonly string[] => [
  `Tends ${tended.owner}/${tended.repo} #${tended.number}`,
  tended.link,
];

export const knownBy = async (tend: Tend): Promise<readonly KnownBy[]> => {
  const byTendy = new Map<TendyId, string[]>();
  for (const one of await allTended(tend))
    byTendy.set(one.tendy, [
      ...(byTendy.get(one.tendy) ?? []),
      ...wordsOf(one.tended),
    ]);
  return [...byTendy].map(([tendy, knownBy]) => ({ tendy, knownBy }));
};
