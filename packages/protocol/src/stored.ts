import { type AskVersion, type Call, type Question, questionsOf } from "./ask";
import type { CallId } from "./ids";
import { message, variants, type MessageOf } from "./message";
import {
  sameJson,
  isRecord,
  json,
  list,
  nullable,
  struct,
  text,
  type Json,
} from "./decode";

/** The app's unfinished choices belong to the open question, never its answer history. */
export const CHOICE_PREFIX = "board-picks.";
export const choiceKey = (ask: CallId): string => CHOICE_PREFIX + ask;
export const choiceRevision = (
  version: number,
  group?: readonly AskVersion[],
): number | string =>
  group === undefined
    ? version
    : JSON.stringify(group.map(({ ask, version }) => ({ ask, version })));

type Prompt = Pick<Question, "several" | "ownWords" | "settings"> & {
  readonly options: readonly unknown[];
};
// A toolkit action looks like a one-click question on the wire. Only
// decisions with a separate Answer step on every screen can share picks.
export const canKeepChoices = (
  call: Call,
  map?: readonly Question[],
): boolean => {
  const questions = map ?? questionsOf(call);
  return (
    call.askedBy === "tendy" &&
    call.wants.kind === "answer" &&
    (map !== undefined ||
      (call.map === undefined &&
        (questions.length > 1 || questions[0]?.several === true))) &&
    questions.every(
      (q) =>
        q.ownWords !== "masked" &&
        q.settings === null &&
        !q.options.some((o) => o.whenLeft),
    ) &&
    questions.some((q) => q.options.length > 0)
  );
};

export const validChoices = (
  questions: readonly Prompt[],
  picks: unknown,
): picks is readonly (readonly number[])[] =>
  Array.isArray(picks) &&
  picks.length === questions.length &&
  questions.every((q, i) => {
    const selected: unknown = picks[i];
    return (
      Array.isArray(selected) &&
      (q.several || selected.length <= 1) &&
      selected.length <= q.options.length &&
      new Set(selected).size === selected.length &&
      selected.every(
        (n) => Number.isSafeInteger(n) && n >= 0 && n < q.options.length,
      )
    );
  });

export const STORED_NAME_BYTES = 200;

export const STORED_FOLLOWER_BYTES = STORED_NAME_BYTES;

export const STORED_FACT_BYTES = 16 * 1024;

export const STORED_FACTS = 256;

export const STORED_FOLLOWS = 64;

export const STORED_WAIT_MS = 25_000;

export type StoredOf = { readonly key: string };

export const storedOf = struct<StoredOf>({ key: text });

export type StoredWrite = { readonly key: string; readonly value: Json | null };

export const storedWrite = struct<StoredWrite>({
  key: text,
  value: nullable(json),
});

export type Heard = MessageOf<typeof heard>;
export const heard = variants({
  heard: { value: nullable(json) },
  nothing: {},
});

export type StoredHeld = { readonly key: string; readonly heard: Heard };

export type StoredNext = MessageOf<typeof storedNext>;
export const storedNext = message({
  follower: text,
  held: list(struct<StoredHeld>({ key: text, heard })),
});

export type StoredFact = { readonly value: Json | null };

export const storedFact = struct<StoredFact>({ value: nullable(json) });

export type StoredChange = MessageOf<typeof storedChange>;
export const storedChange = variants({
  changed: { key: text, value: nullable(json) },
  unchanged: {},
  replaced: {},
});

// Another screen can confirm the very same picks, or a receipt can be lost.
// Only a change needs to prove that it started from the current draft.
export const basedOnChoices = (
  current: Json | null,
  value: Json,
  previous: Json | undefined,
): boolean =>
  current === null
    ? previous === undefined
    : sameJson(current, value) ||
      (isRecord(value) &&
        isRecord(current) &&
        current.revision === value.revision &&
        current.picks !== undefined &&
        previous !== undefined &&
        sameJson(previous, current.picks));
