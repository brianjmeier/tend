import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";
import {
  boxHeightPx,
  computedStyleOf,
  DESKTOP_LIGHT,
  isVisibleIn,
  PHONE_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

test("a Piece shows its work, the Tendy who has it read live, its state, its reference and how many checks pass, and pressing that Tendy's name steps into that garden", () => {
  const { view, seen } = drawnLive(
    'root = Stack("stack", [Piece("Rate limiter per endpoint", "t-reed", "Carrying it to main.", "#482", 11, 12, [])])',
    fixture(),
  );
  const piece = within(view.getByRole("article"));
  expect(
    piece.getByRole("heading", { name: "Rate limiter per endpoint" }),
  ).toBeTruthy();
  expect(piece.getByText("Builder")).toBeTruthy();
  expect(piece.getByText("Carrying it to main.")).toBeTruthy();
  expect(piece.getByText("#482")).toBeTruthy();
  const meter = piece.getByRole("progressbar", {
    name: "11 of 12 checks pass",
  });
  expect([
    meter.getAttribute("aria-valuenow"),
    meter.getAttribute("aria-valuemax"),
  ]).toEqual(["11", "12"]);
  expect(piece.queryByRole("button", { name: "Step in" })).toBeNull();
  fireEvent.click(piece.getByRole("button", { name: "Open Thistle's garden" }));
  expect(seen.acts).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-reed") },
    },
  ]);
});

test("a Piece with no reference and no checks draws neither, and holds its Ties and Holds", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Piece("Drop legacy charge columns", "t-moss", "Written.", "", 0, 0, [Tie("waits for the cap", "t-tidal-wren"), Hold("t-pale-rush", "the migration", "It drops a column.", @Do("lift"), @Do("keep"))])])',
    fixture(),
  );
  const piece = within(view.getAllByRole("article")[0]!);
  expect(piece.queryByRole("progressbar")).toBeNull();
  expect(
    piece.getByRole("button", { name: "Open Linden's garden" }),
  ).toBeTruthy();
  expect(piece.getByRole("button", { name: "Keep it held" })).toBeTruthy();
});

test("a Piece whose Tendy is not here draws one plain line", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Piece("Rate limiter", "t-nobody", "Written.", "", 0, 0, [])])',
    fixture(),
  );
  expect(view.queryByRole("article")).toBeNull();
  expect([
    view.container.querySelector("[data-unread]")?.textContent,
    view.queryByText("t-nobody"),
  ]).toEqual(["That Tendy is no longer there.", null]);
});

test("on a touch screen the press into a Piece's garden and into the garden of a Tie it holds each reaches 44 px, while the chip it paints keeps its line's height", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Piece("Drop legacy charge columns", "t-moss", "Written.", "", 0, 0, [Tie("waits for the cap", "t-tidal-wren")])])',
    fixture(),
  );
  const piece = within(view.getByRole("article"));
  const presses = [
    piece.getByRole("button", { name: "Open Moss's garden" }),
    piece.getByRole("button", { name: "Open Linden's garden" }),
  ];
  const reach = (press: HTMLElement) => press.querySelector("[data-hit]")!;
  expect(
    presses.map((press) => [
      boxHeightPx(press, PHONE_LIGHT) < 44,
      isVisibleIn(reach(press), PHONE_LIGHT),
      boxHeightPx(reach(press), PHONE_LIGHT) >= 44,
      isVisibleIn(reach(press), DESKTOP_LIGHT),
    ]),
  ).toEqual([
    [true, true, true, false],
    [true, true, true, false],
  ]);
});

test("the press into a Piece's garden points the way with a glyph its role badge does not carry, and a long name wraps whole", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Piece("Rate limiter", "t-reed", "Written.", "", 0, 0, [])])',
    fixture(),
  );
  const piece = view.getByRole("article");
  const press = within(piece).getByRole("button", {
    name: "Open Thistle's garden",
  });
  const badge = piece.querySelector("[data-role-chip]")!;
  const style = computedStyleOf(press, DESKTOP_LIGHT);
  expect([
    press.querySelector('[data-glyph="right"]') !== null,
    badge.querySelector('[data-glyph="right"]'),
    style.get("white-space"),
    style.get("text-overflow"),
    style.get("overflow-wrap"),
  ]).toEqual([true, null, undefined, undefined, "anywhere"]);
});
