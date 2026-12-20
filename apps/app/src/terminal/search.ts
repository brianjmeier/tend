import type { IBuffer, IBufferLine, Terminal } from "@xterm/xterm";

export type TerminalMatch = {
  readonly row: number;
  readonly col: number;
  readonly length: number;
};

const MAX_MATCHES = 5_000;

type SearchedBuffer = Pick<IBuffer, "length"> & {
  getLine(row: number): Pick<IBufferLine, "translateToString"> | undefined;
};

export const findBufferMatches = (
  buffer: SearchedBuffer,
  query: string,
  caseSensitive: boolean,
): readonly TerminalMatch[] => {
  if (query.length === 0) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches: TerminalMatch[] = [];
  for (
    let row = 0;
    row < buffer.length && matches.length < MAX_MATCHES;
    row += 1
  ) {
    const line = buffer.getLine(row);
    if (line !== undefined) {
      const raw = line.translateToString(true);
      if (raw.length >= needle.length) {
        const haystack = caseSensitive ? raw : raw.toLowerCase();
        let at = haystack.indexOf(needle);
        while (at !== -1 && matches.length < MAX_MATCHES) {
          matches.push({ row, col: at, length: needle.length });
          at = haystack.indexOf(needle, at + needle.length);
        }
      }
    }
  }
  return matches;
};

export const selectTerminalMatch = (
  terminal: Terminal,
  match: TerminalMatch,
): void => {
  terminal.select(match.col, match.row, match.length);
  const target = Math.max(0, match.row - Math.floor(terminal.rows / 3));
  terminal.scrollToLine(target);
};
