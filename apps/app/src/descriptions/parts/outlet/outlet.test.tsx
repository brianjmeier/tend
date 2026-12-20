import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("an Outlet in a Shell's body draws what the page seats there", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Shell([Outlet()])])',
    fixture(),
  );
  expect(
    within(view.getByRole("main")).getByText("The page's own"),
  ).toBeTruthy();
});
