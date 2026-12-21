import type { TendyId } from "../../../../../packages/protocol/src/index";
import type {
  Activity,
  FaceState,
  TendyRowView,
} from "../../../../../packages/view/src/index";
import type { Look } from "../../kit/leaf";
import { STATE_WORD, type DotState } from "../../kit/primitives";
import type { Folds } from "../listing";

export type Fold = "leaf" | "open" | "folded";

export type ListedLine = {
  readonly row: TendyRowView;
  readonly depth: number;
  readonly fold: Fold;
  readonly hides: readonly TendyRowView[];
};

export const URGENCY: readonly FaceState[] = ["needs", "working", "idle"];

const under = (rows: readonly TendyRowView[]): readonly TendyRowView[] =>
  rows.flatMap((each) => [each, ...below(each)]);

export const below = (row: TendyRowView): readonly TendyRowView[] =>
  under(row.started);

export const pressingAmong = (rows: readonly TendyRowView[]): FaceState =>
  URGENCY.find((state) => rows.some((row) => row.state === state)) ?? "idle";

export const pressingIn = (row: TendyRowView): FaceState =>
  pressingAmong([row, ...below(row)]);

export const byPressing = (
  rows: readonly TendyRowView[],
): readonly TendyRowView[] =>
  [...rows].sort(
    (left, right) =>
      URGENCY.indexOf(pressingIn(left)) - URGENCY.indexOf(pressingIn(right)),
  );

type Calls = (row: TendyRowView) => boolean;

const asks: Calls = (row) => row.state === "needs";

export const foldOf = (
  row: TendyRowView,
  folding: readonly TendyRowView[],
  { current, folds }: Folds,
  calls: Calls,
): Fold => {
  if (folding.length === 0) return "leaf";
  const unasked =
    row.id !== current &&
    !folding.some((each) => calls(each) || each.id === current);
  return (folds.get(row.id) ?? unasked) ? "folded" : "open";
};

export const leafLine = (
  row: TendyRowView,
  depth: number,
  unseen: readonly TendyRowView[],
): ListedLine => ({ row, depth, fold: "leaf", hides: unseen });

const foldedLine = (
  row: TendyRowView,
  depth: number,
  folds: Folds,
  calls: Calls,
): ListedLine => {
  const folding = below(row);
  const fold = foldOf(row, folding, folds, calls);
  return { row, depth, fold, hides: fold === "folded" ? folding : [] };
};

export const gardenLines = (
  rows: readonly TendyRowView[],
  folds: Folds,
): readonly ListedLine[] =>
  byPressing(rows).flatMap((row) => {
    const line = foldedLine(row, 0, folds, asks);
    if (line.fold !== "open") return [line];
    return [
      line,
      ...byPressing(row.started).map((started) =>
        leafLine(started, 1, under(started.started)),
      ),
    ];
  });

const leadsTo = (row: TendyRowView, current: TendyId | null): boolean =>
  row.id === current || below(row).some((each) => each.id === current);

export const treeLines = (
  rows: readonly TendyRowView[],
  depth: number,
  folds: Folds,
  calling: ReadonlySet<TendyId>,
): readonly ListedLine[] =>
  rows.flatMap((row) => {
    const folding = below(row);
    const fold = foldOf(
      row,
      folding,
      { current: null, folds: folds.folds },
      (each) => calling.has(each.id),
    );
    const kept =
      fold === "open"
        ? row.started
        : row.started.filter((each) => leadsTo(each, folds.current));
    const shown = treeLines(kept, depth + 1, folds, calling);
    const seen = new Set(shown.map((line) => line.row.id));
    const hides = folding.filter((each) => !seen.has(each.id));
    return [{ row, depth, fold, hides }, ...shown];
  });

export type LeafLook = {
  readonly look: Look;
  readonly own: boolean;
  readonly inside: readonly TendyRowView[];
};

export const lookOf = (
  { row, hides }: ListedLine,
  calling: ReadonlySet<TendyId>,
  activity: (row: TendyRowView) => Activity,
): LeafLook => {
  const seen = [row, ...hides];
  const waits = (one: TendyRowView): boolean => calling.has(one.id);
  const working = (one: TendyRowView): boolean =>
    activity(one) === "working" && one.heard === null;
  const stuck = (one: TendyRowView): boolean =>
    activity(one) === "stuck" || one.heard !== null;
  const look: Look = seen.some(waits)
    ? "waits"
    : seen.some(working)
      ? "working"
      : seen.some(stuck)
        ? "stuck"
        : "resting";
  const ownBy: Readonly<Record<Look, (one: TendyRowView) => boolean>> = {
    waits,
    working,
    stuck,
    resting: () => true,
  };
  return { look, own: ownBy[look](row), inside: hides.filter(waits) };
};

export const startedLines = (
  rows: readonly TendyRowView[],
  depth: number,
): readonly ListedLine[] =>
  rows.flatMap((row) => [
    leafLine(row, depth, []),
    ...startedLines(row.started, depth + 1),
  ]);

export const ROW_STATE: Readonly<Record<FaceState, DotState>> = {
  needs: "needs",
  working: "working",
  idle: "resting",
};

export const stateWordsOf = (state: FaceState): string =>
  STATE_WORD[ROW_STATE[state]];

export type Shown = {
  readonly words: string;
  readonly state: FaceState;
  readonly stateWords: string;
  readonly marked: boolean;
  readonly waiting: number;
};

export const shownOf = (
  { row, hides }: ListedLine,
  current: TendyId | null,
): Shown => {
  const asking = [row, ...hides].find((each) => each.state === "needs");
  const state = pressingAmong([row, ...hides]);
  return {
    words: (asking ?? row).line,
    state,
    stateWords: stateWordsOf(state),
    marked: row.id === current || hides.some((each) => each.id === current),
    waiting: hides.filter((each) => each.state === "needs").length,
  };
};

export type Step =
  | { readonly kind: "go"; readonly to: number }
  | { readonly kind: "fold"; readonly tendy: TendyId; readonly folded: boolean }
  | { readonly kind: "open" };

export const stepOf = (
  lines: readonly ListedLine[],
  at: number,
  key: string,
): Step | null => {
  const line = lines[at]!;
  const go = (to: number): Step => ({
    kind: "go",
    to: Math.min(lines.length - 1, Math.max(0, to)),
  });
  const into = (): Step | null => {
    if (line.fold === "leaf") return null;
    return line.fold === "folded"
      ? { kind: "fold", tendy: line.row.id, folded: false }
      : go(at + 1);
  };
  const out = (): Step | null => {
    if (line.fold === "open")
      return { kind: "fold", tendy: line.row.id, folded: true };
    const parent = lines
      .slice(0, at)
      .map((each): number => each.depth)
      .lastIndexOf(line.depth - 1);
    return parent === -1 ? null : go(parent);
  };
  const steps = new Map<string, () => Step | null>([
    ["ArrowDown", () => go(at + 1)],
    ["ArrowUp", () => go(at - 1)],
    ["Home", () => go(0)],
    ["End", () => go(lines.length - 1)],
    ["ArrowRight", into],
    ["ArrowLeft", out],
    ["Enter", () => ({ kind: "open" })],
    [" ", () => ({ kind: "open" })],
  ]);
  return steps.get(key)?.() ?? null;
};
