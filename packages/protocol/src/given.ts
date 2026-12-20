import {
  at,
  isRecord,
  list,
  nullable,
  refined,
  shaped,
  struct,
  text,
  union,
  whole,
  type At,
} from "./decode";
import { TendyId } from "./ids";

export const GIVE_MOST_BYTES = 1024 * 1024 * 1024;

export const GIVE_LABEL_MOST = 200;

export const GIVEN_WAIT_MOST_MS = 30_000;

export const GIVE_CALL = "files.give";

const GIVE_ID = /^[A-Za-z0-9-]{1,64}$/;

export const isGiveId = (id: string): boolean => GIVE_ID.test(id);

const giveId = refined(text, (id) =>
  isGiveId(id) ? null : "a given file's id is 1 to 64 letters, digits or '-'",
);

export type GiveReceipt = {
  readonly id: string;
  readonly name: string;
  readonly bytes: number;
};

export type Given = {
  readonly id: string;
  readonly name: string;
  readonly bytes: number;
  readonly tendy: TendyId;
  readonly named: string;
  readonly label: string | null;
  readonly at: At;
};

export const given = struct<Given>({
  id: giveId,
  name: text,
  bytes: whole,
  tendy: TendyId,
  named: text,
  label: nullable(text),
  at,
});

export type GivenListing = {
  readonly revision: number;
  readonly files: readonly Given[];
};

export const givenListing = struct<GivenListing>({
  revision: whole,
  files: list(given),
});

export type GivenAfter = {
  readonly machine: string;
  readonly after: number;
  readonly waitMs: number;
};

export const givenAfter = struct<GivenAfter>({
  machine: text,
  after: shaped("revision or -1", (value, where, refuse) =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= -1
      ? value
      : refuse(`${where}: a revision, -1 or above`),
  ),
  waitMs: whole,
});

export type GivenRead = {
  readonly machine: string;
  readonly id: string;
  readonly offset: number;
  readonly length: number;
};

export const givenRead = struct<GivenRead>({
  machine: text,
  id: giveId,
  offset: whole,
  length: whole,
});

export type GivenPiece = { readonly data: string };

export const givenPiece = struct<GivenPiece>({ data: text });

type Common = {
  readonly id: string;
  readonly give: string;
  readonly machine: string;
  readonly tendy: TendyId;
  readonly named: string;
  readonly name: string;
  readonly label: string | null;
  readonly bytes: number;
  readonly at: At;
};

export type Download =
  | (Common & { readonly kind: "downloading"; readonly doneBytes: number })
  | (Common & { readonly kind: "done"; readonly path: string })
  | (Common & { readonly kind: "failed"; readonly cause: string });

const common = {
  id: text,
  give: giveId,
  machine: text,
  tendy: TendyId,
  named: text,
  name: text,
  label: nullable(text),
  bytes: whole,
  at,
};

export const download = union<Download>({
  downloading: { ...common, doneBytes: whole },
  done: { ...common, path: text },
  failed: { ...common, cause: text },
});

export type DownloadOf = { readonly id: string };

export const downloadOf = struct<DownloadOf>({ id: text });

const MOST_DEPTH = 6;

const parsed = (words: string): unknown => {
  try {
    return JSON.parse(words);
  } catch {
    return null;
  }
};

const dug = (value: unknown, depth: number): GiveReceipt | null => {
  if (depth > MOST_DEPTH) return null;
  if (typeof value === "string") return dug(parsed(value), depth + 1);
  if (Array.isArray(value))
    return (
      value.map((one) => dug(one, depth + 1)).find((one) => one !== null) ??
      null
    );
  if (!isRecord(value)) return null;
  const keys = Object.keys(value).sort().join(",");
  if (
    keys === "bytes,id,name" &&
    typeof value.id === "string" &&
    isGiveId(value.id) &&
    typeof value.name === "string" &&
    typeof value.bytes === "number" &&
    Number.isSafeInteger(value.bytes) &&
    value.bytes >= 0
  ) {
    return { id: value.id, name: value.name, bytes: value.bytes };
  }
  return (
    [
      value.done,
      value.structuredContent,
      value.content,
      value.text,
      value.details,
    ]
      .map((one) => (one === undefined ? null : dug(one, depth + 1)))
      .find((one) => one !== null) ?? null
  );
};

export const receiptIn = (output: string): GiveReceipt | null => dug(output, 0);
