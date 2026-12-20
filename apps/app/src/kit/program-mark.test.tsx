import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { KINDS } from "../../../../packages/programs/src/entries";
import { markOf, PLAIN } from "../../test-support/program-marks";
import { ProgramMark } from "./program-mark";

afterEach(cleanup);

const drawnOf = (kind: string | null): SVGElement => {
  const view = render(<ProgramMark kind={kind} size={14} />);
  const drawn = view.container.querySelector("svg");
  if (drawn === null) throw new Error(`no drawing for ${kind}`);
  return drawn;
};

describe("a program's mark", () => {
  test("each kind the adapter registry has gets a mark of its own, none of them the plain glyph", () => {
    const marks = KINDS.map(markOf);
    expect(new Set(marks).size).toBe(KINDS.length);
    for (const mark of marks) expect(mark).not.toBe(PLAIN);
  });

  test("a kind Tend has no mark for gets the plain glyph, the same for every such kind", () => {
    expect(markOf("my-own-agent")).toBe(PLAIN);
    expect(markOf("another")).toBe(PLAIN);
  });

  test("every mark is drawn in the colour of the text beside it and hidden from screen readers", () => {
    for (const kind of [...KINDS, "my-own-agent"]) {
      const drawn = drawnOf(kind);
      expect(drawn.getAttribute("aria-hidden")).toBe("true");
      expect(drawn.getAttribute("width")).toBe("14");
      expect(drawn.querySelector("style")).toBeNull();
      const colours = [drawn, ...drawn.querySelectorAll("path")]
        .flatMap((part) => [
          part.getAttribute("fill"),
          part.getAttribute("stroke"),
        ])
        .filter((one) => one !== null && one !== "none");
      expect(new Set(colours)).toEqual(new Set(["currentColor"]));
    }
  });
});
