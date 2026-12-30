import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { Palette } from "../../../../packages/view/src/index";
import { Leaf, windOf, type Look } from "./leaf";
import { WAITS } from "./waits";

afterEach(cleanup);

const WIND = windOf("t-moss");

test("the sidebar draws Tendy's sprout wearing the scarf of the Tendy in the row", () => {
  const sheetOf = (palette: Palette) =>
    render(
      <Leaf
        glyph={null}
        current={false}
        look="resting"
        palette={palette}
        ink=""
        wind={WIND}
      />,
    )
      .container.querySelector<HTMLElement>('[data-part="sprout"]')!
      .style.getPropertyValue("--sheet");
  const scarves = (
    [
      "role-1",
      "role-2",
      "role-3",
      "role-4",
      "role-5",
      "role-6",
      "home",
    ] as const
  ).map((palette) => /worn-(\w+)@2x/.exec(sheetOf(palette))?.[1]);
  expect(scarves).toEqual([
    "sage",
    "lavender",
    "ochre",
    "rose",
    "teal",
    "indigo",
    "blue",
  ]);
});

test("a selected sprout blows in the gusts immediately while working and stops on every other state, even mid-gust", () => {
  const sprout = (look: Look, current = true) => (
    <Leaf
      glyph={null}
      current={current}
      look={look}
      palette="role-1"
      ink="text-role-1-mark"
      wind={WIND}
    />
  );
  const view = render(sprout("working", false));
  const leaf = view.container.querySelector<HTMLElement>("[data-leaf]")!;
  const blows = () => leaf.hasAttribute("data-blowing");
  expect([leaf.dataset.look, blows()]).toEqual(["working", false]);
  for (const look of ["stuck", "resting", "waits", "working"] as const) {
    view.rerender(sprout("working"));
    expect(blows()).toBe(true);
    fireEvent.animationStart(leaf.firstElementChild!);
    view.rerender(sprout(look, look !== "working"));
    expect([leaf.dataset.look, blows()]).toEqual([look, false]);
  }
});

test("only a sprout that waits on you carries a dot, and the dot wears the colour of what waits on you", () => {
  const dots = (["waits", "working", "stuck", "resting"] as const).map(
    (look) =>
      render(
        <Leaf
          glyph={null}
          current={false}
          look={look}
          palette="role-1"
          ink="text-role-1-mark"
          wind={WIND}
        />,
      ).container.querySelector('[data-leaf] > [data-mark="waits"]')
        ?.className ?? null,
  );
  expect(dots).toEqual([WAITS.dot, null, null, null]);
});

test("a Tendy's sprout is drawn with the rhythm and the lead its id gives it, and a handful of Tendies each get their own", () => {
  const ids = ["t-moss", "t-fern", "t-sprig", "t-ember", "t-wren"];
  const leaf = render(
    <Leaf
      glyph={null}
      current={false}
      look="working"
      palette="role-1"
      ink="text-role-1-mark"
      wind={windOf("t-fern")}
    />,
  ).container.querySelector<HTMLElement>("[data-leaf]")!;
  expect([
    new Set(ids.map((id) => JSON.stringify(windOf(id)))).size,
    leaf.dataset.wind,
    leaf.style.getPropertyValue("--wind-lead"),
  ]).toEqual([
    ids.length,
    String(windOf("t-fern").rhythm),
    `-${windOf("t-fern").leadMs}ms`,
  ]);
});
