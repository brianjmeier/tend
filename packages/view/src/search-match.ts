import { folded } from "../../protocol/src/index";

const searchText = (text: string): string => folded(text).replace(/[@#]/g, "");

export type MatchRange = readonly [number, number];

export type SearchMatch = {
  readonly rank: number;
  readonly score: number;
  readonly ranges: readonly MatchRange[];
};

export type LabelPart = { readonly text: string; readonly matched: boolean };

const WHOLE_WORD = 1;
const WORD_START = 2;
const MID_WORD = 3;
const ONE_TYPO = 4;
const LONG_WORD = 4;

type Indexed = {
  readonly text: string;
  readonly offsets?: {
    readonly from: readonly number[];
    readonly to: readonly number[];
  };
  readonly starts: ReadonlySet<number>;
};

type Unit = {
  readonly unit: string;
  readonly cased: string;
  readonly from: number;
  readonly to: number;
};

const isWordChar = (char: string | undefined): boolean =>
  char !== undefined && /[\p{L}\p{N}]/u.test(char);
const isUpper = (char: string): boolean =>
  char !== char.toLowerCase() && char === char.toUpperCase();
const isLower = (char: string): boolean =>
  char !== char.toUpperCase() && char === char.toLowerCase();

const asciiLower = (code: number): boolean => code >= 97 && code <= 122;
const asciiLowerOrDigit = (code: number): boolean =>
  (code >= 48 && code <= 57) || asciiLower(code);

const indexed = (original: string): Indexed => {
  // ASCII folding can remove punctuation but never expands a character.
  // Equal lengths let us skip the per-character map back to the original.
  if (/^\p{ASCII}*$/u.test(original)) {
    const text = searchText(original);
    if (text.length === original.length) {
      const starts = new Set<number>();
      for (let i = 0; i < text.length; i += 1) {
        if (!asciiLowerOrDigit(text.charCodeAt(i))) continue;
        const hump =
          original.charCodeAt(i) !== text.charCodeAt(i) &&
          asciiLower(original.charCodeAt(i - 1));
        if (hump || !asciiLowerOrDigit(text.charCodeAt(i - 1))) starts.add(i);
      }
      return { text, starts };
    }
  }

  const units: Unit[] = [];
  let at = 0;
  for (const char of original) {
    const pieces = asciiLowerOrDigit(char.charCodeAt(0))
      ? char
      : searchText(char);
    for (let unit = 0; unit < pieces.length; unit += 1)
      units.push({
        unit: pieces[unit]!,
        cased: char,
        from: at,
        to: at + char.length,
      });
    at += char.length;
  }
  const text = units.map(({ unit }) => unit).join("");
  const starts = new Set<number>();
  units.forEach(({ unit, cased }, index) => {
    const before = units[index - 1];
    const hump =
      before !== undefined && isUpper(cased) && isLower(before.cased);
    if (isWordChar(unit) && (!isWordChar(before?.unit) || hump))
      starts.add(index);
  });
  return {
    text,
    offsets: {
      from: units.map((unit) => unit.from),
      to: units.map((unit) => unit.to),
    },
    starts,
  };
};

const withinOneEdit = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      edits += 1;
      if (edits > 1) return false;
      if (a.length >= b.length) i += 1;
      if (b.length >= a.length) j += 1;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
};

type WordHit = { readonly kind: number; readonly range: MatchRange };

const startKind = (field: Indexed, end: number): number =>
  field.starts.has(end) || !isWordChar(field.text[end])
    ? WHOLE_WORD
    : WORD_START;

const isNumber = (word: string): boolean => /^\p{N}+$/u.test(word);

const wordHit = (field: Indexed, word: string): WordHit | null => {
  let best: WordHit | null = null;
  const midWordFits = word.length >= LONG_WORD && !isNumber(word);
  for (
    let at = field.text.indexOf(word);
    at !== -1;
    at = field.text.indexOf(word, at + 1)
  ) {
    const end = at + word.length;
    const kind = field.starts.has(at) ? startKind(field, end) : MID_WORD;
    const counts = kind !== MID_WORD || midWordFits;
    if (counts && (best === null || kind < best.kind))
      best = { kind, range: [at, end] };
  }
  return best;
};

const wordEnd = (field: Indexed, start: number): number => {
  let end = start + 1;
  while (isWordChar(field.text[end]) && !field.starts.has(end)) end += 1;
  return end;
};

const typoHit = (field: Indexed, word: string): WordHit | null => {
  if (word.length < LONG_WORD || isNumber(word)) return null;
  const at = [...field.starts].find((start) =>
    withinOneEdit(word, field.text.slice(start, wordEnd(field, start))),
  );
  return at === undefined
    ? null
    : { kind: ONE_TYPO, range: [at, wordEnd(field, at)] };
};

const originalRanges = (
  field: Indexed,
  ranges: readonly MatchRange[],
): MatchRange[] => {
  const merged: [number, number][] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const range: [number, number] =
      field.offsets === undefined
        ? [start, end]
        : [field.offsets.from[start]!, field.offsets.to[end - 1]!];
    const last = merged.at(-1);
    if (last !== undefined && range[0] <= last[1])
      last[1] = Math.max(last[1], range[1]);
    else merged.push(range);
  }
  return merged;
};

const phraseScore = (name: string, needle: string): number => {
  if (name === needle) return 100;
  if (name.startsWith(needle)) return 50;
  return name.includes(needle) ? 25 : 0;
};

const tieScore = (
  name: string,
  needle: string,
  terms: readonly string[],
): number =>
  phraseScore(name, needle) +
  terms.reduce((score, term) => score + (name.includes(term) ? 4 : 1), 0);

type Source = {
  readonly titled: boolean;
  readonly field: Indexed;
  readonly weight: number;
};

type Found = Source & { readonly hit: WordHit };

const termHit = (sources: readonly Source[], term: string): Found | null => {
  const hits = sources.flatMap((source) => {
    const hit = wordHit(source.field, term);
    return hit === null ? [] : [{ ...source, hit }];
  });
  const found =
    hits.length > 0
      ? hits
      : sources.flatMap((source) => {
          const hit = typoHit(source.field, term);
          return hit === null ? [] : [{ ...source, hit }];
        });
  return found.reduce<Found | null>(
    (chosen, candidate) =>
      chosen === null ||
      candidate.hit.kind * 2 + candidate.weight <
        chosen.hit.kind * 2 + chosen.weight
        ? candidate
        : chosen,
    null,
  );
};

export const searchScorer = (query: string) => {
  const needle = searchText(query).trim();
  const terms = needle.split(/\s+/);
  // Adjacent results often share a subtitle. Keep just one per query.
  let lastSubtitle:
    { readonly value: string; readonly field: Indexed } | undefined;
  return (
    title: string,
    subtitle: string,
    keywords: readonly string[],
  ): SearchMatch | null => {
    if (needle.length === 0) return { rank: 0, score: 0, ranges: [] };
    const name = indexed(title);
    if (name.text === needle)
      return {
        rank: 0,
        score: tieScore(name.text, needle, terms),
        ranges: [[0, title.length]],
      };
    if (lastSubtitle?.value !== subtitle)
      lastSubtitle = { value: subtitle, field: indexed(subtitle) };
    const sources: readonly Source[] = [
      { titled: true, field: name, weight: 0 },
      { titled: false, field: lastSubtitle.field, weight: 1 },
      { titled: false, field: indexed(keywords.join("\n")), weight: 1 },
    ];
    const hits = terms.map((term) => termHit(sources, term));
    if (hits.some((hit) => hit === null)) return null;
    const found = hits as readonly Found[];
    const inTitle = found
      .filter((hit) => hit.titled)
      .map((hit) => hit.hit.range);
    return {
      rank: Math.max(...found.map((hit) => hit.hit.kind * 2 + hit.weight)),
      score: tieScore(name.text, needle, terms),
      ranges: originalRanges(name, inTitle),
    };
  };
};

export const compareMatches = (a: SearchMatch, b: SearchMatch): number =>
  a.rank - b.rank || b.score - a.score;

export const exactIdentity = (query: string) => {
  const needle = searchText(query).trim();
  return (identity: readonly string[]): boolean =>
    needle.length > 0 && identity.some((name) => searchText(name) === needle);
};

export const labelParts = (
  label: string,
  ranges: readonly MatchRange[],
): readonly LabelPart[] => {
  const parts: LabelPart[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at)
      parts.push({ text: label.slice(at, start), matched: false });
    parts.push({ text: label.slice(start, end), matched: true });
    at = end;
  }
  if (at < label.length) parts.push({ text: label.slice(at), matched: false });
  return parts;
};
