import { z } from "zod/v4";

import { linksByName, NAME_WORDS, STATE_WORDS } from "../../protocol/src/index";

import { TONES } from "./parts/badge/badge";

export type Tone = (typeof TONES)[number];

export type Read<T> =
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "wrong"; readonly reasons: readonly string[] };

export const read = <T>(value: T): Read<T> => ({ kind: "read", value });

export const wrong = <T>(...reasons: readonly string[]): Read<T> => ({
  kind: "wrong",
  reasons,
});

export const reasonsIn = <T>(given: Read<T>): readonly string[] =>
  given.kind === "wrong" ? given.reasons : [];

export const all = <T>(each: readonly Read<T>[]): Read<readonly T[]> => {
  const reasons = each.flatMap(reasonsIn);
  return reasons.length > 0
    ? wrong(...reasons)
    : read(each.flatMap((one) => (one.kind === "read" ? [one.value] : [])));
};

export const wordsIn = (said: string): number =>
  said.split(/\s+/).filter((word) => word.length > 0).length;

export const isWords = (value: unknown): value is string =>
  typeof value === "string";

const longestIn = (said: string): number =>
  Math.max(0, ...said.split(/\s+/).map((word) => word.length));

export const longWordIn = (said: string, subject: string): readonly string[] =>
  longestIn(said) > WORD_CHARS
    ? [
        `a word is at most ${WORD_CHARS} characters, and ${subject} one of ${longestIn(said)}: say it in shorter words`,
      ]
    : [];

const ADDRESS = /(?<![A-Za-z0-9@._\-/])https?:\/\/[^\s<>"'`*{}|\\^]+/gi;

export const longWordBesideLinks = (
  said: string,
  subject: string,
): readonly string[] =>
  longWordIn(linksByName(said).replace(ADDRESS, ""), subject);

export const nameWrong = (said: string, what: string): readonly string[] => {
  if (wordsIn(said) > NAME_WORDS)
    return [
      `${what} is at most ${NAME_WORDS} words, and ${quoted(said)} holds ${wordsIn(said)}`,
    ];
  return longWordIn(said, `${what} has`);
};

export const isOneOf = <T extends string>(
  words: readonly T[],
  value: unknown,
): value is T => (words as readonly unknown[]).includes(value);

export const isTone = (value: unknown): value is Tone => isOneOf(TONES, value);

export const TONE_NAMES = `${TONES.slice(0, -1).join(", ")} or ${TONES.at(-1)}`;

export const quoted = (said: string): string => JSON.stringify(said);

export const THIS_ONE_IS = ", and this one is ";

export const thisOneIs = (rule: string, value: unknown): string =>
  `${rule}${THIS_ONE_IS}${JSON.stringify(value)}`;

const givenWrong = <T>(
  reader: (value: unknown) => Read<T>,
  shown: string,
  value: unknown,
): readonly string[] =>
  isWords(value)
    ? [
        `is words alone, ${quoted(value)}, and is written as a list in brackets, as ${shown}`,
      ]
    : reasonsIn(reader(value));

export const given = <T>(reader: (value: unknown) => Read<T>, shown: string) =>
  z.any().superRefine((value, context) => {
    givenWrong(reader, shown, value).forEach((message) =>
      context.addIssue({ code: "custom", message }),
    );
  });

export { NAME_WORDS, STATE_WORDS };

export const WORD_CHARS = 40;

export type State = { readonly words: string; readonly tone: Tone };

const STATE_SHOWN = '["merged", "good"]';

export const statedOf = (
  said: string,
  tone: Tone,
  of: string,
  longer: string,
): Read<State> => {
  if (said.trim() === "")
    return wrong(
      `the state ${of} is a tone with no words: a tone stands only beside its state in words, as ${STATE_SHOWN}`,
    );
  if (wordsIn(said) > STATE_WORDS)
    return wrong(
      `a state is at most ${STATE_WORDS} words, as "waits on you", and the state ${of} holds ${wordsIn(said)}: put longer words in ${longer}`,
    );
  const long = longWordIn(said, `the state ${of} has`);
  return long.length > 0 ? wrong(...long) : read({ words: said, tone });
};

export const isToned = (value: unknown): value is readonly [string, Tone] =>
  Array.isArray(value) &&
  value.length === 2 &&
  isWords(value[0]) &&
  isTone(value[1]);
