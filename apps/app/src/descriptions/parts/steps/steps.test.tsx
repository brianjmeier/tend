import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("a Steps in a Sidebar stands in the bar where the Sidebar folds away, beside Gardens, and not in its column", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Shell([Sidebar("Gardens", [Jump("Jump"), Steps(), Gardens("Gardens")]), Outlet()])])',
    fixture(),
  );
  const bar = view.container.querySelector<HTMLElement>("[data-shell-top]")!;
  expect([
    within(bar).queryByText("The pane's steps") !== null,
    within(bar).queryByRole("button", { name: "Gardens" }) !== null,
  ]).toEqual([true, true]);
  expect(
    within(view.getByRole("navigation", { name: "Gardens" })).queryByText(
      "The pane's steps",
    ),
  ).toBeNull();
});
