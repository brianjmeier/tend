import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");

test("Strips offers to lock or discard the changes to the garden's layout", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Strips()])',
    fixture(),
    FERN,
  );
  expect(view.getByText("1 change to this layout")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Discard" }));
  fireEvent.click(view.getByRole("button", { name: "Lock layout" }));
  expect(seen.acts).toEqual([
    { kind: "discard", tendy: FERN },
    { kind: "lock", tendy: FERN },
  ]);
});

test("Strips counts two changes to the garden's layout in the plural", () => {
  const data = fixture();
  const twice = {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.id === FERN
        ? {
            ...tendy,
            board: {
              ...tendy.board,
              proposals: [
                ...tendy.board.proposals,
                { ...tendy.board.proposals[0]!, id: "fern-again" },
              ],
            },
          }
        : tendy,
    ),
  };
  expect(
    drawnLiveAt(
      'root = Stack("stack", [Strips()])',
      twice,
      FERN,
    ).view.getByText("2 changes to this layout"),
  ).toBeTruthy();
});

test("Strips says quietly that automations are off, with no press to open settings, and nothing of the layout when it is locked", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Strips()])',
    fixture(),
    TendyId.spelled("t-juniper"),
  );
  expect([
    view.getByText("Automations off") !== null,
    view.queryByText(/to this layout/),
    view.container.querySelector(".bg-accent-wash"),
    view.queryByRole("button"),
  ]).toEqual([true, null, null, null]);
});

test("Strips says automations are on in a garden whose setting differs from the one above", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Strips()])',
    fixture(),
    TendyId.spelled("t-moss"),
  );
  expect([
    view.queryByText("Automations off"),
    view.getByText("Automations on") !== null,
  ]).toEqual([null, true]);
});

test("Strips says nothing of automations in a garden that only inherits them", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Strips()])',
    fixture(),
    FERN,
  );
  expect(view.queryByText(/^Automations/)).toBeNull();
});

test("Strips no longer offers the repository: its chip ends the head's strip", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Strips()])',
    fixture(),
    FERN,
  );
  expect([
    view.container.querySelector("[data-repository-line]"),
    view.queryByRole("button", { name: /repository/ }),
    view.queryByRole("button", { name: "shelf" }),
  ]).toEqual([null, null, null]);
});

test("Strips sits as one wrapping row of quiet words and presses, never a full-width band, and nothing warm", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Strips()])',
    fixture(),
    FERN,
  );
  const strips = view.container
    .querySelector("[data-strips]")!
    .className.split(" ");
  const layout = view.container.querySelector("[data-layout]")!.className;
  expect([
    strips.includes("flex-wrap"),
    strips.includes("-mx-2"),
    layout.includes("amber"),
    layout.includes("rounded-pane"),
  ]).toEqual([true, false, false, false]);
});
