import { useMemo } from "react";

import {
  Code,
  codeAnnotationsOf,
  codeLinesOf,
  type CodeKind,
} from "../../../../../../packages/kit/src/parts/code/code";
import { cx, Icon } from "../../../kit/icons";
import { pressClass } from "../../../kit/primitives";
import { useBoardScrollX } from "../../../kit/shows-more";
import { Tip } from "../../../kit/tip";
import { Linked, useWords } from "../../../transcript/markdown";
import { Card } from "../../card";
import { Trouble } from "../../could-not-draw";
import { useLive } from "../../live";
import { TONE_LOOK } from "../badge/chip";
import { drawn } from "../drawing";

type DiffMark = "plain" | "added" | "removed" | "changed";

const diffMarkOf = (kind: CodeKind, line: string): DiffMark => {
  if (kind !== "diff") return "plain";
  if (line.startsWith("+ ")) return "added";
  if (line.startsWith("- ")) return "removed";
  if (line.startsWith("~ ")) return "changed";
  return "plain";
};

const ROW_LOOK: Readonly<Record<DiffMark, string>> = {
  plain: "",
  added: "bg-green/10 text-ink",
  removed: "bg-amber/10 text-muted line-through",
  changed: "bg-changed/10 text-ink",
};

export const DrawnCode = drawn(Code, ({ props }) => {
  const live = useLive();
  const scroll = useBoardScrollX<HTMLDivElement>();
  const { copy, notice } = useWords();
  const key = JSON.stringify([props.lines, props.annotations]);
  const parsed = useMemo(
    () => ({
      lines: codeLinesOf(props.lines),
      annotations: codeAnnotationsOf(props.annotations),
    }),
    [key],
  );
  if (parsed.lines.kind === "wrong" || parsed.annotations.kind === "wrong") {
    const why = [
      ...(parsed.lines.kind === "wrong" ? parsed.lines.reasons : []),
      ...(parsed.annotations.kind === "wrong"
        ? parsed.annotations.reasons
        : []),
    ];
    return (
      <Trouble words={`${props.title} could not draw: ${why.join("; ")}`} />
    );
  }
  const byLine = new Map<number, typeof parsed.annotations.value>();
  parsed.annotations.value.forEach((ann) =>
    byLine.set(ann.line, [...(byLine.get(ann.line) ?? []), ann]),
  );
  const raw = parsed.lines.value.join("\n");
  const copied = (): void =>
    void copy(raw).then(
      () => notice({ words: `Copied ${props.title}`, tone: "info" }),
      (why: unknown) =>
        notice({
          words: `Could not copy ${props.title}: ${why instanceof Error ? why.message : String(why)}`,
          tone: "error",
        }),
    );
  return (
    <Card
      tendy={live.here}
      about={{ kind: "part", name: props.title }}
      name={props.title}
      proposals={[]}
      erases={null}
      as="section"
      look="flex w-full min-w-0 flex-col overflow-hidden rounded-card border border-line bg-paper"
      marks={{ "data-code": props.kind }}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-line bg-paper-deep/60 px-3 py-1.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <h4 className="m-0 text-row-title font-semibold text-ink [overflow-wrap:anywhere]">
            {props.title}
          </h4>
          <span className="font-mono text-fact uppercase text-muted">
            {props.kind}
          </span>
        </div>
        <Tip detail={null} keys={null} text={`Copy ${props.title}`}>
          <button
            type="button"
            aria-label={`Copy ${props.title}`}
            className={pressClass("quiet")}
            onClick={copied}
          >
            <Icon name="copy" size={14} />
            Copy
          </button>
        </Tip>
      </div>
      <div
        {...scroll}
        className="w-full min-w-0 overflow-x-auto py-1.5 font-mono text-meta"
      >
        {parsed.lines.value.map((line, index) => {
          const lineNo = index + 1;
          const mark = diffMarkOf(props.kind, line);
          const notes = byLine.get(lineNo) ?? [];
          return (
            <div
              key={lineNo}
              data-code-line={lineNo}
              className={cx("flex flex-col", ROW_LOOK[mark])}
            >
              <div className="flex min-w-0 items-baseline gap-3 px-3 py-0.5">
                <span
                  aria-hidden="true"
                  className="w-6 shrink-0 select-none text-right text-fact tabular-nums text-faint"
                >
                  {lineNo}
                </span>
                <pre className="m-0 min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-meta text-ink [overflow-wrap:anywhere]">
                  {line === "" ? " " : line}
                </pre>
              </div>
              {notes.map((note, at) => (
                <div
                  key={at}
                  data-code-annotation={lineNo}
                  className="ml-11 mr-3 mb-1 flex min-w-0 items-baseline gap-1.5 rounded-press border border-line bg-card px-2 py-1 font-sans text-meta text-ink"
                >
                  <span
                    className={cx(
                      "shrink-0 rounded-chip px-1.5 py-px font-mono text-fact font-semibold",
                      TONE_LOOK[note.tone],
                    )}
                  >
                    L{lineNo}
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <Linked text={note.note} />
                  </span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </Card>
  );
});
