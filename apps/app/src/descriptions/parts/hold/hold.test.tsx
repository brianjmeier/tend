import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const HOLD =
  'root = Stack("stack", [Hold("t-pale-rush", "Thistle\'s migration of the charges table", "It drops a column three services still read.", @Do("Let Thistle run the migration of the charges table now."), @Do("Keep the migration held until the three services stop reading the column."))])';

test("a Hold shows the reviewer who holds it, read live, with what it holds and why", () => {
  const { view } = drawnLive(HOLD, fixture());
  const hold = within(
    view.getByRole("region", {
      name: "Safety reviewer for Thistle is holding Thistle's migration of the charges table",
    }),
  );
  expect(
    hold.queryAllByText(/Safety reviewer/).map((one) => one.textContent),
  ).toEqual(["Safety reviewer for Thistle"]);
  expect(
    hold.getByText("It drops a column three services still read."),
  ).toBeTruthy();
  expect(
    view.container.querySelector(
      '[data-sprite="role-5"][data-pose="attentive"]',
    ),
  ).not.toBeNull();
});

test("a Hold's presses only report what the description named, since no daemon call lifts or keeps a hold", () => {
  const { view, seen } = drawnLive(HOLD, fixture());
  fireEvent.click(view.getByRole("button", { name: "Let it go ahead" }));
  fireEvent.click(view.getByRole("button", { name: "Keep it held" }));
  expect(seen.said).toEqual([
    "Let Thistle run the migration of the charges table now.",
    "Keep the migration held until the three services stop reading the column.",
  ]);
  expect(seen.acts).toEqual([]);
});

test("a Hold by a reviewer who is not here draws one plain line", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Hold("t-nobody", "the migration", "It drops a column.", @Do("lift"), @Do("keep"))])',
    fixture(),
  );
  expect(view.queryByRole("button")).toBeNull();
  expect([
    view.container.querySelector("[data-unread]")?.textContent,
    view.queryByText("t-nobody"),
  ]).toEqual(["That Tendy is no longer there.", null]);
});

test("a Hold waits on the person, so it carries the waits mark once, and a Piece holding it adds none", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Piece("Drop legacy charge columns", "t-moss", "Written.", "", 0, 0, [Hold("t-pale-rush", "the migration", "It drops a column.", @Do("lift"), @Do("keep"))])])',
    fixture(),
  );
  const marks = [...view.container.querySelectorAll("[data-waits-mark]")];
  expect(
    marks.map((mark) => [
      mark.textContent,
      mark.className.includes("text-ink"),
      mark.querySelector("[data-alert-mark]")?.className.includes("bg-waits"),
    ]),
  ).toEqual([["Waits for your permission", true, true]]);
});

test("each of a Hold's presses is described by the whole sentence its Tendy is told", () => {
  const { view } = drawnLive(HOLD, fixture());
  expect(
    [
      view.getByRole("button", { name: "Let it go ahead" }),
      view.getByRole("button", { name: "Keep it held" }),
    ].map((press) => press.getAttribute("aria-describedby") !== null),
  ).toEqual([true, true]);
  expect(
    view.getByRole("button", {
      name: "Let it go ahead",
      description: "Let Thistle run the migration of the charges table now.",
    }),
  ).toBeTruthy();
  expect(
    view.getByRole("button", {
      name: "Keep it held",
      description:
        "Keep the migration held until the three services stop reading the column.",
    }),
  ).toBeTruthy();
});
