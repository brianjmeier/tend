import { useEffect, useState } from "react";

import type { At, CallId } from "../../../../packages/protocol/src/index";
import { askViewOf } from "../../../../packages/view/src/asks";
import { asksCalling } from "../../../../packages/view/src/calls";
import type { AskView, Data } from "../../../../packages/view/src/index";

/** The cards that Tendies in Home raised for the person since then, oldest first. Home's own stand in its chat. */
export const cardsSince = (
  data: Data,
  since: At | null,
  now: number,
): readonly AskView[] => {
  if (since === null) return [];
  const from = Date.parse(since);
  return asksCalling(data)
    .flatMap((ask) => {
      const asker = data.tendies.find((one) => one.id === ask.from);
      return ask.wants.kind === "trouble" ||
        asker === undefined ||
        asker.parent === null ||
        Date.parse(ask.raisedAt) < from
        ? []
        : [
            {
              raised: Date.parse(ask.raisedAt),
              view: askViewOf(data, asker, { ...ask, wants: ask.wants }, now),
            },
          ];
    })
    .sort((one, other) => one.raised - other.raised)
    .map(({ view }) => view);
};

export const moreWords = (more: number): string | null =>
  more === 0
    ? null
    : more === 1
      ? "Another card waits."
      : `${more} more cards wait.`;

export type WaitingCard = { readonly card: AskView; readonly more: number };

const NONE: readonly CallId[] = [];

const cardOf = (
  waiting: readonly AskView[],
  card: AskView | undefined,
): WaitingCard | null =>
  card === undefined ? null : { card, more: waiting.length - 1 };

/** One card at a time: the bubble names a new one until it is read, and the open chat holds it until it is answered or skipped. */
export const useCards = (
  data: Data | null,
  since: At | null,
  now: number,
  open: boolean,
) => {
  const [read, setRead] = useState(NONE);
  const [skipped, setSkipped] = useState(NONE);
  const [opened, setOpened] = useState<CallId | null>(null);
  const waiting =
    data === null
      ? []
      : cardsSince(data, since, now).filter(
          ({ ask }) => !skipped.includes(ask),
        );
  const unread = waiting.filter(({ ask }) => !read.includes(ask));
  const readAll = (): void => {
    if (unread.length > 0)
      setRead((was) => [...was, ...unread.map(({ ask }) => ask)]);
  };
  useEffect(() => {
    if (open) readAll();
  });
  return {
    told: open ? null : cardOf(waiting, unread[0]),
    held: cardOf(
      waiting,
      waiting.find(({ ask }) => ask === opened) ?? waiting[0],
    ),
    open: (card: AskView) => setOpened(card.ask),
    dismiss: readAll,
    skip: (card: AskView) => setSkipped((was) => [...was, card.ask]),
  };
};
