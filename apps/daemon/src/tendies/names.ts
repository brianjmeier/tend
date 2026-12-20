import { PLANT_WORDS } from "../../../../packages/protocol/src/index";

export const PLANT_NAMES: readonly string[] = PLANT_WORDS.map(
  (word) => `${word[0]!.toUpperCase()}${word.slice(1)}`,
);

type NameAt = (index: number) => string | null;

const fnv1a = (text: string): number => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
};

const firstFree = (
  count: number,
  from: number,
  nameAt: NameAt,
  taken: (name: string) => boolean,
): string | null => {
  for (let step = 0; step < count; step++) {
    const name = nameAt((from + step) % count);
    if (name !== null && !taken(name)) return name;
  }
  return null;
};

const pairAt =
  (words: readonly string[]) =>
  (index: number): string | null => {
    const first = words[Math.floor(index / words.length)]!;
    const second = words[index % words.length]!;
    return first === second ? null : `${first} ${second}`;
  };

const lapped =
  (words: readonly string[], lap: number): NameAt =>
  (index) => {
    const pair = pairAt(words)(index);
    return pair === null || lap === 1 ? pair : `${pair} ${lap}`;
  };

export const nameOf = (
  id: string,
  words: readonly string[],
  taken: (name: string) => boolean,
): string => {
  const hash = fnv1a(id);
  const single = firstFree(
    words.length,
    hash % words.length,
    (index) => words[index]!,
    taken,
  );
  if (single !== null) return single;
  const pairs = words.length * words.length;
  for (let lap = 1; ; lap++) {
    const pair = firstFree(pairs, hash % pairs, lapped(words, lap), taken);
    if (pair !== null) return pair;
  }
};
