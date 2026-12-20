import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Busy says what it waits on, is marked busy, and draws the lines still to come without moving", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Busy("Reading 340 services", 3)])',
  );
  const busy = view.getByText("Reading 340 services").closest("[aria-busy]");
  expect(busy?.getAttribute("aria-busy")).toBe("true");
  expect(busy?.querySelectorAll("[data-busy-line]").length).toBe(3);
  expect(busy?.querySelector("[class*=animate]")).toBeNull();
});
