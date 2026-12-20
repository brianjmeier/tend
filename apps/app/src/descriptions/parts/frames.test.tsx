import "../../../test-support/dom";

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, test } from "bun:test";

import {
  drawnOnCanvas,
  pressingPorts,
} from "../../../test-support/descriptions/seen";
import { Surface } from "../description";

afterEach(cleanup);

const GROUPED =
  'Diagram("Store", "flow", [Group("daemon", "Daemon", "same", [Node("store", "State store", [], "", "same")])])';

const framesAround = (text: string, onCanvas: boolean): number => {
  const view = onCanvas
    ? drawnOnCanvas(text, { width: 1400, height: 900 }, () => null)
    : render(<Surface text={text} ports={pressingPorts(() => {})} />);
  let frames = 0;
  for (
    let at =
      view.container.querySelector('[data-diagram-group="daemon"]')
        ?.parentElement ?? null;
    at !== null;
    at = at.parentElement
  ) {
    if (at.classList.contains("border")) frames += 1;
  }
  cleanup();
  return frames;
};

const DRAWINGS = {
  "a diagram on its own": `root = Stack("stack", [${GROUPED}])`,
  "a diagram in a card": `root = Stack("stack", [Card([${GROUPED}])])`,
  "a diagram in a compare": `root = Stack("stack", [Compare("Store", [Side("Before", "plain", [${GROUPED}]), Side("After", "good", [${GROUPED}])])])`,
  "a diagram in a compare in a card": `root = Stack("stack", [Card([Compare("Store", [Side("Before", "plain", [${GROUPED}]), Side("After", "good", [${GROUPED}])])])])`,
  "a diagram in a branch": `root = Stack("stack", [Branches("Options", "options", [Branch("A", "", "", [${GROUPED}]), Branch("B", "", "", [${GROUPED}])])])`,
  "a diagram in a branch in a card": `root = Stack("stack", [Card([Branches("Options", "options", [Branch("A", "", "", [${GROUPED}]), Branch("B", "", "", [${GROUPED}])])])])`,
} as const;

test("side by side on a desktop canvas does not depend on a missing query container", () => {
  const text =
    'root = Stack("stack", [Compare("Versions", [Side("A", "plain", [Text("A")]), Side("B", "good", [Text("B")])]), Split("equal", [Text("First"), Text("Second")]), Branches("Options", "options", [Branch("C", "", "", [Text("C")]), Branch("D", "", "", [Text("D")])])])';
  const view = drawnOnCanvas(text, { width: 1400, height: 900 }, () => null);
  fireEvent.click(
    view.getByRole("button", { name: "Compare two branches side by side" }),
  );
  const grids = ["compare", "split", "branches"].map((name) =>
    view.container
      .querySelector(`[data-${name}] > .grid`)
      ?.classList.contains("grid-cols-2"),
  );
  expect(grids).toEqual([true, true, true]);
});

test("a group in a diagram has exactly one framed box around it, however deep the diagram is held, in a column and on a canvas", () => {
  const seen = Object.fromEntries(
    Object.entries(DRAWINGS).map(([name, text]) => [
      name,
      [framesAround(text, false), framesAround(text, true)],
    ]),
  );
  expect(seen).toEqual(
    Object.fromEntries(Object.keys(DRAWINGS).map((name) => [name, [1, 1]])),
  );
});
