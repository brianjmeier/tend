import { useEffect, useMemo, useState } from "react";

import { CallId } from "../../../../packages/protocol/src/index";
import { askViewOf } from "../../../../packages/view/src/asks";
import { asksCalling } from "../../../../packages/view/src/calls";
import type { AskView, Data } from "../../../../packages/view/src/index";
import type { Stashes } from "../composer/stash";
import { lastOf } from "./asked-here";

export type Raised = { readonly raised: number; readonly card: AskView };

/** The cards that Home and the Tendies in it raised for the person, but for those that were here before their words went out, oldest first. No clock is asked, since the machines that raise them can have clocks that differ. */
export const cardsAfter = (
  data: Data,
  before: readonly CallId[] | null,
  now: number,
): readonly Raised[] => {
  if (before === null) return [];
  return asksCalling(data)
    .flatMap((ask) => {
      const asker = data.tendies.find((one) => one.id === ask.from);
      return ask.wants.kind === "trouble" ||
        asker === undefined ||
        before.includes(ask.id)
        ? []
        : [
            {
              raised: Date.parse(ask.raisedAt),
              card: askViewOf(data, asker, { ...ask, wants: ask.wants }, now),
            },
          ];
    })
    .sort((one, other) => one.raised - other.raised);
};

export const moreWords = (more: number): string | null =>
  more === 0
    ? null
    : more === 1
      ? "Another card waits."
      : `${more} more cards wait.`;

export type WaitingCard = Raised & { readonly more: number };

/** The cards the person read here or put off, a reload included. */
const useIds = (stashes: Stashes, key: string) => {
  const kept = useMemo(() => lastOf(stashes(key), CallId), [stashes, key]);
  const [ids, setIds] = useState(kept.read);
  const add = (more: readonly CallId[]): void => {
    const all = [...ids, ...more];
    kept.write(all);
    setIds(all);
  };
  return [ids, add] as const;
};

const cardOf = (
  waiting: readonly Raised[],
  one: Raised | undefined,
): WaitingCard | null =>
  one === undefined ? null : { ...one, more: waiting.length - 1 };

/** One card at a time: the bubble names a new one until it is read, and the open chat holds it until it is answered or skipped. */
export const useCards = (
  data: Data | null,
  before: readonly CallId[] | null,
  now: number,
  open: boolean,
  stashes: Stashes,
) => {
  const [read, addRead] = useIds(stashes, "tend.overlay.cards.read");
  const [skipped, addSkipped] = useIds(stashes, "tend.overlay.cards.skipped");
  const [opened, setOpened] = useState<CallId | null>(null);
  const raised = data === null ? [] : cardsAfter(data, before, now);
  const waiting = raised.filter(({ card }) => !skipped.includes(card.ask));
  const unread = waiting.filter(({ card }) => !read.includes(card.ask));
  const held = cardOf(
    waiting,
    waiting.find(({ card }) => card.ask === opened) ?? waiting[0],
  );
  const reads = (seen: readonly Raised[]): void => {
    const news = seen.filter((one) => unread.includes(one));
    if (news.length > 0) addRead(news.map(({ card }) => card.ask));
  };
  useEffect(() => {
    if (open) reads(waiting.filter(({ card }) => card === held?.card));
  });
  return {
    raised: raised.map(({ card }) => card.ask),
    told: open ? null : cardOf(waiting, unread[0]),
    newest: unread.at(-1)?.card.ask ?? null,
    held,
    open: (card: AskView) => setOpened(card.ask),
    /** Puts one card's line away. One that came just before has its own line next. */
    dismiss: (card: AskView) =>
      reads(unread.filter((one) => one.card.ask === card.ask)),
    skip: (card: AskView) => addSkipped([card.ask]),
  };
};
