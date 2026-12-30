import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { Policies } from "../../../../../../packages/kit/src/parts/policies/policies";
import {
  drawnFrom,
  problemsOf,
} from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("Policies draws each table's policies with who, what they may do, which rows and what differs", () => {
  const view = drawnFrom(Policies.sample.text);
  expect(problemsOf(view)).toEqual([]);
  const plots = view.getByRole("region", { name: "plots" });
  expect(within(plots).getByText("+ Row security")).toBeTruthy();
  const rows = [...plots.querySelectorAll("[data-policy]")].map((row) => [
    row.getAttribute("data-policy"),
    row.getAttribute("data-policy-change"),
    [...row.querySelectorAll("[data-may]")].map((one) => one.textContent),
  ]);
  expect(rows).toEqual([
    ["read_own", "added", ["Read"]],
    ["keepers_edit", "changed", ["Read", "Add", "Edit"]],
    ["open_to_all", "removed", []],
  ]);
  expect(within(plots).getByText("keeper_id = current_member()")).toBeTruthy();
  expect(within(plots).getByText("Every row")).toBeTruthy();
});

test("a table whose policies do not change says so beside its row security", () => {
  const weather = drawnFrom(Policies.sample.text).getByRole("region", {
    name: "weather",
  });
  expect(within(weather).getByText("Row security off")).toBeTruthy();
  expect(within(weather).getByText("No policy in this change")).toBeTruthy();
});
