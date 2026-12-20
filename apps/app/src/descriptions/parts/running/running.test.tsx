import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { fixture } from "../../../../../../packages/view/src/fake";
import { TendyId } from "../../../../../../packages/protocol/src/index";
import {
  drawnLiveAt,
  MOSS_GARDEN,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("Running lists each role the garden's own Tendies wear with how many wear it, and draws no press", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Running("Always running")])',
    fixture(),
    MOSS_GARDEN,
  );
  const running = within(view.getByRole("region", { name: "Always running" }));
  expect(
    running.getAllByRole("listitem").map((row) => row.textContent),
  ).toEqual(["Builder1 Tendy", "Fixer3 Tendies"]);
  expect(running.queryAllByRole("button")).toEqual([]);
});

test("Running in a garden where no Tendy grows says so in one line", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Running("Always running")])',
    fixture(),
    TendyId.spelled("t-tidal-wren"),
  );
  const running = within(view.getByRole("region", { name: "Always running" }));
  expect([
    running.queryAllByRole("listitem"),
    running.getByText("No Tendy grows in this garden.").tagName,
  ]).toEqual([[], "P"]);
});
