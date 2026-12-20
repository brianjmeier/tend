import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Markdown in a Sheet draws its headings, lists and code as the page draws Markdown", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Sheet("How to run a relay", @Do("Close how to run a relay."), [Markdown("# Run a relay\\n\\n- Pick a machine the phone reaches.\\n- Start it with `bun run relay`.")])])',
  );
  const sheet = view.getByRole("dialog", { name: "How to run a relay" });
  expect(
    within(sheet).getByRole("heading", { name: "Run a relay" }),
  ).toBeTruthy();
  expect(
    within(sheet)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([
    "Pick a machine the phone reaches.",
    "Start it with bun run relay.",
  ]);
  expect(within(sheet).getByText("bun run relay").tagName).toBe("CODE");
});
