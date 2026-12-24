import { filledSince, list, struct, text, whole } from "./decode";
import { TendyId } from "./ids";
import { unmarked } from "./markdown-blocks";
import { message, type MessageOf } from "./message";
import { escapeRegex } from "./model-match";
import type { PickedHow, TranscriptRow } from "./transcript";

export type FindWords = MessageOf<typeof findWords>;
export const findWords = message({ tendy: TendyId, words: text });

/** The rows of one conversation that say the words, oldest first. */
export type FoundIn = {
  readonly tendy: TendyId;
  readonly rows: readonly number[];
};

const foundIn = struct<FoundIn>({ tendy: TendyId, rows: list(whole) });

/** Oldest conversation first: the ones it was forked from, then its own. */
export type FoundWords = MessageOf<typeof foundWords>;
export const foundWords = filledSince(
  { near: [] },
  message({
    found: list(foundIn),
    /** When no message says the words exactly, the words near them that the found ones say. */
    near: list(text),
  }),
);

/** One pattern for the daemon that finds a message and the page that marks the words in it. */
export const wordsPattern = (words: string): RegExp | null => {
  const wanted = words.trim();
  return wanted === ""
    ? null
    : new RegExp(escapeRegex(wanted).replace(/\s+/g, "\\s+"), "giu");
};

const answerWords = (how: PickedHow): readonly string[] => [
  how.question,
  how.words,
];

const readWords = (row: TranscriptRow): readonly string[] => {
  switch (row.kind) {
    case "person":
      return row.how.kind === "answered"
        ? [row.words, ...answerWords(row.how)]
        : [row.words];
    case "answer":
      return row.picks.flatMap((pick) => [pick.line, ...answerWords(pick.how)]);
    case "agent":
    case "mail":
    case "note":
      return [row.words];
    default:
      return [];
  }
};

/** A row that adds words to find, or takes some away. */
export const changesWhatIsSaid = (row: TranscriptRow): boolean =>
  row.kind === "wentBack" || readWords(row).length > 0;

export const saysWords = (row: TranscriptRow, pattern: RegExp): boolean =>
  readWords(row).some(
    (words) =>
      words.search(pattern) >= 0 ||
      unmarked(words.replace(/\s+/g, " ")).search(pattern) >= 0,
  );

export const saidWords = (row: TranscriptRow): string =>
  unmarked(readWords(row).join("\n"));
