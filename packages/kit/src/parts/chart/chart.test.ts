import { describe, expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { CHART_MOST, CHART_ROWS, CHART_SERIES, chartOf } from "./chart";

const chart = (columns: string, rows: string, kind = "line") =>
  inStack(`Chart("Open PRs", "${kind}", "PRs", ${columns}, ${rows})`);

const days = (count: number, lined = 1): string =>
  JSON.stringify(
    Array.from({ length: count }, (_, at) => [
      `day ${at}`,
      ...Array.from({ length: lined }, () => at),
    ]),
  );

describe("a Chart", () => {
  test("takes what runs along the bottom and one column for each line, drawn as a line or as bars", () => {
    expect([
      said(
        chart(
          '["Day", "Open", "Merged"]',
          '[["18 Nov", 40, 14], ["19 Nov", 37, 5]]',
        ),
      ),
      said(
        chart('["Day", "Open"]', '[["18 Nov", 40], ["19 Nov", -3.5]]', "bars"),
      ),
    ]).toEqual([[], []]);
    expect(
      said(chart('["Day", "Open"]', '[["18 Nov", 40], ["19 Nov", 37]]', "pie"))
        .length,
    ).toBe(1);
  });

  test("reads its rows into one series for each column after the first", () => {
    expect(
      chartOf(
        ["Day", "Open", "Merged"],
        [
          ["18 Nov", 40, 14],
          ["19 Nov", 37, 5],
        ],
      ),
    ).toEqual({
      kind: "read",
      value: {
        across: "Day",
        labels: ["18 Nov", "19 Nov"],
        series: [
          { name: "Open", values: [40, 37] },
          { name: "Merged", values: [14, 5] },
        ],
      },
    });
  });

  test(`refuses fewer than two columns or more than ${CHART_SERIES} lines`, () => {
    expect(said(chart('["Day"]', '[["18 Nov", 1], ["19 Nov", 2]]'))).toEqual([
      'In root, Chart "columns": a chart has at least two columns, each a heading of words: what runs along the bottom, then one for each line',
    ]);
    expect(
      said(
        chart(
          JSON.stringify([
            "Day",
            ...Array.from({ length: CHART_SERIES }, (_, at) => `L${at}`),
          ]),
          days(2, CHART_SERIES),
        ),
      ),
    ).toEqual([]);
    expect(
      said(
        chart(
          JSON.stringify([
            "Day",
            ...Array.from({ length: CHART_SERIES + 1 }, (_, at) => `L${at}`),
          ]),
          days(2, CHART_SERIES + 1),
        ),
      ),
    ).toEqual([
      `In root, Chart "columns": a chart draws at most ${CHART_SERIES} lines, so at most ${CHART_SERIES + 1} columns, and this one has ${CHART_SERIES + 2}`,
    ]);
  });

  test(`refuses fewer than two rows or more than ${CHART_ROWS}`, () => {
    expect(said(chart('["Day", "Open"]', days(1)))).toEqual([
      'In root, Chart "rows": a chart holds at least two rows, one for each place along the bottom',
    ]);
    expect(said(chart('["Day", "Open"]', days(CHART_ROWS)))).toEqual([]);
    expect(said(chart('["Day", "Open"]', days(CHART_ROWS + 1)))).toEqual([
      `In root, Chart "rows": a chart holds at most ${CHART_ROWS} rows, and this one holds ${CHART_ROWS + 1}`,
    ]);
  });

  test("refuses a row that is not words then numbers, and a row whose numbers do not match the lines, once each", () => {
    expect(
      said(chart('["Day", "Open"]', '[["18 Nov", "40"], ["19 Nov", 37]]')),
    ).toEqual([
      'In root, Chart "rows": after its place along the bottom, row 1 holds only numbers, and this one is ["18 Nov","40"]',
    ]);
    expect(
      said(
        chart(
          '["Day", "Open", "Merged"]',
          '[["18 Nov", 40], ["19 Nov", 37, 5]]',
        ),
      ),
    ).toEqual([
      "In root, Chart row 1 holds 1 number, and the chart draws 2 lines: give each row one number for each column after the first",
    ]);
  });

  test("refuses two columns of one heading, since each line is named by its heading", () => {
    expect(
      said(
        chart(
          '["Day", "Open", "Open"]',
          '[["18 Nov", 40, 14], ["19 Nov", 37, 5]]',
        ),
      ),
    ).toEqual([
      'In root, Chart "columns": two columns are headed "Open": give each column its own heading',
    ]);
  });

  test(`refuses a number past ${CHART_MOST} either side of zero`, () => {
    expect(
      said(
        chart(
          '["Day", "Open"]',
          `[["18 Nov", ${CHART_MOST}], ["19 Nov", -${CHART_MOST}]]`,
        ),
      ),
    ).toEqual([]);
    expect(
      said(chart('["Day", "Open"]', '[["18 Nov", 1e300], ["19 Nov", 1]]')),
    ).toEqual([
      `In root, Chart "rows": a chart's numbers are at most ${CHART_MOST} either side of zero, and row 1 holds one past that, and this one is ["18 Nov",1e+300]`,
    ]);
  });
});
