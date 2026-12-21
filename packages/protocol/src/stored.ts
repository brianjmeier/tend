import { message, variants, type MessageOf } from "./message";
import { json, list, nullable, struct, text, type Json } from "./decode";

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
