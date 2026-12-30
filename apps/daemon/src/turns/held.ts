import {
  decodeWith,
  filledSince,
  isRecord,
  eitherShape,
  shaped,
  mailAbout,
  seenFields,
  flag,
  goes,
  hand,
  keptFile,
  letterFromCodec,
  list,
  nullable,
  pressed,
  SayId,
  struct,
  text,
  words,
  whole,
  type SaidFrom,
  type Decoder,
  type LetterFrom,
} from "../../../../packages/protocol/src/index";
import { FileError, type Files } from "../../../../packages/world/src/index";
import { NO_NOTICE, notice, type Notice } from "./hand-off";
import type { Delivery, LetterRow } from "./index";

export type PutBack = {
  readonly words: Delivery;
  readonly fyis: readonly Delivery[];
  readonly notice: Notice;
};

export type Unseen = {
  readonly words: readonly Delivery[];
  readonly fyis: readonly Delivery[];
  readonly notice: Notice;
};

export type Reading = { readonly id: SayId; readonly from: LetterFrom };

export type Held = {
  readonly stopped: boolean;
  readonly words: readonly Delivery[];
  readonly notice: Notice;
  readonly keep: string | null;
  readonly fyis: readonly Delivery[];
  readonly putBack: PutBack | null;
  readonly reading: readonly Reading[];
  readonly unseen: Unseen | null;
};

export const NOTHING_HELD: Held = {
  stopped: false,
  words: [],
  notice: NO_NOTICE,
  keep: null,
  fyis: [],
  putBack: null,
  reading: [],
  unseen: null,
};

const letterRow = struct<LetterRow>({ words: text, about: mailAbout });

const fields = {
  reminder: nullable(whole),
  by: hand,
  words: text,
  kind: words<Delivery["kind"]>(["words", "mail", "wake", "fyi"]),
  id: nullable(SayId),
  goes,
  files: list(keptFile),
  pointed: list(text),
  letter: nullable(letterRow),
  pressed: nullable(pressed),
  from: words<SaidFrom>(["here", "linked", "unknown"]),
  seen: nullable(struct(seenFields)),
};
const original = filledSince(
  { pressed: null, from: "unknown", pointed: [], seen: null, reminder: null },
  struct<Omit<Delivery, "budgetRefusals">>(fields),
);
const retry = struct<Delivery>({ ...fields, budgetRefusals: whole });
const delivery: Decoder<Delivery> = shaped(
  eitherShape([original, retry]),
  (value, where, refuse) =>
    (isRecord(value) && "budgetRefusals" in value ? retry : original).decode(
      value,
      where,
      refuse,
    ),
);

const putBack = struct<PutBack>({
  words: delivery,
  fyis: list(delivery),
  notice,
});

const unseen = struct<Unseen>({
  words: list(delivery),
  fyis: list(delivery),
  notice,
});

const heldNow = struct<Held>({
  stopped: flag,
  words: list(delivery),
  notice,
  keep: nullable(text),
  fyis: list(delivery),
  putBack: nullable(putBack),
  reading: list(struct<Reading>({ id: SayId, from: letterFromCodec })),
  unseen: nullable(unseen),
});

const ADDED_SINCE_FIRST: Pick<
  Held,
  "keep" | "fyis" | "putBack" | "reading" | "unseen"
> = {
  keep: null,
  fyis: [],
  putBack: null,
  reading: [],
  unseen: null,
};

const held: Decoder<Held> = filledSince(ADDED_SINCE_FIRST, heldNow);

export const HELD_FILE = "held.json";

export type ReadHeld =
  | { readonly kind: "read"; readonly held: Held }
  | { readonly kind: "unreadable"; readonly why: string };

export const heldText = ({ reading, unseen, ...kept }: Held): string =>
  JSON.stringify({
    ...kept,
    ...(reading.length === 0 ? {} : { reading }),
    ...(unseen === null ? {} : { unseen }),
  });

export const heldIn = (bytes: Uint8Array): ReadHeld => {
  try {
    const read = decodeWith(held, JSON.parse(new TextDecoder().decode(bytes)));
    return read.kind === "decoded"
      ? { kind: "read", held: read.value }
      : { kind: "unreadable", why: read.why };
  } catch (error) {
    if (error instanceof SyntaxError)
      return { kind: "unreadable", why: error.message };
    throw error;
  }
};

export const readHeld = async (
  files: Files,
  path: string,
): Promise<ReadHeld> => {
  try {
    return heldIn(await files.read(path));
  } catch (error) {
    if (error instanceof FileError && error.kind === "missing")
      return { kind: "read", held: NOTHING_HELD };
    throw error;
  }
};

export const writeHeld = (
  files: Files,
  path: string,
  kept: Held,
): Promise<void> =>
  files.writePrivate(path, new TextEncoder().encode(heldText(kept)));
