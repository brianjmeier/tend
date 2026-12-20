import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("Says draws the Tendy's sentence as it was written", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Says("Two gardens growing. One question waits on you.")])',
  );
  expect(
    view.getByText("Two gardens growing. One question waits on you.").tagName,
  ).toBe("P");
});
