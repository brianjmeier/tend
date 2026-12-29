import { decodedOr, list, text, type Refusal, type Tend } from "tend";

import type { Unread } from "./betterstack";
import { named, shown } from "./data";

const TOLD = "unread";

const toldCodec = list(text);

export const unreadLine = ({ incident, why }: Unread): string =>
  `${incident === null ? "An incident without an id On-call knows" : `Incident ${incident}`}: ${shown(why)}`;

const toldOf = async (tend: Tend): Promise<readonly string[]> =>
  decodedOr(toldCodec, await tend.store.get(TOLD), []);

const linesOf = (unread: readonly Unread[]): readonly string[] => {
  const ids = new Set<string>();
  return unread
    .filter(({ incident }) => {
      if (incident === null) return true;
      if (ids.has(incident)) return false;
      ids.add(incident);
      return true;
    })
    .map(unreadLine);
};

const countsOf = (lines: readonly string[]): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
};

/** Whether the open incidents that cannot be read are others now than those last kept as told. */
export const isUnreadChanged = async (
  tend: Tend,
  unread: readonly Unread[],
): Promise<boolean> =>
  [...linesOf(unread)].sort().join("\n") !==
  [...(await toldOf(tend))].sort().join("\n");

/** Tells the person of the open incidents On-call cannot read, once for each while it stays so. */
export const tellUnread = async (
  tend: Tend,
  unread: readonly Unread[],
): Promise<Refusal | null> => {
  const told = await toldOf(tend);
  const lines = linesOf(unread);
  const counts = countsOf(told);
  if (
    [...countsOf(lines)].some(
      ([line, count]) => count > (counts.get(line) ?? 0),
    )
  ) {
    const anonymous = unread.some((one) => one.incident === null);
    const item = anonymous ? "open incident entry" : "open incident";
    const plural = anonymous ? "open incident entries" : "open incidents";
    const card = await tend.show({
      key: "oncall unread",
      what: `On-call could not read ${lines.length} ${lines.length === 1 ? item : plural}`,
      context: [
        "No Agent was started for what is below: Better Stack listed it as open, but in a form On-call does not know. Better Stack pages you as before. Should On-call read one later, an Agent starts for it as for any other:",
        ...(anonymous
          ? [
              "Entries without readable ids may overlap across teams; the number of distinct incidents is unknown.",
            ]
          : []),
        ...named(lines),
      ].join("\n"),
      at: { kind: "none" },
    });
    if (card.kind === "refused") return card.refusal;
  }
  await tend.store.put(TOLD, [...lines]);
  return null;
};
