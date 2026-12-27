import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { TendyId } from "../../../../packages/protocol/src/index";
import { tendyRefsOf, withTendyChips } from "./tendy-refs";

afterEach(cleanup);

test("a large roster still links the last Tendy by name and by id", () => {
  const roster = Array.from({ length: 12000 }, (_, i) => ({
    id: TendyId.spelled(
      `t-00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
    ),
    name: `Build review for the latest changes to the conversation ${i}`,
  }));
  const last = roster.at(-1)!;
  const refs = tendyRefsOf(roster, () => {});
  const text = `Ask ${last.name}, or ${last.id}.`;
  const view = render(<>{withTendyChips(text, "word", refs)}</>);
  expect(
    view
      .getAllByRole("button", { name: `Open ${last.name}'s garden` })
      .map((chip) => chip.getAttribute("data-tendy-ref")),
  ).toEqual([last.id, last.id]);
  expect(view.container.textContent).toBe(`Ask ${last.name}, or ${last.name}.`);
});

test("a longer name needs its own word boundary and adjacent marks stay with the chip", () => {
  const refs = tendyRefsOf(
    [
      { id: TendyId.spelled("t-short"), name: "Élan" },
      { id: TendyId.spelled("t-long"), name: "Élan 🌱" },
      { id: TendyId.spelled("t-math"), name: "Σ.+" },
    ],
    () => {},
  );
  const text = "𐐷Élan Élan𝟙 Élan-x x_Élan 🪴Élan 🌱!” “Élan 🌱s (Σ.+).";
  const view = render(<>{withTendyChips(text, "word", refs)}</>);
  expect(
    view
      .getAllByRole("button")
      .map((chip) => [
        chip.getAttribute("data-tendy-ref"),
        chip.parentElement?.textContent,
      ]),
  ).toEqual([
    ["t-long", "🪴Élan 🌱!”"],
    ["t-short", "“Élan"],
    ["t-math", "(Σ.+)."],
  ]);
  expect(view.container.textContent).toBe(text);
});

test("a mark can open a name or be part of one, and an id takes precedence over a name", () => {
  const refs = tendyRefsOf(
    [
      { id: TendyId.spelled("t-tree"), name: "Oak" },
      { id: TendyId.spelled("t-prefixed"), name: "@Oak" },
      { id: TendyId.spelled("t-literal"), name: "@Elm" },
      { id: TendyId.spelled("t-shadow"), name: "t-tree" },
    ],
    () => {},
  );
  const text = "@Oak, @Elm and t-tree";
  const view = render(<>{withTendyChips(text, "word", refs)}</>);
  expect(
    view
      .getAllByRole("button")
      .map((chip) => chip.getAttribute("data-tendy-ref")),
  ).toEqual(["t-tree", "t-literal", "t-tree"]);
  expect(view.container.textContent).toBe("@Oak, @Elm and Oak");
});

test("keep up to three trailing characters with a chip, or just the first of a longer run", () => {
  const refs = tendyRefsOf(
    [
      { id: TendyId.spelled("t-oak"), name: "Oak" },
      { id: TendyId.spelled("t-fern"), name: "🌱Fern" },
      // A longer candidate ends halfway through the chestnut.
      { id: TendyId.spelled("t-partial"), name: "Oak\uD83C" },
    ],
    () => {},
  );
  const text = "Oak🌰🌰🌰 Oak🌰🌰🌰🌰 Oak,🌱Fern. Oak\uD830\uFE0Fabcd";
  const view = render(<>{withTendyChips(text, "word", refs)}</>);
  expect(
    view
      .getAllByRole("button")
      .map((chip) => [
        chip.getAttribute("data-tendy-ref"),
        chip.closest(".whitespace-nowrap")?.textContent,
      ]),
  ).toEqual([
    ["t-oak", "Oak🌰🌰🌰"],
    ["t-oak", "Oak🌰"],
    ["t-oak", "Oak,"],
    ["t-fern", "🌱Fern."],
    ["t-oak", "Oak\uD830"],
  ]);
  expect(view.container.textContent).toBe(text);
});
