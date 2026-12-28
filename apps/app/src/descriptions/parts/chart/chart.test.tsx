import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";
import { scaleOf } from "./chart";

const chartIn = (
  view: ReturnType<typeof drawnFrom>,
  name: string,
): HTMLElement =>
  view.getByRole("heading", { name }).closest<HTMLElement>("[data-chart]")!;

afterEach(cleanup);

const OPEN =
  'Chart("Open PRs at 9am", "line", "PRs", ["Day", "Open at 9am", "Merged in 24h"], [["18 Nov", 40, 14], ["19 Nov", 37, 5], ["20 Nov", 50, 26]])';

describe("a Chart", () => {
  test("draws a line for each column after the first, each point naming its place, line and value on hover, with a key", () => {
    const view = drawnFrom(`root = Stack("stack", [${OPEN}])`);
    const chart = chartIn(view, "Open PRs at 9am");
    const lines = [...chart.querySelectorAll("[data-series]")];
    expect(
      lines.map((one) => [
        one.getAttribute("data-series"),
        one.querySelectorAll("polyline").length,
        [...one.querySelectorAll("title")].map((title) => title.textContent),
      ]),
    ).toEqual([
      [
        "Open at 9am",
        1,
        [
          "18 Nov · Open at 9am: 40",
          "19 Nov · Open at 9am: 37",
          "20 Nov · Open at 9am: 50",
        ],
      ],
      [
        "Merged in 24h",
        1,
        [
          "18 Nov · Merged in 24h: 14",
          "19 Nov · Merged in 24h: 5",
          "20 Nov · Merged in 24h: 26",
        ],
      ],
    ]);
    expect([
      chart.getAttribute("data-chart"),
      within(chart).getByText("PRs by Day").tagName,
      [...chart.querySelectorAll("li")].map((one) => one.textContent),
    ]).toEqual(["line", "P", ["Open at 9am", "Merged in 24h"]]);
  });

  test("the key and the line use square marks, including both endpoints", () => {
    const view = drawnFrom(`root = Stack("stack", [${OPEN}])`);
    const chart = chartIn(view, "Open PRs at 9am");
    expect(chart.querySelectorAll("[data-series] rect title")).toHaveLength(6);
    for (const mark of chart.querySelectorAll("rect")) {
      expect(mark.getAttribute("width")).toBe(mark.getAttribute("height"));
      expect(mark.hasAttribute("rx")).toBe(false);
    }
  });

  test("as bars, draws one bar for each value", () => {
    const view = drawnFrom(
      `root = Stack("stack", [${OPEN.replace('"line"', '"bars"')}])`,
    );
    expect(
      chartIn(view, "Open PRs at 9am").querySelectorAll("rect title").length,
    ).toBe(6);
  });

  test("reads to a screen reader as one picture that says every value, with no hidden words drawn under it", () => {
    const view = drawnFrom(`root = Stack("stack", [${OPEN}])`);
    expect([
      view.getByRole("img").getAttribute("aria-label"),
      view.queryAllByRole("table").length,
    ]).toEqual([
      "Open PRs at 9am, PRs: 18 Nov · Open at 9am: 40; 19 Nov · Open at 9am: 37; 20 Nov · Open at 9am: 50; 18 Nov · Merged in 24h: 14; 19 Nov · Merged in 24h: 5; 20 Nov · Merged in 24h: 26",
      0,
    ]);
  });
});

describe("its scale", () => {
  test("starts at zero and steps by 1, 2 or 5 times a power of ten to just past the largest value", () => {
    expect([
      scaleOf([40, 37, 72]).ticks,
      scaleOf([0.3, 0.7]).ticks,
      scaleOf([0, 0]).ticks,
    ]).toEqual([
      [0, 20, 40, 60, 80],
      [0, 0.2, 0.4, 0.6, 0.8],
      [0, 0.5],
    ]);
  });

  test("reaches below zero when a value does, and up to zero when every value is below it", () => {
    expect([scaleOf([-12, 30]).ticks, scaleOf([-5, -3]).ticks]).toEqual([
      [-20, 0, 20, 40],
      [-6, -4, -2, 0],
    ]);
  });
});
