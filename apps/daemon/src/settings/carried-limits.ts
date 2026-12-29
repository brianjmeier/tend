import {
  isRecord,
  placeWordsOf,
  sameJson,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import { keysWithPrefix, type Doc } from "../state/index";
import { noticed, type Noticing } from "../upgrades/notice";
import { settingNow } from "./old-calls";

type Choices = { readonly [id: string]: Json };

export const CARRIED_LIMITS = partKey(["upgrades", "carried-limits"]);

const OWN_LIMITS_TOLD = partKey(["upgrades", "own-limits-notice"]);

const LINKED_LATER = "started before it knew a Home";

const GARDENS = `${partKey(["settings", "gardens"])}/`;

export const wasGardens = (id: string): boolean => settingNow(id) !== null;

export type Carried = { readonly kept: Json; readonly machine: Choices };

/** What a start takes over of the limits Home holds by their old ids, which are null where no Home is known. The values taken are kept, so that only one changed since on an earlier build is taken again. */
export const carriedLimits = (
  kept: Json | null,
  home: Choices | null,
  machine: Choices,
): Carried | null => {
  if (home === null)
    return kept === null ? { kept: LINKED_LATER, machine } : null;
  const had = isRecord(kept) ? kept : {};
  if (isRecord(kept) && sameJson(kept, home)) return null;
  if (kept === LINKED_LATER) return { kept: home, machine };
  const next = { ...machine };
  for (const id of new Set([...Object.keys(had), ...Object.keys(home)])) {
    const now = settingNow(id);
    if (!now || sameJson(had[id] ?? null, home[id] ?? null)) continue;
    if (kept === null && Object.hasOwn(machine, now)) continue;
    if (Object.hasOwn(home, id)) next[now] = home[id]!;
    else if (sameJson(next[now] ?? null, had[id] ?? null)) delete next[now];
  }
  return { kept: home, machine: next };
};

const gardensWithLimits = (doc: Doc): readonly string[] =>
  keysWithPrefix(doc, GARDENS)
    .filter((key) => Object.keys(doc.part(key) ?? {}).some(wasGardens))
    .map((key) => key.slice(GARDENS.length));

/** Gardens that have ended since have no name here, and are left out. */
export const tellOwnLimits = (
  noticing: Noticing,
  machine: string,
  nameOf: (garden: string) => string | null,
): Promise<void> =>
  noticed(noticing, OWN_LIMITS_TOLD, async () => {
    const names = gardensWithLimits(noticing.writer.doc()).flatMap(
      (garden) => nameOf(garden) ?? [],
    );
    return names.length === 0
      ? null
      : `The limits on what Tendies run, such as how many databases at once, now belong to each machine and not to a garden. These gardens on ${placeWordsOf(machine)} held limits of their own, which no longer count: ${names.join(", ")}. Tell the person: they choose that machine's limits in Settings, under Resources.`;
  });
