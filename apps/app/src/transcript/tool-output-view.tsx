import { useMemo, useState } from "react";

import { cx, Icon } from "../kit/icons";
import { labelledPress } from "../kit/primitives";
import {
  capToolOutput,
  outputLineCount,
  readToolOutput,
  type CodeLanguage,
  type OutputEnd,
  type ToolOutputBlock,
} from "./tool-output";

export type OutputFold = { readonly rows: number; readonly end: OutputEnd };

export const RUNNING_FOLD: OutputFold = { rows: 16, end: "last" };
export const DONE_FOLD: OutputFold = { rows: 60, end: "first" };

type Segment = { readonly text: string; readonly className: string | null };

const KEYWORD = "text-accent-text";
const STRING = "text-green";
const LITERAL = "text-amber";

const JSON_TOKEN =
  /("(?:[^"\\\n]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/g;

const jsonSegments = (source: string): Segment[] => {
  const segments: Segment[] = [];
  let end = 0;
  for (const match of source.matchAll(JSON_TOKEN)) {
    const at = match.index;
    if (at > end)
      segments.push({ text: source.slice(end, at), className: null });
    const key = match[2] !== undefined;
    if (match[1] !== undefined)
      segments.push({ text: match[1], className: key ? KEYWORD : STRING });
    if (key) segments.push({ text: match[2]!, className: null });
    if (match[3] !== undefined)
      segments.push({ text: match[3], className: LITERAL });
    end = at + match[0].length;
  }
  if (end < source.length)
    segments.push({ text: source.slice(end), className: null });
  return segments;
};

const plainSegments = (source: string): Segment[] => [
  { text: source, className: null },
];

const SEGMENTS_OF: Readonly<
  Record<CodeLanguage, (source: string) => Segment[]>
> = {
  javascript: plainSegments,
  json: jsonSegments,
  plain: plainSegments,
};

const linesOf = (segments: readonly Segment[]): Segment[][] => {
  const lines: Segment[][] = [[]];
  for (const segment of segments) {
    segment.text.split("\n").forEach((text, index) => {
      if (index > 0) lines.push([]);
      if (text !== "")
        lines[lines.length - 1]!.push({ text, className: segment.className });
    });
  }
  return lines;
};

function CodeLines({
  source,
  language,
}: {
  readonly source: string;
  readonly language: CodeLanguage;
}) {
  const lines = useMemo(
    () => linesOf(SEGMENTS_OF[language](source)),
    [source, language],
  );
  return (
    <div
      aria-label="Code"
      className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-3"
    >
      {lines.map((line, index) => (
        <div
          key={index}
          className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]"
        >
          {line.length === 0
            ? " "
            : line.map((segment, at) =>
                segment.className === null ? (
                  segment.text
                ) : (
                  <span key={at} className={segment.className}>
                    {segment.text}
                  </span>
                ),
              )}
        </div>
      ))}
    </div>
  );
}

const OUTPUT_BOX =
  "min-w-0 rounded-row border border-line px-3 py-2 font-mono text-meta leading-[1.6] text-ink";
const ALIGNED = /\S(?: {2,}|\t)\S/;

function ShowAll({
  open,
  lines,
  onToggle,
}: {
  readonly open: boolean;
  readonly lines: number;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={cx(labelledPress("ghost"), "self-start")}
    >
      <span className={open ? "inline-flex rotate-180" : "inline-flex"}>
        <Icon name="chevron_d" size={12} />
      </span>
      {open ? "Show less" : `Show all ${lines} lines`}
    </button>
  );
}

function OutputBlock({
  block,
  tone,
}: {
  readonly block: ToolOutputBlock;
  readonly tone: "plain" | "error";
}) {
  if (block.kind === "code")
    return (
      <div className={OUTPUT_BOX}>
        <CodeLines source={block.text} language={block.language} />
      </div>
    );
  return (
    <p
      className={cx(
        "m-0 min-w-0 whitespace-pre-wrap text-meta leading-[1.6] [overflow-wrap:anywhere]",
        ALIGNED.test(block.text) && "font-mono",
        tone === "error" ? "text-red" : "text-ink",
      )}
    >
      {block.text}
    </p>
  );
}

export function ToolOutput({
  text,
  tone,
  fold,
}: {
  readonly text: string;
  readonly tone: "plain" | "error";
  readonly fold: OutputFold;
}) {
  const [all, setAll] = useState(false);
  const blocks = useMemo(() => readToolOutput(text), [text]);
  const capped = useMemo(
    () => capToolOutput(blocks, fold.rows, fold.end),
    [blocks, fold.rows, fold.end],
  );
  const lines = useMemo(
    () => (capped.cut ? outputLineCount(blocks) : 0),
    [blocks, capped.cut],
  );
  const showAll = capped.cut ? (
    <ShowAll
      open={all}
      lines={lines}
      onToggle={() => setAll((open) => !open)}
    />
  ) : null;
  return (
    <div className="my-2 flex min-w-0 flex-col gap-2" data-tool-output="">
      {fold.end === "last" ? showAll : null}
      {(all ? blocks : capped.blocks).map((block, index) => (
        <OutputBlock key={index} block={block} tone={tone} />
      ))}
      {fold.end === "first" ? showAll : null}
    </div>
  );
}

export function ProgramCode({ source }: { readonly source: string }) {
  return (
    <div className={cx("my-2", OUTPUT_BOX)} data-program-code="">
      <CodeLines source={source} language="javascript" />
    </div>
  );
}
