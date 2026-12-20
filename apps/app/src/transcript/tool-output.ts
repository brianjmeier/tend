export type CodeLanguage = "javascript" | "json" | "plain";

export type ToolOutputBlock =
  | { readonly kind: "prose"; readonly text: string }
  | {
      readonly kind: "code";
      readonly language: CodeLanguage;
      readonly text: string;
    };

const LANGUAGE_OF_FENCE: Readonly<Record<string, CodeLanguage>> = {
  json: "json",
  js: "javascript",
  jsx: "javascript",
  ts: "javascript",
  tsx: "javascript",
  javascript: "javascript",
  typescript: "javascript",
};

const OPENING_FENCE = /^\s*```\s*([\w+-]*)\s*$/;
const CLOSING_FENCE = /^\s*```\s*$/;

type Json = Record<string, unknown>;
const record = (value: unknown): Json | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null;

const structuredOf = (text: string): object | null => {
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) return null;
  try {
    const value: unknown = JSON.parse(trimmed);
    return typeof value === "object" && value !== null ? value : null;
  } catch {
    return null;
  }
};

const jsonBlock = (value: unknown): ToolOutputBlock => ({
  kind: "code",
  language: "json",
  text: JSON.stringify(value, null, 2),
});

const contentBlocksOf = (value: object): ToolOutputBlock[] | null => {
  const content = record(value)?.content;
  if (!Array.isArray(content) || content.length === 0) return null;
  const parts = content.map(record);
  const isPart = (part: Json | null): part is Json =>
    part !== null && typeof part.type === "string";
  if (!parts.every(isPart)) return null;
  return parts.flatMap((part) =>
    part.type === "text" && typeof part.text === "string"
      ? readToolOutput(part.text)
      : [jsonBlock(part)],
  );
};

const structuredBlocks = (value: object): ToolOutputBlock[] =>
  contentBlocksOf(value) ?? [jsonBlock(value)];

const trimBlankLines = (lines: readonly string[]): string =>
  lines
    .join("\n")
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();

const proseBlocks = (lines: readonly string[]): ToolOutputBlock[] => {
  const text = trimBlankLines(lines);
  if (text === "") return [];
  const structured = structuredOf(text);
  return structured === null
    ? [{ kind: "prose", text }]
    : structuredBlocks(structured);
};

const fencedBlocks = (text: string): ToolOutputBlock[] => {
  const blocks: ToolOutputBlock[] = [];
  let prose: string[] = [];
  let code: { language: CodeLanguage; lines: string[] } | null = null;
  for (const line of text.split("\n")) {
    const opening: RegExpExecArray | null =
      code === null ? OPENING_FENCE.exec(line) : null;
    if (opening !== null) {
      blocks.push(...proseBlocks(prose));
      prose = [];
      code = {
        language: LANGUAGE_OF_FENCE[opening[1]!.toLowerCase()] ?? "plain",
        lines: [],
      };
    } else if (code !== null && CLOSING_FENCE.test(line)) {
      blocks.push({
        kind: "code",
        language: code.language,
        text: code.lines.join("\n"),
      });
      code = null;
    } else if (code !== null) {
      code.lines.push(line);
    } else {
      prose.push(line);
    }
  }
  if (code !== null)
    blocks.push({
      kind: "code",
      language: code.language,
      text: code.lines.join("\n"),
    });
  return [...blocks, ...proseBlocks(prose)];
};

export const readToolOutput = (text: string): ToolOutputBlock[] => {
  const structured = structuredOf(text);
  return structured === null
    ? fencedBlocks(text)
    : structuredBlocks(structured);
};

const ROW_CHARS = 100;
const rowsOf = (line: string): number =>
  Math.max(1, Math.ceil(line.length / ROW_CHARS));
const rowCountOf = (blocks: readonly ToolOutputBlock[]): number =>
  blocks.reduce(
    (total, block) =>
      total +
      block.text.split("\n").reduce((rows, line) => rows + rowsOf(line), 0),
    0,
  );

export type OutputEnd = "first" | "last";

const cutLines = (text: string, rows: number, end: OutputEnd): string => {
  const kept: string[] = [];
  let left = rows;
  for (const line of text.split("\n")) {
    const take =
      left > 0
        ? end === "first"
          ? line.slice(0, left * ROW_CHARS)
          : line.slice(-left * ROW_CHARS)
        : null;
    if (take !== null) kept.push(take);
    left -= rowsOf(line);
  }
  return kept.join("\n");
};

const capFirst = (
  blocks: readonly ToolOutputBlock[],
  rows: number,
  end: OutputEnd,
): { readonly blocks: readonly ToolOutputBlock[]; readonly cut: boolean } => {
  const kept: ToolOutputBlock[] = [];
  let left = rows;
  for (const block of blocks) {
    const need = rowCountOf([block]);
    if (left > 0 && need <= left) kept.push(block);
    if (left > 0 && need > left)
      kept.push({ ...block, text: cutLines(block.text, left, end) });
    left -= need;
  }
  return { blocks: kept, cut: left < 0 };
};

const flip = (blocks: readonly ToolOutputBlock[]): ToolOutputBlock[] =>
  [...blocks].reverse().map((block) => ({
    ...block,
    text: block.text.split("\n").reverse().join("\n"),
  }));

export const capToolOutput = (
  blocks: readonly ToolOutputBlock[],
  rows: number,
  end: OutputEnd,
): { readonly blocks: readonly ToolOutputBlock[]; readonly cut: boolean } => {
  if (end === "first") return capFirst(blocks, rows, end);
  const capped = capFirst(flip(blocks), rows, end);
  return { blocks: flip(capped.blocks), cut: capped.cut };
};
