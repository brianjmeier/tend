import {
  REMINDER_BEGINS,
  type Row,
  type SayId,
} from "../../../../packages/protocol/src/index";

export type Reply = { readonly n: number; readonly words: string };

export type Replies =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly latest: Reply | null };

export type ReadUpTo =
  { readonly kind: "unknown" } | { readonly kind: "read"; readonly n: number };

export const UNKNOWN: ReadUpTo = { kind: "unknown" };

export const latestReply = (rows: readonly Row[]): Reply | null => {
  let reply: Reply | null = null;
  let screened = false;
  for (let at = rows.length - 1; at >= 0; at -= 1) {
    const { n, row } = rows[at]!;
    if (row.kind === "agent" && reply === null && row.words.trim() !== "")
      reply = { n, words: row.words.trim() };
    if (row.kind === "person")
      return row.how.kind === "typed" && row.words.trim() !== "" ? reply : null;
    if (row.kind === "screen") {
      if (rows[at - 1]?.row.kind === "person") continue;
      reply = null;
      screened = true;
      continue;
    }
    if (
      row.kind === "turn" &&
      (row.edge !== "opened" || screened) &&
      reply === null
    ) {
      screened = false;
      continue;
    }
    if (
      row.kind === "turn" ||
      row.kind === "mail" ||
      row.kind === "answer" ||
      row.kind === "startedOver" ||
      row.kind === "wentBack"
    )
      break;
  }
  return null;
};

/** The latest rows with none missing between them. Before that the person may have written from elsewhere, where nobody sees it here. */
export const unbroken = (
  rows: readonly Row[],
  gaps: readonly number[],
): readonly Row[] => {
  const last = gaps.at(-1);
  return last === undefined ? rows : rows.filter(({ n }) => n > last);
};

/** Whether the turn that a reply came in is over, so that it grows no more. */
export const isWhole = (rows: readonly Row[], reply: Reply): boolean =>
  rows.some(
    ({ n, row }) => n > reply.n && row.kind === "turn" && row.edge !== "opened",
  );

const isWords = ({ row }: Row): boolean =>
  row.kind === "person" && row.how.kind === "typed" && row.words.trim() !== "";

const latestWords = (rows: readonly Row[]): number => {
  let at = rows.length - 1;
  while (at >= 0 && !isWords(rows[at]!)) at -= 1;
  return at;
};

/**
 * The first of the person's latest words to Home that went out here, if all since did.
 * Null once they wrote to Home from anywhere else.
 */
export const askedHereSince = (
  rows: readonly Row[],
  isAskedHere: (id: SayId) => boolean,
): SayId | null => {
  let since: SayId | null = null;
  for (let at = rows.length - 1; at >= 0; at -= 1) {
    const one = rows[at]!;
    const { row } = one;
    if (row.kind === "startedOver" || row.kind === "wentBack") break;
    if (row.kind !== "person" || !isWords(one)) continue;
    if (row.id === null || !isAskedHere(row.id)) break;
    since = row.id;
  }
  return since;
};

type TurnRead = {
  readonly wokenBy: "words" | "mail" | "screen" | null;
  readonly said: Reply | null;
};

const OPENED: TurnRead = { wokenBy: null, said: null };

/** Tend reminding Home of work of its own. What became of a Tendy comes from Tend too, and is news. */
const isReminder = ({ row }: Row): boolean =>
  row.kind === "mail" &&
  row.from.kind === "tend" &&
  row.words.startsWith(REMINDER_BEGINS);

/**
 * What Home last said about words that were asked here: its answer as it comes,
 * and later the end of each turn that mail or an answered card woke.
 */
export const latestNews = (
  rows: readonly Row[],
  isAskedHere: (id: SayId) => boolean,
): Reply | null => {
  const at = latestWords(rows);
  const words = rows[at]?.row;
  if (words?.kind !== "person" || words.id === null || !isAskedHere(words.id))
    return null;
  let news: Reply | null = null;
  let turn: TurnRead = { wokenBy: "words", said: null };
  const since = rows.slice(at + 1).filter((one) => !isReminder(one));
  for (const [after, { n, row }] of since.entries()) {
    if (row.kind === "startedOver" || row.kind === "wentBack") return null;
    if (row.kind === "agent" && row.words.trim() !== "") {
      const said = { n, words: row.words.trim() };
      if (turn.wokenBy === "words") news = said;
      turn = { ...turn, said };
    }
    if (row.kind === "mail" || row.kind === "answer" || row.kind === "person")
      turn = { wokenBy: "mail", said: null };
    if (row.kind === "screen" && after > 0)
      turn = { wokenBy: "screen", said: null };
    if (row.kind !== "turn") continue;
    if (row.edge === "ended" && turn.wokenBy === "mail" && turn.said !== null)
      news = turn.said;
    turn = OPENED;
  }
  return news;
};

const NONE_YET = -1;

const latestN = (
  replies: Extract<Replies, { readonly kind: "read" }>,
  upTo: number,
): number => Math.max(upTo, replies.latest?.n ?? NONE_YET);

export const readUpTo = (
  upTo: ReadUpTo,
  replies: Replies,
  open: boolean,
): ReadUpTo => {
  if (replies.kind === "reading") return upTo;
  if (upTo.kind === "unknown")
    return { kind: "read", n: latestN(replies, NONE_YET) };
  if (!open) return upTo;
  const n = latestN(replies, upTo.n);
  return n === upTo.n ? upTo : { kind: "read", n };
};

export const toldOf = (
  upTo: ReadUpTo,
  replies: Replies,
  open: boolean,
): Reply | null =>
  open ||
  upTo.kind === "unknown" ||
  replies.kind === "reading" ||
  replies.latest === null ||
  replies.latest.n <= upTo.n
    ? null
    : replies.latest;

export const dismissed = (upTo: ReadUpTo, reply: Reply): ReadUpTo => ({
  kind: "read",
  n: upTo.kind === "read" ? Math.max(upTo.n, reply.n) : reply.n,
});
