import { memo } from "react";

import {
  parseMarkdownBlocks,
  type MarkdownBlock,
} from "../../../../packages/protocol/src/markdown-blocks";
import { cx, Icon } from "../kit/icons";
import { Markdown, MarkdownBlockShown, MARKDOWN_LOOK } from "./markdown";

const OPEN = "<task-notification>";
const CLOSE = "</task-notification>";

const STATUS = {
  completed: { icon: "check", tone: "text-green" },
  failed: { icon: "x", tone: "text-red" },
  stopped: { icon: "square", tone: "text-muted" },
} as const;

type Task = {
  readonly kind: "task";
  readonly status: keyof typeof STATUS;
  readonly summary: string;
};

const taskOf = (text: string): Task | null => {
  if (!/^<task-notification>\s*<task-id>[^<]+<\/task-id>/.test(text))
    return null;
  const status = /<status>([^<]+)<\/status>/.exec(text)?.[1]?.trim();
  if (status !== "completed" && status !== "failed" && status !== "stopped")
    return null;
  const summary = /<summary>(.*?)<\/summary>\s*<\/task-notification>$/
    .exec(text)?.[1]
    ?.trim();
  return summary ? { kind: "task", status, summary } : null;
};

// Only inspect whole lines of prose. Fenced code and inline examples stay literal.
const partsOf = (
  block: MarkdownBlock,
  writing: boolean,
): readonly (MarkdownBlock | Task)[] => {
  if (block.kind !== "paragraph") return [block];
  const parts: (MarkdownBlock | Task)[] = [];
  const { lines } = block;
  let from = 0;
  let start: number | null = null;
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!.trim();
    if (line.startsWith(OPEN)) start = at;
    if (start === null || !line.endsWith(CLOSE)) continue;
    const text = lines
      .slice(start, at + 1)
      .join(" ")
      .trim();
    const task = taskOf(text);
    if (task !== null) {
      if (from < start)
        parts.push({ kind: "paragraph", lines: lines.slice(from, start) });
      parts.push(task);
      from = at + 1;
    }
    start = null;
  }
  let end = lines.length;
  if (writing) {
    if (start !== null) end = start;
    else if (OPEN.startsWith(lines.at(-1)!.trim())) end--;
  }
  if (from < end)
    parts.push({ kind: "paragraph", lines: lines.slice(from, end) });
  return parts;
};

export const AgentWords = memo(function AgentWords({
  words,
  writing,
}: {
  readonly words: string;
  readonly writing: boolean;
}) {
  if (words.trim() === "") return null;
  if (!words.includes(writing ? "<" : OPEN))
    return <Markdown text={words} drawnIn="row" />;
  const blocks = parseMarkdownBlocks(words);
  const parts = blocks.flatMap((block, index) =>
    partsOf(block, writing && index === blocks.length - 1),
  );
  return (
    <div className={MARKDOWN_LOOK}>
      {parts.map((part, index) => {
        if (part.kind !== "task")
          return (
            <MarkdownBlockShown
              key={index}
              block={part}
              index={index}
              drawnIn="row"
            />
          );
        const { icon, tone } = STATUS[part.status];
        return (
          <p
            key={index}
            className="my-2 flex items-start gap-2 text-meta text-muted"
          >
            <span
              className={cx("flex h-[1lh] items-center", tone)}
              role="img"
              aria-label={part.status}
            >
              <Icon name={icon} size={14} />
            </span>
            <span className="min-w-0">{part.summary}</span>
          </p>
        );
      })}
    </div>
  );
});
