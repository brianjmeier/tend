import { useState } from "react";

import type {
  ProgramWidget,
  WidgetPlacement,
} from "../../../../packages/protocol/src/index";
import { cx, Icon } from "../kit/icons";
import { CAUTION_MARK } from "../kit/waits";
import { FOCUS_RING, Press } from "../kit/primitives";

export type LineState =
  "working" | "settled" | "queued" | "returned" | "broken" | "warns";

export type WidgetLine =
  | {
      readonly kind: "state";
      readonly state: LineState;
      readonly word: string;
      readonly text: string;
    }
  | { readonly kind: "stamped"; readonly time: string; readonly text: string }
  | { readonly kind: "more"; readonly text: string }
  | { readonly kind: "plain"; readonly text: string };

export type WidgetHeading = {
  readonly title: string;
  readonly word: string;
  readonly count: number;
};

export type WidgetReading = {
  readonly heading: WidgetHeading | null;
  readonly body: readonly string[];
};

export const PREVIEW_LINES = 10;

export const SHOW_COMPLETE = "Show complete widget";

export const SHOW_FEWER = "Show fewer widget lines";

const STATE_OF_GLYPH: Readonly<Record<string, LineState>> = {
  "◉": "working",
  "●": "settled",
  "○": "queued",
  "◯": "queued",
  "✓": "returned",
  "✔": "returned",
  "✗": "broken",
  "✘": "broken",
  "⚠": "warns",
};

const HEADING_MAX_LENGTH = 512;
const HEADING = /^(.+?)\s*\((\d+)\s+([^()]+)\)$/u;
const STATE = /^([◉●○◯✓✔✗✘⚠])\s+(\S+)(?:\s+(.*))?$/u;
const STAMPED = /^(\d{2}:\d{2}(?::\d{2})?)\s+(.+)$/u;
const MORE = /^(?:…|\.{3})\s*(\+\d+\s+more\b.*)$/u;

export const readWidgetLine = (line: string): WidgetLine => {
  const state = STATE.exec(line);
  if (state !== null)
    return {
      kind: "state",
      state: STATE_OF_GLYPH[state[1]!]!,
      word: state[2]!,
      text: state[3] ?? "",
    };
  const stamped = STAMPED.exec(line);
  if (stamped !== null)
    return { kind: "stamped", time: stamped[1]!, text: stamped[2]! };
  const more = MORE.exec(line);
  if (more !== null) return { kind: "more", text: more[1]! };
  return { kind: "plain", text: line };
};

export const readWidgetHeading = (lines: readonly string[]): WidgetReading => {
  const [first = "", ...body] = lines;
  const heading =
    body.length > 0 && first.length <= HEADING_MAX_LENGTH
      ? HEADING.exec(first)
      : null;
  if (heading === null) return { heading: null, body: lines };
  return {
    heading: {
      title: heading[1]!,
      word: heading[3]!.trim(),
      count: Number(heading[2]),
    },
    body,
  };
};

const DOT_LOOK: Readonly<Record<LineState, string>> = {
  working: "rounded-full border-[1.5px] border-green bg-green",
  settled: "rounded-full border-[1.5px] border-line-strong bg-line-strong",
  queued: "rounded-full border-[1.5px] border-green bg-transparent",
  returned: "rounded-full border-[1.5px] border-transparent bg-transparent",
  broken: "rounded-full border-[1.5px] border-red bg-red",
  warns: CAUTION_MARK,
};

function StateWord({
  state,
  word,
}: {
  readonly state: LineState;
  readonly word: string;
}) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-[6px] whitespace-nowrap font-medium capitalize"
      data-line-state={state}
    >
      <span
        aria-hidden="true"
        className={cx("inline-block size-[7px] flex-none", DOT_LOOK[state])}
      />
      {state === "returned" ? (
        <span className="text-green">
          <Icon name="check" size={12} />
        </span>
      ) : null}
      {word}
    </span>
  );
}

function WidgetRow({ line }: { readonly line: WidgetLine }) {
  if (line.kind === "state")
    return (
      <div className="flex h-6 min-w-0 items-center gap-2 text-meta text-muted">
        <StateWord state={line.state} word={line.word} />
        <span className="min-w-0 truncate" title={line.text}>
          {line.text}
        </span>
      </div>
    );
  if (line.kind === "stamped")
    return (
      <div className="flex h-6 min-w-0 items-center gap-2 tabular-nums text-fact">
        <span className="shrink-0 text-faint">{line.time}</span>
        <span className="min-w-0 truncate text-muted" title={line.text}>
          {line.text}
        </span>
      </div>
    );
  if (line.kind === "more")
    return (
      <div className="flex h-6 items-center tabular-nums text-fact text-faint">
        {line.text}
      </div>
    );
  return (
    <pre className="m-0 whitespace-pre-wrap font-mono text-meta text-muted [overflow-wrap:anywhere]">
      {line.text}
    </pre>
  );
}

function WidgetLines({ body }: { readonly body: readonly string[] }) {
  const [complete, setComplete] = useState(false);
  const shown = complete ? body : body.slice(0, PREVIEW_LINES);
  return (
    <div className="min-w-0 px-[10px] pb-1" data-widget-lines="">
      {shown.map((line, index) => (
        <WidgetRow key={index} line={readWidgetLine(line)} />
      ))}
      {body.length > PREVIEW_LINES ? (
        <Press kind="ghost" icon="list" onClick={() => setComplete(!complete)}>
          {complete ? SHOW_FEWER : SHOW_COMPLETE}
        </Press>
      ) : null}
    </div>
  );
}

function Fold({
  title,
  heading,
  open,
  onToggle,
}: {
  readonly title: string;
  readonly heading: WidgetHeading | null;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      className={cx(
        "flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent px-[10px] py-0 text-left text-meta font-medium text-muted hover:bg-hover",
        FOCUS_RING,
      )}
      onClick={onToggle}
    >
      <span className="text-faint">
        <Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
      </span>
      <span className="truncate">{title}</span>
      {heading === null ? null : (
        <span
          data-widget-facts=""
          className="ml-[6px] truncate tabular-nums text-fact font-normal text-faint"
        >
          {heading.word} <span className="text-muted">{heading.count}</span>
        </span>
      )}
    </button>
  );
}

export type Folded = {
  readonly keys: ReadonlySet<string>;
  readonly toggle: (key: string) => void;
};

export const useFolded = (): Folded => {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string): void =>
    setKeys((held) => {
      const next = new Set(held);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return { keys, toggle };
};

export function Widgets({
  widgets,
  placement,
  folded,
}: {
  readonly widgets: readonly ProgramWidget[];
  readonly placement: WidgetPlacement;
  readonly folded: Folded;
}) {
  const placed = widgets.filter((widget) => widget.placement === placement);
  if (placed.length === 0) return null;
  return (
    <div
      data-widget-placement={placement}
      className="max-h-[40vh] min-w-0 overflow-auto pt-2"
    >
      {placed.map((widget) => {
        const { heading, body } = readWidgetHeading(widget.lines);
        const open = !folded.keys.has(widget.key);
        return (
          <section
            key={widget.key}
            aria-label={heading?.title ?? widget.key}
            data-widget={widget.key}
            data-widget-fold={open ? "open" : "folded"}
            className="[&+&]:mt-1"
          >
            <Fold
              title={heading?.title ?? widget.key}
              heading={heading}
              open={open}
              onToggle={() => folded.toggle(widget.key)}
            />
            {open ? <WidgetLines body={body} /> : null}
          </section>
        );
      })}
    </div>
  );
}
