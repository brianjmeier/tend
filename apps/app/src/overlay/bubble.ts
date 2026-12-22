import type { Row } from "../../../../packages/protocol/src/index";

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
