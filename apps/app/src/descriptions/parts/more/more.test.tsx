import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import {
  fixture,
  waitsBehindDetailsFixture,
} from "../../../../../../packages/view/src/fake";
import {
  drawnPressing,
  problemsOf,
} from "../../../../test-support/descriptions/seen";
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const MORE =
  'root = Stack("stack", [More("Details", "list", [Title("Held here"), Press("Keep it", "check", @Do("keep"))])])';

test("More is a press with its glyph and word, closed until pressed, that opens what it holds in a Sheet named by its word", () => {
  const view = drawnPressing(MORE, () => {});
  expect([
    problemsOf(view),
    view.queryByRole("dialog"),
    view.queryByRole("heading", { name: "Held here" }),
  ]).toEqual([[], null, null]);
  const press = view.getByRole("button", { name: "Details" });
  expect(press.querySelector("svg")).not.toBeNull();
  fireEvent.click(press);
  const sheet = view.getByRole("dialog", { name: "Details" });
  expect(
    within(sheet).getByRole("heading", { name: "Held here" }),
  ).toBeTruthy();
});

test("Close, Esc and pressing the dimmed page close it, it opens again each time it is pressed, and none of it tells the Tendy", () => {
  const pressed: string[] = [];
  const view = drawnPressing(MORE, ({ what }) => pressed.push(what));
  const opened = () => {
    fireEvent.click(view.getByRole("button", { name: "Details" }));
    return view.getByRole("dialog", { name: "Details" });
  };
  fireEvent.click(within(opened()).getByRole("button", { name: /^Close/ }));
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.keyDown(opened(), { key: "Escape" });
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.click(opened().closest("[data-dimmed]")!);
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.click(within(opened()).getByRole("button", { name: "Keep it" }));
  expect(pressed).toEqual(["keep"]);
});

const DETAILS =
  'root = Stack("stack", [More("Details", "list", [Holds("Held here"), Listed("databases")])])';

const JUNIPER = TendyId.spelled("t-juniper");

test("with Details closed its press counts the database waiting for room in the colour that waits on you, and says in red words that a listener failed; with neither the press carries nothing", () => {
  const waiting = drawnLiveAt(DETAILS, waitsBehindDetailsFixture(), JUNIPER);
  const press = waiting.view.getByRole("button", {
    name: "Details, 1 waiting on you, 1 listener failed",
  });
  const count = press.querySelector<HTMLElement>("[data-waits]");
  const failed = press.querySelector<HTMLElement>("[data-failed]");
  expect([
    count?.textContent,
    count?.className.includes("bg-waits"),
    failed?.textContent,
    failed?.className.includes("text-red"),
    waiting.view.queryByRole("dialog"),
  ]).toEqual(["1", true, "1 listener failed", true, null]);
  cleanup();
  const quiet = drawnLiveAt(DETAILS, fixture(), JUNIPER);
  expect(
    quiet.view
      .getByRole("button", { name: "Details" })
      .querySelector("[data-waits], [data-failed]"),
  ).toBeNull();
});

test("two listeners that failed behind Details are said as listeners, in its name and beside it", () => {
  const data = waitsBehindDetailsFixture();
  const two = {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.id === JUNIPER && tendy.holds !== null
        ? {
            ...tendy,
            holds: {
              ...tendy.holds,
              listeners: tendy.holds.listeners.flatMap((one) => [
                one,
                { ...one, of: { ...one.of, id: "overdue" } },
              ]),
            },
          }
        : tendy,
    ),
  };
  const { view } = drawnLiveAt(DETAILS, two, JUNIPER);
  expect(
    view
      .getByRole("button", {
        name: "Details, 1 waiting on you, 2 listeners failed",
      })
      .querySelector("[data-failed]")?.textContent,
  ).toBe("2 listeners failed");
});

test("a More whose lists have nothing on this board draws no press, so it never opens an empty sheet; one list that is here brings it back", () => {
  const nowhere = drawnLiveAt(
    'root = Stack("stack", [More("Details", "list", [Listed("nowhere")])])',
    fixture(),
    JUNIPER,
  );
  expect([
    nowhere.view.queryByRole("button", { name: /^Details/ }),
    nowhere.view.queryByRole("dialog"),
  ]).toEqual([null, null]);
  cleanup();
  const here = drawnLiveAt(
    'root = Stack("stack", [More("Details", "list", [Listed("nowhere"), Listed("databases")])])',
    waitsBehindDetailsFixture(),
    JUNIPER,
  );
  fireEvent.click(here.view.getByRole("button", { name: /^Details/ }));
  expect(
    within(here.view.getByRole("dialog", { name: "Details" })).getAllByRole(
      "region",
    ).length,
  ).toBeGreaterThan(0);
});

test("in Details the listed rows run as wide as the held rows above them: both lists stretch across the sheet", () => {
  const { view } = drawnLiveAt(DETAILS, waitsBehindDetailsFixture(), JUNIPER);
  fireEvent.click(view.getByRole("button", { name: /^Details/ }));
  const sheet = view.getByRole("dialog", { name: "Details" });
  const lists = [
    within(sheet)
      .getByRole("heading", { name: "Held here" })
      .closest("section")!,
    ...within(sheet)
      .getAllByRole("region")
      .filter((one) => one.hasAttribute("aria-label")),
  ];
  expect([
    lists.length,
    lists.map((list) => list.className.split(" ").includes("self-stretch")),
  ]).toEqual([2, [true, true]]);
});
