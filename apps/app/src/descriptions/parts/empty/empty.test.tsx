import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("an Empty says there is nothing here under its title", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Empty("Nothing is growing here yet", "Say the word, and I begin.")])',
  );
  expect(
    view.getByRole("heading", { name: "Nothing is growing here yet" }),
  ).toBeTruthy();
  expect(view.getByText("Say the word, and I begin.")).toBeTruthy();
  expect(view.container.querySelector("svg")!.dataset.glyph).toBe("sprout");
});
