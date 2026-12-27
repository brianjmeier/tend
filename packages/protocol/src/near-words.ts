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

// Equal letters need no edit. At a mismatch, try a swap, replacement,
// missing letter or extra letter. Two typos allow at most 1 + 4 + 16 calls.
const matchesPrefix = (
  wanted: string,
  word: string,
  i: number,
  j: number,
  left: number,
): boolean => {
  while (i < wanted.length && wanted[i] === word[j]) {
    i += 1;
    j += 1;
  }
  const remaining = wanted.length - i;
  if (remaining <= left) return true;
  if (left === 0 || remaining > word.length - j + left) return false;
  return (
    (wanted[i + 1] === word[j] &&
      wanted[i] === word[j + 1] &&
      matchesPrefix(wanted, word, i + 2, j + 2, left - 1)) ||
    matchesPrefix(wanted, word, i + 1, j + 1, left - 1) ||
    matchesPrefix(wanted, word, i + 1, j, left - 1) ||
    matchesPrefix(wanted, word, i, j + 1, left - 1)
  );
};

/** The word starts as wanted, give or take a typo. The first letter is taken as right. */
export const isNear = (wanted: string, word: string): boolean =>
  word.startsWith(wanted) ||
  (typosIn(wanted) > 0 &&
    word.length >= TAKES_TYPOS &&
    word.length >= wanted.length - typosIn(wanted) &&
    word[0] === wanted[0] &&
    matchesPrefix(wanted, word, 1, 1, typosIn(wanted)));
