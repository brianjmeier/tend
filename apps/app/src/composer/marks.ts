import { inlineTokens, type InlineToken } from "../transcript/markdown-inline";

export type Mark = "bold" | "italic" | "code" | "link";

export type Range = { readonly from: number; readonly to: number };

export type Edit = {
  readonly range: Range;
  readonly text: string;
  readonly select: Range;
};

const WRAPS: Readonly<Record<Exclude<Mark, "link">, string>> = {
  bold: "**",
  italic: "*",
  code: "`",
};

export const markEdit = (draft: string, range: Range, mark: Mark): Edit => {
  const inner = draft.slice(range.from, range.to);
  if (mark === "link") {
    const text = `[${inner}]()`;
    const at = range.from + text.length - 1;
    return { range, text, select: { from: at, to: at } };
  }
  const wrap = WRAPS[mark];
  const start = range.from + wrap.length;
  return {
    range,
    text: `${wrap}${inner}${wrap}`,
    select: { from: start, to: start + inner.length },
  };
};

const WEB_ADDRESS = /^https?:\/\/\S+$/i;

export const pastedLink = (
  draft: string,
  range: Range,
  pasted: string,
): Edit | null => {
  const url = pasted.trim();
  if (range.from === range.to || !WEB_ADDRESS.test(url)) return null;
  const text = `[${draft.slice(range.from, range.to)}](${url})`;
  const end = range.from + text.length;
  return { range, text, select: { from: end, to: end } };
};

export const applied = (draft: string, edit: Edit): string =>
  `${draft.slice(0, edit.range.from)}${edit.text}${draft.slice(edit.range.to)}`;

export type Look = "plain" | "marker" | "bold" | "italic" | "code" | "link";

export type Emphasis = "bold" | "italic";

export type Span = {
  readonly text: string;
  readonly look: Look;
  readonly heading: boolean;
  readonly emphasis: readonly Emphasis[];
};

const tokenSpans = (
  raw: string,
  token: InlineToken,
  heading: boolean,
  emphasis: readonly Emphasis[],
): readonly Span[] => {
  const span = (text: string, look: Look): Span => ({
    text,
    look,
    heading,
    emphasis,
  });
  switch (token.kind) {
    case "code":
      return [
        span("`", "marker"),
        span(raw.slice(1, -1), "code"),
        span("`", "marker"),
      ];
    case "bold":
      return [
        span("**", "marker"),
        ...inlineSpans(raw.slice(2, -2), heading, [...emphasis, "bold"]),
        span("**", "marker"),
      ];
    case "italic":
      return [
        span("*", "marker"),
        ...inlineSpans(raw.slice(1, -1), heading, [...emphasis, "italic"]),
        span("*", "marker"),
      ];
    case "link": {
      const split = raw.indexOf("](");
      return [
        span("[", "marker"),
        span(raw.slice(1, split), "link"),
        span(raw.slice(split), "marker"),
      ];
    }
    case "autolink":
      return [span(raw, "link")];
  }
};

const inlineSpans = (
  text: string,
  heading: boolean,
  emphasis: readonly Emphasis[],
): readonly Span[] => {
  const plain = (from: number, to: number): Span => ({
    text: text.slice(from, to),
    look: emphasis.at(-1) ?? "plain",
    heading,
    emphasis,
  });
  const spans: Span[] = [];
  let last = 0;
  for (const token of inlineTokens(text, true)) {
    spans.push(
      plain(last, token.from),
      ...tokenSpans(text.slice(token.from, token.to), token, heading, emphasis),
    );
    last = token.to;
  }
  return [...spans, plain(last, text.length)];
};

const LINE_START = /^(#{1,6} |\s*(?:[-*+]|\d+[.)]) |\s*> ?)/;

const FENCE = /^\s*```/;

const lineSpans = (line: string): readonly Span[] => {
  const start = LINE_START.exec(line);
  if (start === null) return inlineSpans(line, false, []);
  const heading = start[1]!.startsWith("#");
  return [
    { text: start[1]!, look: "marker", heading, emphasis: [] },
    ...inlineSpans(line.slice(start[1]!.length), heading, []),
  ];
};

const unstyled = (span: Span): boolean =>
  span.look === "plain" && !span.heading && span.emphasis.length === 0;

export const markdownSpans = (text: string): readonly Span[] => {
  const spans: Span[] = [];
  // Parse line by line and draw each run of unstyled text in one span.
  const append = (span: Span): void => {
    if (span.text === "") return;
    const previous = spans.at(-1);
    if (previous && unstyled(previous) && unstyled(span)) {
      spans[spans.length - 1] = {
        ...previous,
        text: previous.text + span.text,
      };
    } else spans.push(span);
  };
  let fenced = false;
  text.split("\n").forEach((line, at) => {
    if (at > 0)
      append({ text: "\n", look: "plain", heading: false, emphasis: [] });
    if (FENCE.test(line)) {
      fenced = !fenced;
      append({ text: line, look: "marker", heading: false, emphasis: [] });
      return;
    }
    if (fenced)
      append({ text: line, look: "code", heading: false, emphasis: [] });
    else lineSpans(line).forEach(append);
  });
  return spans;
};
