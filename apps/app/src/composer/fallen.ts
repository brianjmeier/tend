import {
  standsOnWords,
  type At,
  type LadderStep,
  type LimitShown,
  type ProgramName,
  type Row,
} from "../../../../packages/protocol/src/index";
import { atWords, type ViewerClock } from "../transcript/turn-time";

export type Waiting = {
  readonly program: string;
  readonly account: string;
  readonly back: string | null;
};

export type Stuck = {
  readonly program: string | null;
  readonly back: string | null;
  readonly fallbacks: boolean;
};

export type Moved =
  | { readonly kind: "still" }
  | {
      readonly kind: "just";
      readonly from: string | null;
      readonly key: number;
    };

export type Fallen = {
  readonly waiting: Waiting | null;
  readonly stuck: Stuck | null;
  readonly moved: Moved;
};

export type Shown = {
  readonly name: (program: ProgramName) => string;
  readonly kind: (program: ProgramName) => string | null;
};

const waitingOf = (
  steps: readonly LadderStep[],
  now: number,
  clock: ViewerClock,
  shown: Shown,
): Waiting | null => {
  const here = steps.findIndex((step) => step.state === "now");
  const spent =
    here <= 0
      ? null
      : (steps.slice(0, here).find((step) => step.state === "spent") ?? null);
  return spent === null
    ? null
    : {
        program: shown.name(spent.program),
        account: standsOnWords(spent.credential),
        back: spent.frees === null ? null : atWords(spent.frees, now, clock),
      };
};

type Frees = { readonly program: ProgramName; readonly at: At };

const stuckOf = (
  steps: readonly LadderStep[],
  limit: LimitShown | null,
  now: number,
  clock: ViewerClock,
  shown: Shown,
): Stuck | null => {
  if (limit === null || limit.then.kind !== "held") return null;
  const runs = steps.find((step) => step.state === "now") ?? null;
  const frees: readonly Frees[] = [
    ...(runs === null || limit.frees === null
      ? []
      : [{ program: runs.program, at: limit.frees }]),
    ...steps.flatMap((step) =>
      step.state === "spent" && step.frees !== null
        ? [{ program: step.program, at: step.frees }]
        : [],
    ),
  ];
  const first =
    [...frees].sort(
      (one, other) => Date.parse(one.at) - Date.parse(other.at),
    )[0] ?? null;
  const fallbacks = steps.length > 1;
  return first === null
    ? { program: null, back: null, fallbacks }
    : {
        program: shown.name(first.program),
        back: atWords(first.at, now, clock),
        fallbacks,
      };
};

export const STILL: Moved = { kind: "still" };

export const NOT_FALLEN: Fallen = { waiting: null, stuck: null, moved: STILL };

export const movedOf = (
  rows: readonly Row[],
  seenUpTo: number | null,
  shown: Shown,
): Moved => {
  if (seenUpTo === null) return STILL;
  for (let at = rows.length - 1; at >= 0; at -= 1) {
    const { n, row } = rows[at]!;
    if (n <= seenUpTo) return STILL;
    if (row.kind === "switched")
      return row.why === "pinned"
        ? STILL
        : { kind: "just", from: shown.kind(row.from.program), key: n };
  }
  return STILL;
};

export const fallenOf = (
  steps: readonly LadderStep[],
  limit: LimitShown | null,
  moved: Moved,
  now: number,
  clock: ViewerClock,
  shown: Shown,
): Fallen => ({
  waiting: waitingOf(steps, now, clock, shown),
  stuck: stuckOf(steps, limit, now, clock, shown),
  moved,
});
