import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import {
  fixture,
  leftBehindFixture,
  linkDownFixture,
} from "../../../../../../packages/view/src/fake";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("Machines as a line name only the machines out of reach", () => {
  expect(
    drawnLive('root = Stack("stack", [Machines("line")])', fixture()).view
      .container.textContent,
  ).toBe("");
  cleanup();
  const { view, seen } = drawnLive(
    'root = Stack("stack", [Machines("line")])',
    linkDownFixture(),
  );
  expect(view.container.textContent).toBe("devbox out of reach");
  fireEvent.click(
    view.getByRole("button", { name: "devbox out of reach. Open Health" }),
  );
  expect(seen.acts).toEqual([{ kind: "open", subject: { kind: "health" } }]);
});

test("Machines as a list give each machine a row: in reach or not, when it was last heard, and how many Tendies run on it", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Machines("list")])',
    linkDownFixture(),
  );
  const rows = view.getAllByRole("listitem");
  expect(rows.map((row) => row.querySelector("b")?.textContent)).toEqual([
    "this machine",
    "devbox",
  ]);
  expect(within(rows[0]!).getByText("In reach")).toBeTruthy();
  expect(within(rows[0]!).getByText("8 Tendies")).toBeTruthy();
  expect(within(rows[1]!).getByText("Out of reach")).toBeTruthy();
  expect(
    within(rows[1]!).getByText("1 Tendy · last heard 5m ago"),
  ).toBeTruthy();
});

test("a machine still connecting is not reported lost on Home or in the list", () => {
  const data = linkDownFixture();
  const { view } = drawnLive(
    'root = Stack("stack", [Machines("line"), Machines("list")])',
    {
      ...data,
      machines: data.machines.map((entry) =>
        entry.kind === "notConnected"
          ? { ...entry, reach: { kind: "trying" } }
          : entry,
      ),
    },
  );
  expect(
    view.getByRole("button", { name: "devbox connecting. Open Health" }),
  ).toBeTruthy();
  expect(view.getByText("Connecting")).toBeTruthy();
  expect(view.container.textContent).not.toMatch(/out of reach/i);
});

test("a machine with only a Backyard that has nothing to show counts no Tendies", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Machines("list")])',
    leftBehindFixture(),
  );
  expect(
    within(view.getAllByRole("listitem")[0]!).getByText("0 Tendies"),
  ).toBeTruthy();
});
