import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import {
  BACKYARD,
  fixture,
  leftBehindFixture,
  snoozedFixture,
} from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import {
  drawnLive,
  drawnLiveAt,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const names = (view: ReturnType<typeof drawnLive>["view"]): readonly string[] =>
  view
    .getAllByRole("article")
    .map((plot) => within(plot).getByRole("heading").textContent ?? "");

test("Plots shows each garden growing directly inside the garden in view as a plot, and nothing deeper or beside", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plots("Growing here", "cards")])',
    fixture(),
  );
  expect(view.getByRole("heading", { name: "Growing here" })).toBeTruthy();
  expect(names(view)).toEqual(["Moss", "Fern"]);
  cleanup();
  const inside = drawnLiveAt(
    'root = Stack("stack", [Plots("Growing here", "cards")])',
    fixture(),
    TendyId.spelled("t-moss"),
  ).view;
  expect(names(inside)).toEqual(["Linden", "Rowan", "Willow", "Thistle"]);
});

test("a Backyard is a plot while its machine has a garden, and with nothing left there it is gone from the plots, their count and Working here", () => {
  const seenOn = (data: Data) => {
    const plots = drawnLive(
      'root = Stack("stack", [Plots("Growing here", "cards")])',
      data,
    ).view;
    const grown = [
      names(plots),
      plots.container.querySelector("[data-plots-count]")?.textContent,
    ];
    cleanup();
    const working = drawnLive(
      'root = Stack("stack", [Tendies("Working here")])',
      data,
    ).view;
    const cards = working.queryByRole("heading", { name: "Backyard" });
    cleanup();
    return [...grown, cards !== null];
  };
  const left = leftBehindFixture();
  expect([seenOn(snoozedFixture()), seenOn(left)]).toEqual([
    [["Moss", "Fern", "Backyard"], "3", true],
    [["Moss", "Fern"], "2", false],
  ]);
  const alone = {
    ...left,
    tendies: left.tendies.filter(
      (one) => one.parent === null || one.id === BACKYARD,
    ),
  };
  const { view } = drawnLive(
    'root = Stack("stack", [Plots("Growing here", "cards")])',
    alone,
  );
  expect([
    view.container.querySelector("[data-plots-count]")?.textContent,
    view.getByText("Nothing grows here yet.").tagName,
  ]).toEqual(["0", "P"]);
});

test("each plot carries one line per question waiting inside it, at the plot's own level, and the plot itself steps in", () => {
  const { view, seen } = drawnLive(
    'root = Stack("stack", [Plots("Growing here", "cards")])',
    fixture(),
  );
  const moss = within(view.getAllByRole("article")[0]!);
  expect(
    moss
      .getAllByRole("button", { name: / asks: / })
      .map((one) => one.textContent),
  ).toEqual([
    "Linden asks: Cap per endpoint, or per plan?",
    "Maple asks: Let Maple run bun install?",
  ]);
  fireEvent.click(moss.getByRole("button", { name: "Moss" }));
  expect(seen.acts).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") },
    },
  ]);
});

test("the person switches the plots between cards and rows, starting where the description says, and that tells nobody", () => {
  const { view, seen } = drawnLive(
    'root = Stack("stack", [Plots("Growing here", "rows")])',
    fixture(),
  );
  const shown = () =>
    view.container.querySelector("[data-plots]")?.getAttribute("data-plots");
  expect([
    shown(),
    view.getByRole("radio", { name: "Rows" }).getAttribute("aria-checked"),
  ]).toEqual(["rows", "true"]);
  fireEvent.click(view.getByRole("radio", { name: "Cards" }));
  expect([shown(), seen.said, seen.acts]).toEqual(["cards", [], []]);
});

test("a garden with nothing growing inside says so", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Plots("Growing here", "cards")])',
    fixture(),
    TendyId.spelled("t-reed"),
  );
  expect(view.getByText("Nothing grows here yet.")).toBeTruthy();
});

test("cards fill the room at the plot's own width, as many across as fit", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plots("Growing here", "cards")])',
    fixture(),
  );
  expect(
    view.container.querySelector("[data-plots]")!.className.split(" "),
  ).toContain(
    "grid-cols-[repeat(auto-fill,minmax(min(var(--container-plot),100%),1fr))]",
  );
});

test("the heading carries a quiet count of what grows here on every screen, and on touch cards or rows is chosen by glyph, each still named in words", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plots("Growing here", "cards")])',
    fixture(),
  );
  const count =
    view.container.querySelector<HTMLElement>("[data-plots-count]")!;
  const glyphs = view
    .getAllByRole("radio")
    .map((one) => [
      one.getAttribute("aria-label") ?? one.textContent,
      [...one.querySelectorAll("svg")].map((glyph) => glyph.dataset.glyph),
      one
        .querySelector("[data-words]")
        ?.className.split(" ")
        .includes("touch:sr-only"),
    ]);
  expect([
    count.textContent,
    count.className.split(" ").includes("hidden"),
    glyphs,
  ]).toEqual([
    "2",
    false,
    [
      ["Cards", ["grid"], true],
      ["Rows", ["list"], true],
    ],
  ]);
});

test("an empty garden offers a direct start instead of a switch between empty layouts", () => {
  const garden = TendyId.spelled("t-reed");
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Plots("Growing here", "cards")])',
    fixture(),
    garden,
  );
  expect(
    view.queryByRole("radiogroup", { name: "Show gardens as" }),
  ).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "New Tendy" }));
  expect(seen.acts).toEqual([{ kind: "spawn", parent: garden }]);
});
