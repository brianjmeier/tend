import type {
  Subject,
  TendyId,
  Tone,
  WorkState,
} from "../../../../../packages/protocol/src/index";
import {
  faceOf,
  undrawnWords,
  type Act,
  type Leaf,
  type Piece,
} from "../../../../../packages/view/src/index";
import { actOffered } from "../../../../../packages/view/src/offered";
import { useCommenting } from "../../comments/context";
import { timeOf } from "../../comments/thread";
import { cx, Icon } from "../../kit/icons";
import { useOffered } from "../../kit/offered";
import { LABELLED_PRESS, StateDot } from "../../kit/primitives";
import { TimeLeft } from "../../kit/time-left";
import { TAB_ICON, TAB_LABEL } from "../../shell/tabs";
import { Markdown } from "../../transcript/markdown";
import { usePresses } from "../presses";
import { ROW_STATE } from "./lines";
import { CAUTION_MARK, WAITS } from "../../kit/waits";

export type LeafShown = Leaf | Extract<Piece, { readonly kind: "undrawn" }>;

const WORDS = "min-w-0 [overflow-wrap:anywhere]";

const HEADING_VOICES = ["text-pane-title", "text-ui", "text-meta"] as const;

const TONE_SAID: Readonly<Record<Exclude<Tone, "calm">, string>> = {
  amber: "Heads up: ",
  red: "Trouble: ",
};

function Word({
  words,
  tone,
}: {
  readonly words: string;
  readonly tone: Tone;
}) {
  if (tone === "calm")
    return (
      <span data-tone="calm" className={cx(WORDS, "text-ink")}>
        {words}
      </span>
    );
  return (
    <span
      data-tone={tone}
      className={cx(
        WORDS,
        "inline-flex items-center gap-[6px] self-start",
        tone === "amber" ? "text-amber" : "text-red",
      )}
    >
      {tone === "amber" ? (
        <span
          aria-hidden="true"
          className={cx("inline-block size-1.5 flex-none", CAUTION_MARK)}
        />
      ) : (
        <span aria-hidden="true" className="flex">
          <Icon name="x" size={12} />
        </span>
      )}
      <span className="sr-only">{TONE_SAID[tone]}</span>
      {words}
    </span>
  );
}

function Note({
  by,
  at,
  text,
}: {
  readonly by: string;
  readonly at: string;
  readonly text: string;
}) {
  const commenting = useCommenting();
  return (
    <div data-note="" className="flex min-w-0 flex-col gap-[2px]">
      <p className={cx(WORDS, "m-0 text-meta text-muted")}>
        {`Note · ${by} · `}
        <time dateTime={at}>{timeOf(commenting, at)}</time>
      </p>
      <p className={cx(WORDS, "m-0 whitespace-pre-wrap text-ui text-ink")}>
        {text}
      </p>
    </div>
  );
}

function Chip({ state }: { readonly state: WorkState }) {
  const face = faceOf(
    state,
    state.kind === "waitingOnYou" || state.kind === "chooses",
  );
  return (
    <span
      data-chip=""
      className="inline-flex items-center gap-[6px] self-start text-meta"
    >
      <StateDot state={ROW_STATE[face.state]} size={8} className="" />
      <span className={face.state === "needs" ? WAITS.words : "text-muted"}>
        {face.word}
      </span>
    </span>
  );
}

function Progress({
  value,
  max,
}: {
  readonly value: number;
  readonly max: number;
}) {
  const words = `${value} of ${max}`;
  const share = max === 0 ? 0 : Math.min(100, (value / max) * 100);
  return (
    <div
      data-progress=""
      className="flex min-w-0 items-center gap-2 text-meta text-muted"
    >
      <span
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(value, max)}
        aria-valuetext={words}
        className="relative h-[6px] w-[120px] max-w-full flex-none overflow-hidden rounded-full bg-line"
      >
        <span
          className="absolute inset-y-0 left-0 bg-accent"
          style={{ width: `${share}%` }}
        />
      </span>
      <span className="tabular-nums">{words}</span>
    </div>
  );
}

const destinationOf = (
  subject: Subject,
  nameOf: (tendy: TendyId) => string,
): string => {
  if (subject.kind === "tendy") return nameOf(subject.tendy);
  if (subject.kind === "terminal")
    return `the terminal of ${nameOf(subject.tendy)}`;
  return TAB_LABEL[subject.kind];
};

function Opens({
  label,
  subject,
}: {
  readonly label: string;
  readonly subject: Subject;
}) {
  const act = usePresses().send;
  const { whoOf } = useCommenting();
  const opening: Act = { kind: "open", subject };
  if (!actOffered(opening, useOffered()))
    return <span className={cx(WORDS, "text-ui text-ink")}>{label}</span>;
  return (
    <div
      data-opens=""
      className="flex min-w-0 max-w-full flex-col items-start gap-1 self-start rounded-card border border-line bg-surface p-2"
    >
      <button
        type="button"
        className={LABELLED_PRESS}
        onClick={() => void act(opening)}
      >
        <Icon name="window" size={14} />
        <bdi>{label}</bdi>
      </button>
      <p
        data-goes=""
        className="m-0 inline-flex min-w-0 items-center gap-1 text-fact text-muted"
      >
        <Icon name={TAB_ICON[subject.kind]} size={12} />
        {`Opens ${destinationOf(subject, (tendy) => whoOf({ kind: "tendy", tendy }))}`}
      </p>
    </div>
  );
}

export function DrawnLeaf({ leaf }: { readonly leaf: LeafShown }) {
  switch (leaf.kind) {
    case "heading":
      return (
        <h4
          className={cx(
            HEADING_VOICES[
              Math.min(Math.max(leaf.level, 1), HEADING_VOICES.length) - 1
            ],
            WORDS,
            "m-0 font-semibold text-ink",
          )}
        >
          {leaf.text}
        </h4>
      );
    case "prose":
      return (
        <div data-prose="" className="min-w-0">
          <Markdown text={leaf.markdown} drawnIn="page" />
        </div>
      );
    case "word":
      return <Word words={leaf.words} tone={leaf.tone} />;
    case "note":
      return <Note by={leaf.by} at={leaf.at} text={leaf.text} />;
    case "chip":
      return <Chip state={leaf.state} />;
    case "progress":
      return <Progress value={leaf.value} max={leaf.max} />;
    case "timeLeft":
      return (
        <div className="relative h-[2px] w-full max-w-[240px] overflow-hidden rounded-full bg-line">
          <TimeLeft
            stand={{ startedAt: Date.parse(leaf.startedAt), ms: leaf.ms }}
            paused={false}
            still={false}
          />
        </div>
      );
    case "opens":
      return <Opens label={leaf.label} subject={leaf.subject} />;
    case "undrawn":
      return (
        <p data-undrawn="" className="m-0 text-meta text-muted">
          {undrawnWords(leaf.undrawn)}
        </p>
      );
  }
}
