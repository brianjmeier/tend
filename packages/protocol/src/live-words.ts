import {
  filledSince,
  json,
  list,
  nullable,
  struct,
  text,
  union,
  words,
  type Json,
} from "./decode";
import { TendyId } from "./ids";
import { ROW_TONES, type RowTone } from "./readings";

export type Chip = { readonly words: string; readonly tone: RowTone };

export type LiveWord = {
  readonly chip: Chip;
  readonly card: string;
  readonly url: string | null;
};

export type FoundWord = LiveWord & { readonly said: string };

export type WordsAsked = {
  readonly garden: TendyId;
  readonly texts: readonly string[];
};

export type WordsFound = {
  readonly found: readonly FoundWord[];
  readonly plain: readonly string[];
};

const chip = struct<Chip>({ words: text, tone: words(ROW_TONES) });

export const liveWord = filledSince(
  { url: null },
  struct<LiveWord>({ chip, card: text, url: nullable(text) }),
);

export const wordsAsked = struct<WordsAsked>({
  garden: TendyId,
  texts: list(text),
});

export const wordsFound = struct<WordsFound>({
  found: list(
    struct<FoundWord>({ said: text, chip, card: text, url: nullable(text) }),
  ),
  plain: list(text),
});

type CardFields = {
  readonly provider: string;
  readonly reference: string;
  readonly url: string;
  readonly title: string;
  readonly subtitle: string;
  readonly status: Chip;
  readonly card: string;
};

type Intent = {
  readonly label: string;
  readonly confirm: string;
  readonly prompt: string | null;
};
export type WordCall = { readonly tool: string; readonly input: Json };
export type WordAction = Intent & {
  readonly call: WordCall;
  readonly then: readonly WordCall[];
  readonly by: TendyId | null;
};
export type WordDetail = CardFields & {
  readonly revision: string;
  readonly actions: readonly WordAction[];
};

export type WordButton = Intent & { readonly id: string };
export type WordCard = CardFields & { readonly actions: readonly WordButton[] };
export type WordOpened =
  | { readonly kind: "card"; readonly detail: WordCard }
  | { readonly kind: "original" }
  | { readonly kind: "plain" }
  | { readonly kind: "failed"; readonly why: string };
export type WordAsked = { readonly garden: TendyId; readonly said: string };
export type WordPressed = WordAsked & {
  readonly id: string;
  readonly body: string | null;
};

const fields = {
  provider: text,
  reference: text,
  url: text,
  title: text,
  subtitle: text,
  status: chip,
  card: text,
};
const intent = { label: text, confirm: text, prompt: nullable(text) };
const call = struct<WordCall>({ tool: text, input: json });
export const wordDetail = struct<WordDetail>({
  ...fields,
  revision: text,
  actions: list(
    filledSince(
      { then: [], by: null },
      struct<WordAction>({
        ...intent,
        call,
        then: list(call),
        by: nullable(TendyId),
      }),
    ),
  ),
});
const wordCard = struct<WordCard>({
  ...fields,
  actions: list(struct<WordButton>({ ...intent, id: text })),
});
export const wordOpened = union<WordOpened>({
  card: { detail: wordCard },
  original: {},
  plain: {},
  failed: { why: text },
});
export const wordAsked = struct<WordAsked>({ garden: TendyId, said: text });
export const wordPressed = struct<WordPressed>({
  garden: TendyId,
  said: text,
  id: text,
  body: nullable(text),
});
export const WORD_BODY_LIMIT = 10_000;
