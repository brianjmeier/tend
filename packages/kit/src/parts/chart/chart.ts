import { z } from "zod/v4";

import {
  all,
  given,
  isWords,
  NAME_WORDS,
  nameWrong,
  quoted,
  read,
  reasonsIn,
  thisOneIs,
  wrong,
  type Read,
} from "../../given";
import { lines, part, words } from "../../part";
import { SIGNED } from "./chart.signature";

export const CHART_KINDS = ["line", "bars"] as const;

export const CHART_SERIES = 4;

export const CHART_ROWS = 400;

export const CHART_MOST = 1e15;

export type Series = {
  readonly name: string;
  readonly values: readonly number[];
};

export type Charted = {
  readonly across: string;
  readonly labels: readonly string[];
  readonly series: readonly Series[];
};

const columnsOf = (value: unknown): Read<readonly string[]> => {
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    !value.every((heading) => isWords(heading) && heading.length > 0)
  )
    return wrong(
      "a chart has at least two columns, each a heading of words: what runs along the bottom, then one for each line",
    );
  if (value.length > CHART_SERIES + 1)
    return wrong(
      `a chart draws at most ${CHART_SERIES} lines, so at most ${CHART_SERIES + 1} columns, and this one has ${value.length}`,
    );
  const twice = value.find(
    (heading: string, at: number) => value.indexOf(heading) !== at,
  );
  if (twice !== undefined)
    return wrong(
      `two columns are headed ${quoted(twice)}: give each column its own heading`,
    );
  const reasons = value.flatMap((heading: string) =>
    nameWrong(heading, "a column's heading"),
  );
  return reasons.length > 0 ? wrong(...reasons) : read(value);
};

type Row = { readonly label: string; readonly values: readonly number[] };

const rowOf = (value: unknown, at: number): Read<Row> => {
  const where = `row ${at + 1}`;
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    !isWords(value[0]) ||
    value[0].length === 0
  )
    return wrong(
      thisOneIs(
        `${where} is its place along the bottom in words, then a number for each line, as ["18 Nov", 40, 14]`,
        value,
      ),
    );
  const named = nameWrong(value[0], `the place along the bottom of ${where}`);
  if (named.length > 0) return wrong(...named);
  const values = value.slice(1);
  if (!values.every((one) => typeof one === "number" && Number.isFinite(one)))
    return wrong(
      thisOneIs(
        `after its place along the bottom, ${where} holds only numbers`,
        value,
      ),
    );
  if (values.some((one) => Math.abs(one) > CHART_MOST))
    return wrong(
      thisOneIs(
        `a chart's numbers are at most ${CHART_MOST} either side of zero, and ${where} holds one past that`,
        value,
      ),
    );
  return read({ label: value[0], values });
};

export const rowsOf = (value: unknown): Read<readonly Row[]> => {
  if (!Array.isArray(value) || value.length < 2)
    return wrong(
      "a chart holds at least two rows, one for each place along the bottom",
    );
  if (value.length > CHART_ROWS)
    return wrong(
      `a chart holds at most ${CHART_ROWS} rows, and this one holds ${value.length}`,
    );
  return all(value.map(rowOf));
};

const numbersWord = (count: number): string =>
  count === 1 ? "1 number" : `${count} numbers`;

const unevenIn = (lines: number, rows: readonly Row[]): readonly string[] =>
  rows.flatMap((row, at) =>
    row.values.length === lines
      ? []
      : [
          `row ${at + 1} holds ${numbersWord(row.values.length)}, and the chart draws ${lines} lines: give each row one number for each column after the first`,
        ],
  );

export const chartOf = (columns: unknown, rows: unknown): Read<Charted> => {
  const headings = columnsOf(columns);
  const given = rowsOf(rows);
  if (headings.kind === "wrong" || given.kind === "wrong")
    return wrong(...reasonsIn(headings), ...reasonsIn(given));
  const [across, ...lined] = headings.value;
  const uneven = unevenIn(lined.length, given.value);
  if (uneven.length > 0) return wrong(...uneven);
  return read({
    across: across!,
    labels: given.value.map((row) => row.label),
    series: lined.map((name, at) => ({
      name,
      values: given.value.map((row) => row.values[at]!),
    })),
  });
};

export const Chart = part({
  name: "Chart",
  description: `Numbers over time or across things, drawn with numbers on both axes and each value shown on hover: kind line or bars; up, the words for what the numbers count; columns, the heading of what runs along the bottom, then one heading for each line, at most ${CHART_SERIES}; rows, one for each place along the bottom, written as its words then a number for each line, as ["18 Nov", 40, 14]. At least 2 and at most ${CHART_ROWS} rows; a heading and a place along the bottom at most ${NAME_WORDS} words. Two lines or more are named in a key.`,
  props: z
    .object({
      name: words,
      kind: z.enum(CHART_KINDS),
      up: words,
      columns: given(columnsOf, '["Day", "Open at 9am"]'),
      rows: given(rowsOf, '[["18 Nov", 40], ["19 Nov", 37]]'),
    })
    .superRefine((props, context) => {
      const rows = rowsOf(props.rows);
      if (rows.kind === "read")
        unevenIn(props.columns.length - 1, rows.value).forEach((message) =>
          context.addIssue({ code: "custom", message }),
        );
    }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: lines(
      'root = Stack("stack", [open])',
      'open = Chart("Open PRs at 9am", "line", "PRs", ["Day", "Open at 9am", "Merged in 24h"], [["18 Nov", 40, 14], ["19 Nov", 37, 5], ["20 Nov", 50, 26], ["21 Nov", 44, 18], ["22 Nov", 39, 3], ["23 Nov", 41, 0], ["24 Nov", 46, 22]])',
    ),
    narrow: false,
  },
});
