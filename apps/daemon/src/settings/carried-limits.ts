import {
  isRecord,
  placeWordsOf,
  sameJson,
  type Json,
} from "../../../../packages/protocol/src/index";
import { QUEUE, SETTINGS } from "../../../../packages/tend/src/leases/kinds";
import { partKey } from "../runtime/stores";
import type { Doc } from "../state/index";
import { noticed, type Noticing } from "../upgrades/notice";

type Choices = { readonly [id: string]: Json };

export const CARRIED_LIMITS = partKey(["upgrades", "carried-limits"]);

const OWN_LIMITS_TOLD = partKey(["upgrades", "own-limits-notice"]);

const LINKED_LATER = "started before it knew a Home";

const GARDENS = `${partKey(["settings", "gardens"])}/`;

/** Each limit by the id it had while a garden could hold it. */
const NOW: ReadonlyMap<string, string> = new Map([
  ...SETTINGS.map(({ id }) => [id.replace("resources.", ""), id] as const),
  ["commands.held", QUEUE],
]);

export const wasGardens = (id: string): boolean => NOW.has(id);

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
  const changed = Object.entries(home).filter(
    ([id, value]) => !sameJson(had[id] ?? null, value),
  );
  if (isRecord(kept) && changed.length === 0) return null;
  const taken = kept === LINKED_LATER ? [] : changed;
  return {
    kept: { ...had, ...home },
    machine: {
      ...machine,
      ...Object.fromEntries(taken.map(([id, value]) => [NOW.get(id)!, value])),
    },
  };
};

const gardensWithLimits = (
  doc: Pick<Doc, "keys" | "part">,
): readonly string[] =>
  doc
    .keys()
    .filter(
      (key) =>
        key.startsWith(GARDENS) &&
        Object.keys(doc.part(key) ?? {}).some(wasGardens),
    )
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
      : `The limits on what Tendies run, such as how many databases at once, now belong to each machine and not to a garden. These gardens on ${placeWordsOf(machine)} held limits of their own, which no longer count: ${names.join(", ")}. Tell the person: they choose that machine's limits in Settings, among its own settings.`;
  });
