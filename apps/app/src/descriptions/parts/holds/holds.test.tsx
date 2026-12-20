import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import {
  ToolkitId,
  TendyId,
  type TendyHolds,
} from "../../../../../../packages/protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");
const EMBER = TendyId.spelled("t-ember");

const minutesBefore = (minutes: number): string =>
  new Date(FIXTURE_NOW - minutes * 60_000).toISOString();

const EMBER_HOLDS: TendyHolds = {
  toolkits: [
    {
      toolkit: ToolkitId.spelled("pr"),
      name: "Pull requests",
      from: [{ kind: "role" }],
    },
    {
      toolkit: ToolkitId.spelled("follow-ups"),
      name: "Follow-ups",
      from: [{ kind: "garden", at: FERN }],
    },
  ],
  listeners: [
    {
      of: {
        kind: "toolkit",
        toolkit: ToolkitId.spelled("follow-ups"),
        id: "due",
      },
      every: 15 * 60_000,
      looked: minutesBefore(5),
      acted: null,
      failed: {
        at: minutesBefore(5),
        what: "crashed",
        why: "no pull request is held",
      },
    },
  ],
  looking: { kind: "looks" },
};

const holding = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((each) =>
    each.id === EMBER ? { ...each, holds: EMBER_HOLDS } : each,
  ),
});

test("Holds names each Tendy in the garden that holds more than its role or has a listener, with its role, each toolkit beyond its role's with why, and each listener with its last failure; its only press folds the details", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Holds("Held here")])',
    holding(fixture()),
    FERN,
  );
  const holds = within(view.getByRole("region", { name: "Held here" }));
  fireEvent.click(holds.getByRole("button"));
  expect(
    holds.getAllByRole("heading", { level: 4 }).map((one) => one.textContent),
  ).toEqual(["Poppy"]);
  const ember = within(
    holds.getByRole("heading", { name: "Poppy" }).closest("li") as HTMLElement,
  );
  expect(
    [
      ember.getByText("Fixer"),
      ember.getByText("Follow-ups"),
      ember.getByText("the setting of Fern adds it to the Fixers inside it"),
      ember.getByText("5m ago it crashed: no pull request is held"),
    ].every(Boolean),
  ).toBe(true);
  expect([
    holds.queryByText("Holds only what every Builder holds."),
    holds.queryByText("No Tendy here has a listener."),
  ]).toEqual([null, null]);
  expect(
    holds
      .queryAllByRole("button")
      .map((one) => one.getAttribute("aria-expanded")),
  ).toEqual(["true"]);
});

test("a garden where every Tendy holds only what its role holds and none has a listener draws no Holds at all", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Holds("Held here")])',
    fixture(),
    FERN,
  );
  expect([
    view.queryByRole("region", { name: "Held here" }),
    view.container.textContent,
  ]).toEqual([null, ""]);
});

const pressIn = (view: ReturnType<typeof drawnLiveAt>["view"]): HTMLElement =>
  within(view.getByRole("region", { name: "Held here" })).getByRole("button");

test("Holds folds behind one press that names any failures and expands on desktop and touch", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Holds("Held here")])',
    holding(fixture()),
    FERN,
  );
  const press = pressIn(view);
  const held = view.container.querySelector<HTMLElement>("[data-holds-list]")!;
  const folded = () => [press.getAttribute("aria-expanded"), held.hidden];
  const before = folded();
  fireEvent.click(press);
  const opened = folded();
  fireEvent.click(press);
  expect({
    press: [
      press.textContent,
      press.getAttribute("aria-controls") === held.id,
      press.className
        .split(" ")
        .filter((one) => ["flex", "touch:min-h-11"].includes(one)),
    ],
    failed: press
      .querySelector("[data-holds-failed]")
      ?.className.includes("text-waits-text"),
    steps: [before, opened, folded()],
  }).toEqual({
    press: ["Poppy · 1 listener · 1 failed", true, ["flex", "touch:min-h-11"]],
    failed: true,
    steps: [
      ["false", true],
      ["true", false],
      ["false", true],
    ],
  });
});
