import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Tab with nothing that draws says so in its pane", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Tabs("Settings", [Tab("Phone", [Badge("Late", "red")])])])',
  );
  expect(view.getByRole("tabpanel").textContent).toBe("Nothing here.");
});
