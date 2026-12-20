import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Record says what happened, when, and each reference it has", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Record("Currency rounding audit landed on main", "10:42", ["#479", "#480"])])',
  );
  expect(
    view.getByText("Currency rounding audit landed on main", { exact: false }),
  ).toBeTruthy();
  expect(view.getByText("10:42").tagName).toBe("TIME");
  expect([view.getByText("#479"), view.getByText("#480")].every(Boolean)).toBe(
    true,
  );
});

test("a Record's time sits beside its sentence, not pushed to the far end of a wide row", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Record("Landed", "10:42", [])])',
  );
  const sentence = view.getByText("Landed");
  expect([
    sentence.nextElementSibling?.tagName,
    sentence.className.split(" ").includes("flex-1"),
  ]).toEqual(["TIME", false]);
});

test("a Record's time flows inside its paragraph after its references rather than floating flush right on a wrapped line", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Record("Currency rounding audit landed on main", "10:42", ["#479"])])',
  );
  const time = view.getByText("10:42");
  const ref = view.getByText("#479");
  expect(time.parentElement?.tagName).toBe("P");
  expect(ref.nextElementSibling).toBe(time);
});
