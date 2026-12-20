import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Terminal shows its name over the lines it was given, as they were written", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Terminal("Replaying Tuesday", ["$ replay --day tue", "412 orders replayed"])])',
  );
  const output = view.getByLabelText("Replaying Tuesday, its output");
  expect(output.tagName).toBe("PRE");
  expect(output.textContent).toBe("$ replay --day tue\n412 orders replayed");
  expect(view.getByText("Replaying Tuesday")).toBeTruthy();
});

test("a Terminal's lines sit on the terminal colour in its own ink, and one with no lines says so in its quieter ink", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Terminal("Replaying", ["$ replay"]), Terminal("Waiting", [])])',
  );
  const [printed, empty] = [
    view.getByLabelText("Replaying, its output"),
    view.getByLabelText("Waiting, its output"),
  ];
  expect([
    printed.className.includes("bg-terminal"),
    printed.className.includes("text-terminal-ink"),
    empty.textContent,
    empty.querySelector(".text-terminal-muted")?.textContent,
  ]).toEqual([true, true, "Nothing printed yet.", "Nothing printed yet."]);
});
