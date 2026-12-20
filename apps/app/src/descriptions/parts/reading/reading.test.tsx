import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Reading shows its name, value and note, and a line of where it has been when it has two points or more", () => {
  const view = drawnFrom(
    'root = Stack("row", [Reading("Payment queue", "12 waiting", "Drains in under a minute", [2, 4, 3]), Reading("Builders working", "24", "Six per batch", [])])',
  );
  const queue = view.getByRole("group", { name: "Payment queue" });
  expect(within(queue).getByText("12 waiting")).toBeTruthy();
  expect(within(queue).getByText("Drains in under a minute")).toBeTruthy();
  expect(queue.querySelector("polyline")).not.toBeNull();
  expect(
    view
      .getByRole("group", { name: "Builders working" })
      .querySelector("polyline"),
  ).toBeNull();
});

test("a Reading's value is set in the figure voice, larger than the page heading", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Reading("Orders", "412", "today", [])])',
  );
  expect(view.getByText("412").className).toContain("text-figure");
});
