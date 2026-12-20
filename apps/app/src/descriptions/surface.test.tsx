import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { KIT } from "../../../../packages/kit/src/index";
import {
  drawnFrom,
  pressingPorts,
  problemsOf,
} from "../../test-support/descriptions/seen";
import { Surface } from "./description";

afterEach(cleanup);

const drawnAlone = (text: string): readonly string[] => {
  const said = console.error;
  const errors: string[] = [];
  console.error = (...args: unknown[]) =>
    void errors.push(
      args
        .map((arg) => (arg instanceof Error ? arg.message : String(arg)))
        .join(" ")
        .slice(0, 160),
    );
  try {
    const view = render(
      <Surface
        text={text}
        ports={{ ...pressingPorts(() => {}), writer: "tend" }}
      />,
    );
    return [...problemsOf(view), ...errors];
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  } finally {
    console.error = said;
    cleanup();
  }
};

test("every kit part's sample is drawn through Surface with nothing around it but its ports", () => {
  expect(
    KIT.map((part) => [part.name, drawnAlone(part.sample.text)]).filter(
      ([, thrown]) => thrown!.length > 0,
    ),
  ).toEqual([]);
});

test("a Tendy's description that already names Archived or Reports draws the refusal in their place, and the rest of it", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Title("Kept"), Archived("Everything ended"), Reports("Every daemon")])',
  );
  expect([
    view.getByText("Kept").textContent,
    view.container.querySelector("[data-page-header]"),
    problemsOf(view),
  ]).toEqual([
    "Kept",
    null,
    [
      "In root, Archived belongs to Tend's own screens, so a garden's description cannot name it and it is left out",
      "In root, Reports belongs to Tend's own screens, so a garden's description cannot name it and it is left out",
    ],
  ]);
});

test("a Tendy's description that names Settings draws it as a part the kit does not have, and not even the line that says where settings open", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Title("Kept"), Settings("Every setting")])',
  );
  expect([
    view.getByText("Kept").textContent,
    view.container.querySelector("[data-settings-elsewhere]"),
    problemsOf(view).map((problem) =>
      problem.startsWith('In root, Settings Unknown component "Settings"'),
    ),
  ]).toEqual(["Kept", null, [true]]);
});
