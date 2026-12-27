import {
  TERMINAL_CHUNK_BYTES,
  TERMINAL_OUTPUT_BOUND,
} from "../../../../packages/protocol/src/index";

/** What a program printed and its viewer has not read yet, never more than the newest TERMINAL_OUTPUT_BOUND of it. */
export type Backlog = {
  add(bytes: Uint8Array): void;
  isEmpty(): boolean;
  /** Empties it. Where older output was dropped, the first chunk says so. */
  take(): readonly Uint8Array[];
};

const ESC = 0x1b;
const LINE_FEED = 0x0a;

const MODE = /\x1b\[\?([0-9;]{1,64})([hl])/g;
const UNFINISHED_MODE = /\x1b(?:\[(?:\?[0-9;]{0,64})?)?$/;

const CURSOR_KEYS = 1;
const WRAPS = 7;
const SHOWS_CURSOR = 25;
const FULL_SCREENS = [47, 1047, 1049];
const MOUSE = [9, 1000, 1002, 1003, 1004, 1005, 1006, 1015, 1016];
const BRACKETED_PASTE = 2004;
const DRAWS_AT_ONCE = 2026;
/**
 * A program sets these once and counts on them until it unsets them, so they are set again after a skip.
 * Until the program draws again, a skip can leave wrong the scroll region, insert and origin mode,
 * line-drawing letters and an open link, and after a skipped full reset the alternate screen and mouse reporting.
 */
const LASTING = new Set([
  CURSOR_KEYS,
  WRAPS,
  SHOWS_CURSOR,
  ...FULL_SCREENS,
  ...MOUSE,
  BRACKETED_PASTE,
  DRAWS_AT_ONCE,
]);

/** Ends a sequence that was cut in the middle, then goes back to plain letters. */
const PLAIN_AGAIN = "\x18\x1b(B\x1b[m";

const skippedWords = (bytes: number): string =>
  `[Tend skipped ${Math.ceil(bytes / 1024).toLocaleString("en-US")} KB of output here, which came faster than this screen could show it.]`;

type Dropped = {
  readonly hear: (bytes: Uint8Array) => void;
  readonly words: () => Uint8Array;
};

const droppedOutput = (): Dropped => {
  const modes = new Map<number, string>();
  let bytesGone = 0;
  let unfinished = "";
  return {
    hear: (bytes) => {
      bytesGone += bytes.length;
      if (unfinished === "" && !bytes.includes(ESC)) return;
      const said = unfinished + Buffer.from(bytes).toString("latin1");
      for (const [, numbers, turned] of said.matchAll(MODE))
        for (const mode of numbers!.split(";").map(Number))
          if (LASTING.has(mode)) {
            modes.delete(mode);
            modes.set(mode, turned!);
          }
      unfinished = UNFINISHED_MODE.exec(said)?.[0] ?? "";
    },
    words: () =>
      new TextEncoder().encode(
        [
          PLAIN_AGAIN,
          ...[...modes].map(([mode, turned]) => `\x1b[?${mode}${turned}`),
          `\r\n${skippedWords(bytesGone)}\r\n`,
        ].join(""),
      ),
  };
};

/** The first place that starts no letter, sequence or line in its middle, or as near to that as there is. */
const cleanStart = (bytes: Uint8Array): number => {
  const line = bytes.indexOf(LINE_FEED);
  if (line !== -1) return line + 1;
  const sequence = bytes.indexOf(ESC);
  if (sequence !== -1) return sequence;
  const letter = bytes.findIndex((byte) => (byte & 0xc0) !== 0x80);
  return letter === -1 ? bytes.length : letter;
};

const joined = (one: Uint8Array, other: Uint8Array): Uint8Array => {
  const both = new Uint8Array(one.length + other.length);
  both.set(one);
  both.set(other, one.length);
  return both;
};

export const backlog = (): Backlog => {
  let chunks: Uint8Array[] = [];
  let size = 0;
  let dropped: Dropped | null = null;

  const keep = (piece: Uint8Array): void => {
    const last = chunks.at(-1);
    if (
      last !== undefined &&
      last.length + piece.length <= TERMINAL_CHUNK_BYTES
    )
      chunks[chunks.length - 1] = joined(last, piece);
    else chunks.push(piece);
    size += piece.length;
    while (size > TERMINAL_OUTPUT_BOUND) {
      const oldest = chunks.shift()!;
      size -= oldest.length;
      dropped ??= droppedOutput();
      dropped.hear(oldest);
    }
  };

  return {
    add: (bytes) => {
      for (let at = 0; at < bytes.length; at += TERMINAL_CHUNK_BYTES)
        keep(bytes.slice(at, at + TERMINAL_CHUNK_BYTES));
    },
    isEmpty: () => chunks.length === 0,
    take: () => {
      const [taken, gone] = [chunks, dropped];
      chunks = [];
      size = 0;
      dropped = null;
      const [oldest, ...newer] = taken;
      if (gone === null || oldest === undefined) return taken;
      const start = cleanStart(oldest);
      gone.hear(oldest.subarray(0, start));
      const rest = oldest.subarray(start);
      return [gone.words(), ...(rest.length === 0 ? [] : [rest]), ...newer];
    },
  };
};
