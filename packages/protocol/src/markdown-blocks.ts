export type TableAlignment = "left" | "center" | "right" | null;

export type CodeBlock = {
  readonly kind: "code";
  readonly language: string;
  readonly lines: readonly string[];
  readonly open: boolean;
};

export type ItemPart =
  { readonly kind: "text"; readonly text: string } | CodeBlock;

export type ListItem = readonly ItemPart[];

export type MarkdownBlock =
  | CodeBlock
  | { readonly kind: "heading"; readonly level: number; readonly text: string }
  | {
      readonly kind: "list";
      readonly ordered: boolean;
      readonly items: readonly ListItem[];
    }
  | { readonly kind: "quote"; readonly lines: readonly string[] }
  | {
      readonly kind: "table";
      readonly alignments: readonly TableAlignment[];
      readonly rows: readonly (readonly string[])[];
    }
  | { readonly kind: "paragraph"; readonly lines: readonly string[] }
  | {
      readonly kind: "fold";
      readonly summary: string;
      readonly blocks: readonly MarkdownBlock[];
    };

const LIST_ITEM = /^\s*([-*]|\d+[.)])\s+/;

const ticksAt = (source: string, index: number): number => {
  let run = 0;
  while (source[index + run] === "`") run += 1;
  return run;
};

const splitTableRow = (line: string): string[] | null => {
  const source = line.trim();
  const cells: string[] = [];
  let cell = "";
  let codeFence = 0;
  let sawDivider = false;
  let index = 0;
  while (index < source.length) {
    const character = source[index] ?? "";
    if (character === "\\" && source[index + 1] === "|") {
      cell += "|";
      index += 2;
    } else if (character === "`") {
      const run = ticksAt(source, index);
      if (codeFence === 0) codeFence = run;
      else if (codeFence === run) codeFence = 0;
      cell += "`".repeat(run);
      index += run;
    } else if (character === "|" && codeFence === 0) {
      cells.push(cell.trim());
      cell = "";
      sawDivider = true;
      index += 1;
    } else {
      cell += character;
      index += 1;
    }
  }
  cells.push(cell.trim());
  if (!sawDivider) return null;
  if (cells[0] === "") cells.shift();
  if (cells[cells.length - 1] === "") cells.pop();
  return cells.length > 0 ? cells : null;
};

const alignmentOf = (cell: string): TableAlignment => {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  if (left) return "left";
  return null;
};

const tableAlignments = (
  line: string,
  width: number,
): TableAlignment[] | null => {
  const cells = splitTableRow(line);
  if (cells === null || cells.length !== width) return null;
  if (!cells.every((cell) => /^:?-+:?$/.test(cell))) return null;
  return cells.map(alignmentOf);
};

const normalizeTableRow = (cells: readonly string[], width: number): string[] =>
  Array.from({ length: width }, (_, index) => cells[index] ?? "");

const tableStart = (
  lines: readonly string[],
  index: number,
): {
  readonly header: string[];
  readonly alignments: TableAlignment[];
} | null => {
  const header = splitTableRow(lines[index] ?? "");
  if (header === null) return null;
  const alignments = tableAlignments(lines[index + 1] ?? "", header.length);
  return alignments === null ? null : { header, alignments };
};

type Read = { readonly block: MarkdownBlock | null; readonly next: number };

type Fence = {
  readonly indent: string;
  readonly run: string;
  readonly language: string;
};

const FENCE = /^(\s*)(`{3,}(?=[^`]*$)|~{3,})(.*)$/;

const fenceOf = (line: string): Fence | null => {
  const opened = FENCE.exec(line);
  if (opened === null) return null;
  return {
    indent: opened[1] ?? "",
    run: opened[2] ?? "",
    language: (opened[3] ?? "").trim().split(/\s+/)[0] ?? "",
  };
};

const closes = (line: string, fence: Fence): boolean => {
  const run = line.trim();
  return (
    run.length >= fence.run.length &&
    run === (fence.run[0] ?? "").repeat(run.length)
  );
};

const unindented = (line: string, indent: string): string =>
  line.startsWith(indent) ? line.slice(indent.length) : line.trimStart();

const readCode = (
  lines: readonly string[],
  index: number,
  fence: Fence,
): { readonly code: CodeBlock; readonly next: number } => {
  const body: string[] = [];
  let at = index + 1;
  while (at < lines.length && !closes(lines[at] ?? "", fence)) {
    body.push(unindented(lines[at] ?? "", fence.indent));
    at += 1;
  }
  const closed = at < lines.length;
  return {
    code: {
      kind: "code",
      language: fence.language,
      lines: body,
      open: !closed,
    },
    next: closed ? at + 1 : at,
  };
};

const ITEM = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/;

const GOES_ON = /^\s+(\S.*)$/;

const ENDS_ITEM = /^\s+[|>]/;

const goneOn = (item: ListItem, text: string): ListItem => {
  const last = item.at(-1);
  if (last?.kind === "text")
    return [
      ...item.slice(0, -1),
      { kind: "text", text: `${last.text} ${text}` },
    ];
  return [...item, { kind: "text", text }];
};

const readList = (lines: readonly string[], index: number): Read => {
  const ordered = /^\s*\d/.test(lines[index] ?? "");
  const items: ListItem[] = [];
  let at = index;
  let reading = true;
  while (reading && at < lines.length) {
    const line = lines[at] ?? "";
    const item = ITEM.exec(line);
    const fence = fenceOf(line);
    const on = ENDS_ITEM.test(line) ? null : GOES_ON.exec(line);
    if (item !== null) {
      items.push([{ kind: "text", text: item[1] ?? "" }]);
      at += 1;
    } else if (fence !== null && fence.indent !== "") {
      const read = readCode(lines, at, fence);
      items[items.length - 1] = [...(items.at(-1) ?? []), read.code];
      at = read.next;
    } else if (on !== null) {
      items[items.length - 1] = goneOn(items.at(-1) ?? [], on[1] ?? "");
      at += 1;
    } else {
      reading = false;
    }
  }
  return { block: { kind: "list", ordered, items }, next: at };
};

const QUOTE = /^\s*>/;

const readQuote = (lines: readonly string[], index: number): Read => {
  const body: string[] = [];
  let at = index;
  while (at < lines.length && QUOTE.test(lines[at] ?? "")) {
    body.push((lines[at] ?? "").replace(/^\s*>\s?/, ""));
    at += 1;
  }
  return { block: { kind: "quote", lines: body }, next: at };
};

const readTable = (
  lines: readonly string[],
  index: number,
  start: { readonly header: string[]; readonly alignments: TableAlignment[] },
): Read => {
  const rows: string[][] = [start.header];
  let at = index + 2;
  let row = at < lines.length ? splitTableRow(lines[at] ?? "") : null;
  while (row !== null) {
    rows.push(normalizeTableRow(row, start.header.length));
    at += 1;
    row = at < lines.length ? splitTableRow(lines[at] ?? "") : null;
  }
  return {
    block: { kind: "table", alignments: start.alignments, rows },
    next: at,
  };
};

const OPENS_FOLD = /^\s*<details>\s*(?:<summary>(.*?)<\/summary>\s*)?$/i;

const SUMMARY = /^\s*<summary>(.*?)<\/summary>\s*$/i;

const CLOSES_FOLD = /^\s*<\/details>\s*$/i;

type FoldStart = { readonly summary: string; readonly body: number };

const foldStart = (
  lines: readonly string[],
  index: number,
): FoldStart | null => {
  const opens = OPENS_FOLD.exec(lines[index] ?? "");
  if (opens === null) return null;
  if (opens[1] !== undefined)
    return { summary: opens[1].trim(), body: index + 1 };
  let at = index + 1;
  while (at < lines.length && (lines[at] ?? "").trim() === "") at += 1;
  const summary = SUMMARY.exec(lines[at] ?? "");
  return summary === null
    ? null
    : { summary: (summary[1] ?? "").trim(), body: at + 1 };
};

export const MOST_FOLDED = 4;

const readFold = (
  lines: readonly string[],
  start: FoldStart,
  depth: number,
): Read => {
  let open = 1;
  let at = start.body;
  let fence: Fence | null = null;
  while (at < lines.length && open > 0) {
    const line = lines[at] ?? "";
    if (fence !== null) {
      fence = closes(line, fence) ? null : fence;
    } else {
      fence = fenceOf(line);
      if (fence === null && OPENS_FOLD.test(line)) open += 1;
      if (fence === null && CLOSES_FOLD.test(line)) open -= 1;
    }
    at += 1;
  }
  const end = open === 0 ? at - 1 : at;
  return {
    block: {
      kind: "fold",
      summary: start.summary,
      blocks: blocksAt(lines.slice(start.body, end), depth + 1),
    },
    next: at,
  };
};

const endsParagraph = (
  lines: readonly string[],
  index: number,
  depth: number,
): boolean => {
  const next = lines[index] ?? "";
  return (
    next.trim() === "" ||
    fenceOf(next) !== null ||
    /^#{1,6}\s/.test(next) ||
    LIST_ITEM.test(next) ||
    next.startsWith(">") ||
    tableStart(lines, index) !== null ||
    (depth < MOST_FOLDED && foldStart(lines, index) !== null)
  );
};

const readParagraph = (
  lines: readonly string[],
  index: number,
  depth: number,
): Read => {
  const body: string[] = [lines[index] ?? ""];
  let at = index + 1;
  while (at < lines.length && !endsParagraph(lines, at, depth)) {
    body.push(lines[at] ?? "");
    at += 1;
  }
  return { block: { kind: "paragraph", lines: body }, next: at };
};

const readBlock = (
  lines: readonly string[],
  index: number,
  depth: number,
): Read => {
  const line = lines[index] ?? "";
  const fence = fenceOf(line);
  if (fence !== null) {
    const read = readCode(lines, index, fence);
    return { block: read.code, next: read.next };
  }
  const heading = /^(#{1,6})\s+(.*)$/.exec(line);
  if (heading !== null)
    return {
      block: {
        kind: "heading",
        level: (heading[1] ?? "#").length,
        text: heading[2] ?? "",
      },
      next: index + 1,
    };
  if (LIST_ITEM.test(line)) return readList(lines, index);
  if (QUOTE.test(line)) return readQuote(lines, index);
  const table = tableStart(lines, index);
  if (table !== null) return readTable(lines, index, table);
  if (line.trim() === "") return { block: null, next: index + 1 };
  const fold = depth < MOST_FOLDED ? foldStart(lines, index) : null;
  if (fold !== null) return readFold(lines, fold, depth);
  return readParagraph(lines, index, depth);
};

function blocksAt(
  lines: readonly string[],
  depth: number,
): readonly MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const read = readBlock(lines, index, depth);
    if (read.block !== null) blocks.push(read.block);
    index = read.next;
  }
  return blocks;
}

export const parseMarkdownBlocks = (
  markdown: string,
): readonly MarkdownBlock[] => blocksAt(markdown.split("\n"), 0);

/** Inline words as the page shows them. */
export const unmarked = (text: string): string =>
  text
    .replace(/`([^`\n]*)`/g, "$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(
      /\[([^[\]\n]+)\]\((?!\))(?:<[^<>\n]+>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g,
      "$1",
    );
