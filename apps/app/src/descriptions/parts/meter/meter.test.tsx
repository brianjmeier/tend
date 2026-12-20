import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import {
  drawnFrom,
  problemsOf,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Meter shows its words beside a bar that says how far along it is", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Meter("11 of 12 checks green", 11, 12)])',
  );
  const bar = view.getByRole("progressbar", { name: "11 of 12 checks green" });
  expect([
    bar.getAttribute("aria-valuenow"),
    bar.getAttribute("aria-valuemax"),
  ]).toEqual(["11", "12"]);
  expect(view.getByText("11 of 12 checks green")).toBeTruthy();
});

test("a Meter past its end is drawn full and says the count it was given", () => {
  const view = drawnFrom('root = Stack("stack", [Meter("13 of 12", 13, 12)])');
  expect(view.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
    "12",
  );
  expect(problemsOf(view)).toEqual([]);
});
