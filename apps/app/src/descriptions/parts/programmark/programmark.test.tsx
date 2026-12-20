import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { ProgramMark } from "../../../kit/program-mark";
import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

const shapeOf = (kind: string | null): string =>
  render(<ProgramMark kind={kind} size={16} />).container.innerHTML;

test("a ProgramMark draws the mark of its program kind in the text's colour, named by its name", () => {
  const view = drawnFrom(
    'root = Stack("row", [ProgramMark("claude-code", "Claude Code"), ProgramMark("a-new-program", "A new program")])',
  );
  const claude = view.getByRole("img", { name: "Claude Code" });
  expect([claude.className.includes("text-ink"), claude.innerHTML]).toEqual([
    true,
    shapeOf("claude-code"),
  ]);
  expect(view.getByRole("img", { name: "A new program" }).innerHTML).toBe(
    shapeOf(null),
  );
});
