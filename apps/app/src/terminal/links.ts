import type {
  IBufferLine,
  ILink,
  ILinkHandler,
  ILinkProvider,
  Terminal,
} from "@xterm/xterm";

import { fileOf, type FileLink } from "../transcript/markdown-links";

export type TerminalLinkTarget =
  | { readonly kind: "web"; readonly href: string; readonly label: string }
  | { readonly kind: "file"; readonly file: FileLink; readonly label: string };

export type FoundTerminalLink = {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly target: TerminalLinkTarget;
};

export type TerminalLinkActions = {
  readonly open: (target: TerminalLinkTarget) => void;
  readonly hover: (target: TerminalLinkTarget | null) => void;
};

const LINK_BOUND = 8 * 1024;

const CONTROL_OR_SPACE = /[\s\u0000-\u001f\u007f]/;

const TRAILING_PROSE = ".,;:!?'\"’”…";

const MATCHING_OPENERS: Readonly<Record<string, string>> = {
  ")": "(",
  "]": "[",
  "}": "{",
};

const countChar = (text: string, needle: string): number => {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === needle) count += 1;
  }
  return count;
};

const trimLinkEnd = (raw: string): string => {
  let end = raw.length;
  let trimming = true;
  while (end > 0 && trimming) {
    const ch = raw[end - 1]!;
    const opener = MATCHING_OPENERS[ch];
    if (TRAILING_PROSE.includes(ch)) end -= 1;
    else if (
      opener !== undefined &&
      countChar(raw.slice(0, end), ch) > countChar(raw.slice(0, end), opener)
    )
      end -= 1;
    else trimming = false;
  }
  return raw.slice(0, end);
};

export const parseTerminalUri = (uri: string): TerminalLinkTarget | null => {
  if (uri.length === 0 || uri.length > LINK_BOUND || CONTROL_OR_SPACE.test(uri))
    return null;
  if (/^file:/i.test(uri)) {
    const file = fileOf(uri);
    return file === null ? null : { kind: "file", file, label: file.path };
  }
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return null;
  }
  if (url.protocol === "http:" || url.protocol === "https:") {
    return url.hostname === ""
      ? null
      : { kind: "web", href: url.href, label: uri };
  }
  if (url.protocol === "mailto:") {
    return uri.slice("mailto:".length).length > 0
      ? { kind: "web", href: uri, label: uri }
      : null;
  }
  return null;
};

const TOKEN_PATTERN = new RegExp(
  [
    "https?:\\/\\/[^\\s<>\"'`*{}|\\\\^]{1,2000}",
    "file:\\/\\/[^\\s<>\"'`*{}|\\\\^]{1,2000}",
    "mailto:[A-Za-z0-9._%+\\-]+@[A-Za-z0-9.\\-]+\\.[A-Za-z]{2,}",
    "(?:localhost|127\\.0\\.0\\.1):\\d{1,5}(?:\\/[^\\s<>\"'`*{}|\\\\^]{0,2000})?",
    "(?:\\/(?:Users|home|tmp|var|etc|opt|mnt|Volumes|private|root|usr|bin|sbin|lib|lib64|srv|workspace|workspaces)\\/[^\\s<>\"'`*{}|\\\\^]{1,500})",
  ].join("|"),
  "g",
);

const JOINER_BEFORE = /[A-Za-z0-9@._\-/]/;

const startsClean = (text: string, index: number, match: string): boolean => {
  if (index === 0) return true;
  const before = text[index - 1]!;
  if (match.startsWith("/") && before === ":") return false;
  return !JOINER_BEFORE.test(before);
};

const resolveToken = (token: string): TerminalLinkTarget | null => {
  if (/^(?:https?|file|mailto):/i.test(token)) return parseTerminalUri(token);
  if (/^(?:localhost|127\.0\.0\.1):/i.test(token))
    return parseTerminalUri(`http://${token}`);
  if (token.startsWith("/")) {
    const file = fileOf(token);
    return file === null ? null : { kind: "file", file, label: token };
  }
  return null;
};

export const findTerminalLinks = (
  text: string,
): readonly FoundTerminalLink[] => {
  const found: FoundTerminalLink[] = [];
  TOKEN_PATTERN.lastIndex = 0;
  let match = TOKEN_PATTERN.exec(text);
  while (match !== null) {
    const index = match.index;
    const raw = match[0];
    if (startsClean(text, index, raw)) {
      const trimmed = trimLinkEnd(raw);
      const target = resolveToken(trimmed);
      if (target !== null) {
        found.push({
          start: index,
          end: index + trimmed.length,
          text: trimmed,
          target,
        });
      }
    }
    match = TOKEN_PATTERN.exec(text);
  }
  return found;
};

type WrappedSpan = {
  readonly text: string;
  readonly startRow: number;
  readonly rowOffsets: readonly {
    readonly row: number;
    readonly startChar: number;
    readonly endChar: number;
    readonly cols: readonly number[];
  }[];
};

const lineWithCols = (
  line: IBufferLine,
  trimEnd: boolean,
): { readonly text: string; readonly cols: readonly number[] } => {
  const cols: number[] = [];
  let text = "";
  const length = line.length;
  const cell = line.getCell(0);
  for (let col = 0; col < length; col += 1) {
    const current = line.getCell(col, cell);
    if (current !== undefined && current.getWidth() !== 0) {
      const chars = current.getChars() || " ";
      text += chars;
      for (let i = 0; i < chars.length; i += 1) cols.push(col + 1);
    }
  }
  return { text: trimEnd ? text.trimEnd() : text, cols };
};

const wrappedSpanAt = (
  terminal: Terminal,
  bufferLineNumber: number,
): WrappedSpan | null => {
  const buffer = terminal.buffer.active;
  let first = bufferLineNumber - 1;
  if (first < 0 || first >= buffer.length) return null;
  while (first > 0 && buffer.getLine(first)?.isWrapped === true) first -= 1;
  let last = first;
  while (
    last + 1 < buffer.length &&
    buffer.getLine(last + 1)?.isWrapped === true
  )
    last += 1;
  let text = "";
  const rowOffsets: {
    readonly row: number;
    readonly startChar: number;
    readonly endChar: number;
    readonly cols: readonly number[];
  }[] = [];
  for (let row = first; row <= last; row += 1) {
    const line = buffer.getLine(row);
    if (line !== undefined) {
      const piece = lineWithCols(line, row === last);
      const startChar = text.length;
      text += piece.text;
      rowOffsets.push({
        row: row + 1,
        startChar,
        endChar: text.length,
        cols: piece.cols,
      });
    }
  }
  return { text, startRow: first + 1, rowOffsets };
};

const pointAt = (
  span: WrappedSpan,
  charIndex: number,
): { readonly x: number; readonly y: number } => {
  for (const row of span.rowOffsets) {
    if (charIndex >= row.startChar && charIndex < row.endChar) {
      const offset = charIndex - row.startChar;
      return { x: row.cols[offset] ?? offset + 1, y: row.row };
    }
  }
  const last = span.rowOffsets[span.rowOffsets.length - 1];
  return last === undefined
    ? { x: 1, y: span.startRow }
    : { x: Math.max(1, last.cols.length), y: last.row };
};

export const createTerminalLinkProvider = (
  terminal: Terminal,
  actions: TerminalLinkActions,
): ILinkProvider => ({
  provideLinks: (bufferLineNumber, callback) => {
    const span = wrappedSpanAt(terminal, bufferLineNumber);
    if (span === null || span.text.length === 0) return callback(undefined);
    const found = findTerminalLinks(span.text);
    if (found.length === 0) return callback(undefined);
    const links: ILink[] = found.map((item) => ({
      text: item.text,
      range: {
        start: pointAt(span, item.start),
        end: pointAt(span, item.end - 1),
      },
      decorations: { pointerCursor: true, underline: true },
      activate: () => {
        if (!terminal.hasSelection()) actions.open(item.target);
      },
      hover: () => actions.hover(item.target),
      leave: () => actions.hover(null),
    }));
    callback(links);
  },
});

export const createOsc8LinkHandler = (
  terminal: Terminal,
  actions: TerminalLinkActions,
): ILinkHandler => ({
  activate: (_event, uri) => {
    if (terminal.hasSelection()) return;
    const target = parseTerminalUri(uri);
    if (target !== null) actions.open(target);
  },
  hover: (_event, uri) => actions.hover(parseTerminalUri(uri)),
  leave: () => actions.hover(null),
});
