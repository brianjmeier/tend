import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Column holds what is put in it under its name and how many it holds, and an empty one says so", () => {
  const view = drawnFrom(
    'root = Stack("row", [Column("Doing", [Text("In a column")], "plain"), Column("Done", [], "plain")])',
  );
  expect(
    within(view.getByRole("region", { name: "Doing 1" })).getByText(
      "In a column",
    ),
  ).toBeTruthy();
  expect(
    within(view.getByRole("region", { name: "Done 0" })).getByText(
      "Nothing here.",
    ),
  ).toBeTruthy();
});

test("a Column whose every child was refused says so like an empty one, and counts none", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Column("Doing", [Title(3), Badge("Late", "red")], "plain")])',
  );
  expect(
    within(view.getByRole("region", { name: "Doing 0" })).getByText(
      "Nothing here.",
    ),
  ).toBeTruthy();
});

test("a Column is edged in the line colour and fills nothing of its own, so it reads the same on the page and in a note's card, in both appearances", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Column("Doing", [], "plain")])',
  );
  const look = view
    .getByRole("region", { name: "Doing 0" })
    .className.split(" ");
  expect([
    look.includes("border-line"),
    look.filter((name) => name.startsWith("bg-")),
  ]).toEqual([true, []]);
});

test("a Column whose tone is waits wears it as a row does, a needs-you dot and the waits word in its heading and a stronger line, never a coloured edge, and counts like any other", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Column("Waits on you", [], "waits"), Column("Landed", [], "plain")])',
  );
  const waits = view.getByRole("region", { name: "Waits on you 0" });
  const plain = view.getByRole("region", { name: "Landed 0" });
  const look = (one: HTMLElement) => one.className.split(" ");
  const count = (one: HTMLElement) => within(one).getByText("0").className;
  expect([
    waits.hasAttribute("data-waits"),
    plain.hasAttribute("data-waits"),
    look(waits).includes("border-line-strong"),
    look(waits).filter((name) => name.includes("waits")),
    waits.querySelector('[data-state="needs"]') !== null,
    plain.querySelector("[data-state]"),
    within(waits).getByRole("heading").className.includes("text-waits-text"),
    count(waits) === count(plain),
  ]).toEqual([true, false, true, [], true, null, true, true]);
});
