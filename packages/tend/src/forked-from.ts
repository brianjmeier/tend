import {
  TendyId,
  type Above,
  type AboveAt,
  type Answer,
} from "../../protocol/src/index";
import { done, refused } from "./answers";

export const FIRST_PAGE = "first";

export const STARTED_FRESH =
  "You started fresh: no conversation stands above your own.";

const pageWords = (page: string): string =>
  `${page} names no page: pass ${FIRST_PAGE} for the page just before your own first words, then the older the last answer gave`;

type Paged =
  | { readonly kind: "at"; readonly at: AboveAt | null }
  | { readonly kind: "refused"; readonly answer: Answer };

export const pageOf = (page: string): Paged => {
  if (page.trim() === FIRST_PAGE) return { kind: "at", at: null };
  const [fork, row] = page.trim().split("@");
  const parsed = TendyId.parse(fork ?? "");
  const n = Number(row);
  if (
    parsed.kind !== "id" ||
    row === undefined ||
    !Number.isSafeInteger(n) ||
    n < 0
  )
    return { kind: "refused", answer: refused("invalid", pageWords(page)) };
  return { kind: "at", at: { fork: parsed.id, row: n } };
};

const olderOf = (older: AboveAt | null): string | null =>
  older === null ? null : `${older.fork}@${older.row}`;

export const aboveAnswer = (read: Above): Answer => {
  if (read.kind === "none") return done("none", STARTED_FRESH);
  if (read.kind === "unreadable") return done("unreadable", read.why);
  return done("above", {
    conversation: read.name,
    starter: read.starter,
    forkedAt: read.at,
    rows: read.rows,
    older: olderOf(read.older),
  });
};
