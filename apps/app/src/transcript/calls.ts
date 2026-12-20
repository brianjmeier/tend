import type {
  OpenItem,
  Row,
  TranscriptRow,
} from "../../../../packages/protocol/src/index";
import { blank, worksIn } from "./rows";

export type Step =
  | { readonly kind: "row"; readonly row: Row; readonly took: number | null }
  | { readonly kind: "open"; readonly open: OpenItem };

export type Stretch = {
  readonly key: string;
  readonly rows: readonly Row[];
  readonly steps: readonly Step[];
  readonly from: number | null;
  readonly to: number | null;
};

export type Drawn =
  | { readonly kind: "row"; readonly row: Row }
  | { readonly kind: "stretch"; readonly stretch: Stretch }
  | {
      readonly kind: "said";
      readonly open: Extract<OpenItem, { readonly kind: "message" }>;
    };

const shows = (row: TranscriptRow): boolean =>
  row.kind !== "thinking" || !blank(row.words);

const opensShowing = (open: OpenItem): boolean =>
  open.kind === "tool" || !blank(open.words);

export const timeOf = (one: Row): number => Date.parse(one.at);

type Building = {
  key: string;
  rows: Row[];
  steps: Step[];
  from: number | null;
  open: OpenItem[];
};

const made = (building: Building): Stretch => {
  const first = building.rows[0];
  const last = building.rows.at(-1);
  return {
    key: building.key,
    rows: building.rows,
    steps: building.steps,
    from: building.from ?? (first === undefined ? null : timeOf(first)),
    to: last === undefined ? null : timeOf(last),
  };
};

const START = "start";

const keyAfter = (anchor: string): string =>
  anchor === START ? START : `after-${anchor}`;

export const stretchesOf = (
  rows: readonly Row[],
  gaps: readonly number[],
  open: readonly OpenItem[],
  working: boolean,
): readonly Drawn[] => {
  const drawn: Drawn[] = [];
  let building: Building | null = null;
  let before: Row | null = null;
  let anchor = START;
  const close = (): void => {
    if (
      building !== null &&
      (building.steps.length > 0 || building.rows.length > 0)
    )
      drawn.push({ kind: "stretch", stretch: made(building) });
    building = null;
  };
  rows.forEach((one) => {
    const follows =
      before !== null && before.n + 1 === one.n && !gaps.includes(before.n);
    const previous = follows ? before : null;
    if (!follows) close();
    if (worksIn(one.row)) {
      building ??= {
        key: keyAfter(anchor),
        rows: [],
        steps: [],
        from: previous === null ? null : timeOf(previous),
        open: [],
      };
      building.rows.push(one);
      if (shows(one.row))
        building.steps.push({
          kind: "row",
          row: one,
          took: previous === null ? null : timeOf(one) - timeOf(previous),
        });
    } else {
      close();
      drawn.push({ kind: "row", row: one });
    }
    before = one;
    anchor = String(one.n);
  });
  const last = before as Row | null;
  open.forEach((item) => {
    if (item.kind === "message") {
      close();
      drawn.push({ kind: "said", open: item });
      anchor = item.item;
      return;
    }
    building ??= {
      key: keyAfter(anchor),
      rows: [],
      steps: [],
      from: last === null ? null : timeOf(last),
      open: [],
    };
    building.open.push(item);
    if (opensShowing(item)) building.steps.push({ kind: "open", open: item });
  });
  close();
  if (working && drawn.at(-1)?.kind !== "stretch")
    drawn.push({
      kind: "stretch",
      stretch: made({
        key: keyAfter(anchor),
        rows: [],
        steps: [],
        from: last === null ? null : timeOf(last),
        open: [],
      }),
    });
  return drawn;
};
