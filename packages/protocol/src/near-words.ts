/** Text as it is compared: in any case, without its accents. */
export const folded = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export type PlacedWord = {
  readonly word: string;
  readonly from: number;
  readonly to: number;
};

export const wordsOf = (text: string): readonly PlacedWord[] =>
  [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu)]
    .map((match) => ({
      word: folded(match[0]),
      from: match.index,
      to: match.index + match[0].length,
    }))
    .filter((one) => one.word !== "");

// Shorter ones are a letter away from words like "and" and "for".
const TAKES_TYPOS = 4;

const typosIn = (word: string): number =>
  word.length < TAKES_TYPOS ? 0 : word.length < 8 ? 1 : 2;

/** How many letters differ, are missing, are extra or are swapped, against the start of the word that fits best. */
const typosAgainst = (wanted: string, word: string): number => {
  const most = Math.min(word.length, wanted.length + typosIn(wanted));
  let before: number[] = [];
  let last = Array.from({ length: most + 1 }, (_, at) => at);
  for (let row = 1; row <= wanted.length; row += 1) {
    const now = [row];
    for (let at = 1; at <= most; at += 1) {
      const same = wanted[row - 1] === word[at - 1];
      const swapped =
        row > 1 &&
        at > 1 &&
        wanted[row - 1] === word[at - 2] &&
        wanted[row - 2] === word[at - 1];
      now.push(
        Math.min(
          last[at]! + 1,
          now[at - 1]! + 1,
          last[at - 1]! + (same ? 0 : 1),
          swapped ? before[at - 2]! + 1 : Infinity,
        ),
      );
    }
    before = last;
    last = now;
  }
  return Math.min(...last);
};

/** The word starts as wanted, give or take a typo. The first letter is taken as right. */
export const isNear = (wanted: string, word: string): boolean =>
  word.startsWith(wanted) ||
  (typosIn(wanted) > 0 &&
    word.length >= TAKES_TYPOS &&
    word.length >= wanted.length - typosIn(wanted) &&
    word[0] === wanted[0] &&
    typosAgainst(wanted, word) <= typosIn(wanted));
