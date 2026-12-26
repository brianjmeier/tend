import { useEffect, useMemo, useState } from "react";

import { CallId, list } from "../../../../packages/protocol/src/index";
import {
  askViewOf,
  distinctMaps,
  mapKeyOf,
} from "../../../../packages/view/src/asks";
import { asksCalling } from "../../../../packages/view/src/calls";
import type { AskView, Data } from "../../../../packages/view/src/index";
import type { Stashes } from "../composer/stash";
import { lastOf } from "./asked-here";

/** The cards that Home and the Tendies in it raised for the person, but for those that were here before their words went out. No clock is asked, since the machines that raise them can have clocks that differ. */
export const cardsAfter = (
  data: Data,
  before: readonly CallId[] | null,
  now: number,
): readonly AskView[] => {
  if (before === null) return [];
  return distinctMaps(
    asksCalling(data).flatMap((ask) => {
      const asker = data.tendies.find((one) => one.id === ask.from);
      return ask.wants.kind === "trouble" ||
        asker === undefined ||
        before.includes(ask.id)
        ? []
        : [askViewOf(data, asker, { ...ask, wants: ask.wants }, now)];
    }),
    mapKeyOf,
  ).filter(
    (card) => !card.shared?.together.some((one) => before.includes(one.ask)),
  );
};

export const moreWords = (more: number): string | null =>
  more === 0
    ? null
    : more === 1
      ? "Another card waits."
      : `${more} more cards wait.`;

export type WaitingCard = { readonly card: AskView; readonly more: number };

const cardIds = (card: AskView) =>
  card.shared?.together.map((one) => one.ask) ?? [card.ask];

/** Remember the last cards as groups, including a map larger than the history. */
const useIds = (stashes: Stashes, key: string) => {
  const place = useMemo(() => stashes(key), [stashes, key]);
  const kept = useMemo(() => lastOf(place, list(CallId)), [place]);
  const [groups, setGroups] = useState(() => {
    const saved = kept.read();
    // Older windows kept one id per card.
    return saved.length
      ? saved
      : lastOf(place, CallId)
          .read()
          .map((id) => [id]);
  });
  const add = (card: AskView): void => {
    const ids = cardIds(card);
    const all = [
      ...groups.filter((group) => !group.some((id) => ids.includes(id))),
      ids,
    ];
    kept.write(all);
    setGroups(all);
  };
  return [groups.flat(), add] as const;
};

const cardOf = (
  waiting: readonly AskView[],
  card: AskView | undefined,
): WaitingCard | null =>
  card === undefined ? null : { card, more: waiting.length - 1 };

/** One card at a time, in the order they are given: the bubble names a new one until it is read, and the open chat holds it until it is answered or skipped. */
export const useCards = (
  raised: readonly AskView[],
  open: boolean,
  stashes: Stashes,
) => {
  const [read, addRead] = useIds(stashes, "tend.overlay.cards.read");
  const [skipped, addSkipped] = useIds(stashes, "tend.overlay.cards.skipped");
  const [opened, setOpened] = useState<CallId | null>(null);
  const waiting = raised.filter((one) =>
    cardIds(one).some((id) => !skipped.includes(id)),
  );
  const unread = waiting.filter((one) =>
    cardIds(one).some((id) => !read.includes(id)),
  );
  const held = cardOf(
    waiting,
    waiting.find(({ ask }) => ask === opened) ?? waiting[0],
  );
  const reads = (card: AskView): void => {
    if (unread.some(({ ask }) => ask === card.ask)) addRead(card);
  };
  useEffect(() => {
    if (open && held !== null) reads(held.card);
  });
  return {
    told: open ? null : cardOf(waiting, unread[0]),
    newest: unread.at(-1)?.ask ?? null,
    held,
    open: (card: AskView) => setOpened(card.ask),
    /** Puts one card's line away. One that came just before has its own line next. */
    dismiss: reads,
    skip: (card: AskView) => addSkipped(card),
  };
};
