import { json, list, nullable, struct, text, union, type Json } from "./decode";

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

export type Heard =
  | { readonly kind: "heard"; readonly value: Json | null }
  | { readonly kind: "nothing" };

export const heard = union<Heard>({
  heard: { value: nullable(json) },
  nothing: {},
});

export type StoredHeld = { readonly key: string; readonly heard: Heard };

export type StoredNext = {
  readonly follower: string;
  readonly held: readonly StoredHeld[];
};

export const storedNext = struct<StoredNext>({
  follower: text,
  held: list(struct<StoredHeld>({ key: text, heard })),
});

export type StoredFact = { readonly value: Json | null };

export const storedFact = struct<StoredFact>({ value: nullable(json) });

export type StoredChange =
  | {
      readonly kind: "changed";
      readonly key: string;
      readonly value: Json | null;
    }
  | { readonly kind: "unchanged" }
  | { readonly kind: "replaced" };

export const storedChange = union<StoredChange>({
  changed: { key: text, value: nullable(json) },
  unchanged: {},
  replaced: {},
});
