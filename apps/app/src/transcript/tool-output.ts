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

const proseBlocks = (source: string): ToolOutputBlock[] => {
  const text = source.replace(/^(?:[ \t]*\n)+/, "").trimEnd();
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
      blocks.push(...proseBlocks(prose.join("\n")));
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
  return [...blocks, ...proseBlocks(prose.join("\n"))];
};

export const readToolOutput = (text: string): ToolOutputBlock[] => {
  if (!text.includes("```")) return proseBlocks(text);
  const structured = structuredOf(text);
  return structured === null
    ? fencedBlocks(text)
    : structuredBlocks(structured);
};

export const outputLineCount = (blocks: readonly ToolOutputBlock[]): number => {
  let count = blocks.length;
  for (const { text } of blocks) {
    for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1))
      count++;
  }
  return count;
};

const ROW_CHARS = 100;
const rowsOf = (line: string): number =>
  Math.max(1, Math.ceil(line.length / ROW_CHARS));

export type OutputEnd = "first" | "last";

const cutLines = (lines: string[], rows: number, end: OutputEnd): string => {
  const kept: string[] = [];
  let left = rows;
  if (end === "last") lines.reverse();
  for (const line of lines) {
    if (left <= 0) break;
    kept.push(
      end === "first"
        ? line.slice(0, left * ROW_CHARS)
        : line.slice(-left * ROW_CHARS),
    );
    left -= rowsOf(line);
  }
  if (end === "last") kept.reverse();
  return kept.join("\n");
};

export const capToolOutput = (
  blocks: readonly ToolOutputBlock[],
  rows: number,
  end: OutputEnd,
): { readonly blocks: readonly ToolOutputBlock[]; readonly cut: boolean } => {
  const kept: ToolOutputBlock[] = [];
  const last = end === "last";
  let left = rows;
  for (let i = 0; i < blocks.length && left > 0; i++) {
    const block = blocks[last ? blocks.length - 1 - i : i]!;
    const { text } = block;
    // Each whole row fits at most ROW_CHARS plus a newline. Including the
    // final newline lets us detect even a trailing empty row beyond the fold.
    const limit = Number.isInteger(left) ? left * (ROW_CHARS + 1) : text.length;
    const preview = last ? text.slice(-limit) : text.slice(0, limit);
    const lines = preview.split("\n");
    const need = lines.reduce((total, line) => total + rowsOf(line), 0);
    kept.push(
      need <= left ? block : { ...block, text: cutLines(lines, left, end) },
    );
    left -= need;
  }
  if (last) kept.reverse();
  return {
    blocks: kept,
    cut: left < 0 || (left === 0 && kept.length < blocks.length),
  };
};
