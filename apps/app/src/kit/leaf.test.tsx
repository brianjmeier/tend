import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { Palette } from "../../../../packages/view/src/index";
import { Leaf, type Look } from "./leaf";

afterEach(cleanup);

test("the sidebar draws Tendy's sprout wearing the scarf of the Tendy in the row, and the house for Home", () => {
  const sheetOf = (palette: Palette) =>
    render(
      <Leaf
        glyph="sprout"
        current={false}
        look="resting"
        palette={palette}
        ink=""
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
  const house = render(
    <Leaf
      glyph="home"
      current={false}
      look="resting"
      palette="home"
      ink="text-home-mark"
    />,
  ).container.querySelector("[data-leaf]")!;
  expect([
    scarves,
    house.querySelector('[data-part="house"] svg') !== null,
    house.querySelector('[data-part="sprout"]'),
  ]).toEqual([
    ["sage", "lavender", "ochre", "rose", "teal", "indigo", "blue"],
    true,
    null,
  ]);
});

test("a selected sprout sways immediately while working and stops on every other state, even mid-gust", () => {
  const sprout = (look: Look, current = true) => (
    <Leaf
      glyph="sprout"
      current={current}
      look={look}
      palette="role-1"
      ink="text-role-1-mark"
    />
  );
  const view = render(sprout("working", false));
  const leaf = view.container.querySelector<HTMLElement>("[data-leaf]")!;
  const sways = () => leaf.hasAttribute("data-swaying");
  expect([leaf.dataset.look, sways()]).toEqual(["working", false]);
  for (const look of ["stuck", "resting", "waits", "working"] as const) {
    view.rerender(sprout("working"));
    expect(sways()).toBe(true);
    fireEvent.animationStart(leaf.firstElementChild!);
    view.rerender(sprout(look, look !== "working"));
    expect([leaf.dataset.look, sways()]).toEqual([look, false]);
  }
});

test("Home never sways, even while selected and working", () => {
  const house = render(
    <Leaf
      glyph="home"
      current
      look="working"
      palette="home"
      ink="text-home-mark"
    />,
  );
  expect(house.container.querySelector("[data-swaying]")).toBeNull();
});
