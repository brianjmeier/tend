import {
  linesChanged,
  type Cut,
  type Edits,
  type FileEdit,
  type Json,
} from "../../../../packages/protocol/src/index";

export const KEPT_BYTES = 8 * 1024;
export const KEPT_HEAD_BYTES = 4 * 1024;

export const WHOLE_BYTES = 16 * 1024 * 1024;

const MIB = 1024 * 1024;

const TRIM_STRING = 512;
const TRIM_DEPTH = 4;
const TRIM_ITEMS = 32;
const TRIM_KEYS = 64;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");

const linesIn = (text: string): number =>
  text === "" ? 0 : text.split("\n").length;

export type Kept = {
  readonly text: string;
  readonly cut: Cut;
  readonly whole: string | null;
};

const lostWords = (bytes: number): string =>
  `it was ${Math.floor(bytes / MIB)} MiB and more, past the ${WHOLE_BYTES / MIB} MiB Tend keeps of one text, so the rest was not kept`;

export const kept = (text: string): Kept => {
  const bytes = encoder.encode(text);
  if (bytes.length <= KEPT_BYTES)
    return { text, cut: { kind: "whole" }, whole: null };
  const keeps = bytes.length <= WHOLE_BYTES;
  const head = decoder
    .decode(bytes.subarray(0, KEPT_HEAD_BYTES))
    .replace(/�+$/u, "");
  const lastLine = head.lastIndexOf("\n");
  const made = lastLine > head.length * 0.6 ? head.slice(0, lastLine) : head;
  return {
    text: made,
    cut: {
      kind: "cut",
      bytes: bytes.length - encoder.encode(made).length,
      lines: Math.max(0, linesIn(text) - linesIn(made)),
      rest: keeps
        ? { kind: "kept", bytes: bytes.length }
        : { kind: "lost", why: lostWords(bytes.length) },
    },
    whole: keeps ? text : null,
  };
};

const trimmedAt = (value: Json, depth: number): Json => {
  if (typeof value === "string")
    return value.length > TRIM_STRING
      ? `${value.slice(0, TRIM_STRING)}…`
      : value;
  if (value === null || typeof value !== "object") return value;
  if (depth >= TRIM_DEPTH) return "…";
  if (Array.isArray(value))
    return value
      .slice(0, TRIM_ITEMS)
      .map((entry) => trimmedAt(entry, depth + 1));
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, TRIM_KEYS)
      .map(([key, held]) => [key, trimmedAt(held, depth + 1)]),
  );
};

export const trimmed = (value: Json): Json => trimmedAt(value, 0);

export type KeptEdits = {
  readonly edits: Edits;
  readonly whole: string | null;
};

const bytesIn = (text: string): number => encoder.encode(text).length;

const headOf = (diff: string, room: number): string => {
  const lines = diff.split("\n");
  const taken: string[] = [];
  let left = room;
  for (const line of lines) {
    const size = bytesIn(line) + 1;
    if (size > left) break;
    taken.push(line);
    left -= size;
  }
  return taken.join("\n");
};

export const keptEdits = (files: readonly FileEdit[]): KeptEdits => {
  const total = files.reduce((sum, file) => sum + bytesIn(file.diff), 0);
  const changed = linesChanged(files);
  if (total <= KEPT_BYTES)
    return {
      edits: { files, cut: { kind: "whole" }, ...changed },
      whole: null,
    };
  const shown: FileEdit[] = [];
  let room = KEPT_HEAD_BYTES;
  for (const file of files) {
    const head = headOf(file.diff, room);
    if (head !== "") shown.push({ ...file, diff: head });
    if (head !== file.diff) break;
    room -= bytesIn(head) + 1;
  }
  const text = JSON.stringify(files);
  const keeps = bytesIn(text) <= WHOLE_BYTES;
  const shownBytes = shown.reduce((sum, file) => sum + bytesIn(file.diff), 0);
  const lines = (diffs: readonly FileEdit[]): number =>
    diffs.reduce((sum, file) => sum + linesIn(file.diff), 0);
  return {
    edits: {
      files: shown,
      cut: {
        kind: "cut",
        bytes: total - shownBytes,
        lines: Math.max(0, lines(files) - lines(shown)),
        rest: keeps
          ? { kind: "kept", bytes: bytesIn(text) }
          : { kind: "lost", why: lostWords(total) },
      },
      ...changed,
    },
    whole: keeps ? text : null,
  };
};
