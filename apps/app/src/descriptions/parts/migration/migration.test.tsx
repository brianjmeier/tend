import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { Migration } from "../../../../../../packages/kit/src/parts/migration/migration";
import { diagramOf } from "../../../../../../packages/kit/src/parts/diagram/diagram";
import { partsIn } from "../../../../../../packages/kit/src/presses";
import {
  drawnFrom,
  drawnOnCanvas,
  problemsOf,
} from "../../../../test-support/descriptions/seen";
import { railsOf } from "./schema-column";

afterEach(cleanup);

const fieldsOf = (box: Element) =>
  [...box.querySelectorAll("[data-field-change]")].map((row) => [
    row.getAttribute("data-field-change"),
    row.textContent,
  ]);

const PLOTS = '[data-diagram-entity="plot"]';

const inRoomOf = (width: number, text = Migration.sample.text) =>
  drawnOnCanvas(text, { width: 320, height: 600 }, (element) =>
    element.hasAttribute("data-migration") ? { width, height: 0 } : null,
  );

test("a Migration draws its tables with only the fields that differ marked, its risk, and what it leaves out", () => {
  const view = drawnFrom(Migration.sample.text);
  expect(problemsOf(view)).toEqual([]);
  expect(fieldsOf(view.container.querySelector(PLOTS)!)).toEqual([
    ["added", "+New: keeper_idFKuuid"],
    ["changed", "~Changed: sizeint → bigint"],
    ["removed", "−Gone: owner_name"],
    ["same", "other columnsunchanged"],
  ]);
  expect(view.getByText("Removes data")).toBeTruthy();
  expect(view.getByText("DO block")).toBeTruthy();
});

test("in a narrow room a Migration stacks its tables full size, each relation on its field and each note in its table", () => {
  const view = inRoomOf(320);
  expect(view.container.querySelector("[data-schema-column]")).toBeTruthy();
  const plots = view.container.querySelector(PLOTS)!;
  expect(fieldsOf(plots)[0]).toEqual([
    "added",
    "+New: keeper_idFKuuid→ keepers",
  ]);
  expect(plots.textContent).toContain("Every row is rewritten.");
  expect(
    view.container.querySelectorAll('[data-diagram-edge="plot->keeper"]'),
  ).toHaveLength(1);
});

test("in a narrow room a note on a relation stands in the table the relation starts from", () => {
  const view = inRoomOf(
    320,
    Migration.sample.text.replace('Pin("plot"', 'Pin("plot->keeper"'),
  );
  expect(view.container.querySelector(PLOTS)!.textContent).toContain(
    "Every row is rewritten.",
  );
});

test("a Migration that draws nothing still names what it leaves out", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Migration("7.sql", "changes", ["DO block"], [])])',
  );
  expect(problemsOf(view)).toEqual([]);
  expect(view.getByRole("heading", { name: "7.sql" })).toBeTruthy();
  expect(view.getByText("DO block")).toBeTruthy();
});

test("relations to one table share a lane, and relations that would cross take their own", () => {
  const box = (id: string) =>
    `Entity("${id}", "${id}", [["id", "int", "PK"]], "", "same")`;
  const edge = (from: string, to: string) =>
    `Edge("${from}", "${to}", "${from}_${to}", "solid", "", "added")`;
  const [part] = partsIn(
    `root = Stack("stack", [Migration("7.sql", "adds", [], [${[
      ...["a", "b", "c", "d"].map(box),
      edge("a", "c"),
      edge("b", "c"),
      edge("d", "b"),
      edge("d", "d"),
    ].join(", ")}])])`,
  ).filter((one) => one.part === "Migration");
  const model = diagramOf(
    part!.props.children as readonly unknown[],
    "erd",
    "a schema",
  );
  if (model.kind === "wrong") throw new Error(model.reasons.join());
  const { rails, lanes } = railsOf(model.value);
  expect(lanes).toBe(2);
  expect(rails.map((one) => [one.top, one.bottom, one.pointsUp])).toEqual([
    [0, 2, false],
    [1, 2, false],
    [1, 3, true],
  ]);
  expect(rails[0]!.lane).toBe(rails[1]!.lane);
  expect(rails[2]!.lane).not.toBe(rails[0]!.lane);
});
