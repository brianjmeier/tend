import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a ReadField shows its value under its name and offers nothing to change", () => {
  const view = drawnFrom(
    'root = Stack("stack", [ReadField("Started from", "The lead template")])',
  );
  expect(view.getByText("Started from")).toBeTruthy();
  expect(view.getByText("The lead template")).toBeTruthy();
  expect(view.queryAllByRole("button")).toEqual([]);
  expect(view.queryAllByRole("textbox")).toEqual([]);
});
