import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("a Tie says why, ends in the live name of the garden it points at, and pressing that name goes there", () => {
  const { view, seen } = drawnLive(
    'root = Stack("stack", [Tie("waits for the rate limiter to land", "t-reed")])',
    fixture(),
  );
  expect(view.container.querySelector("[data-tie]")?.textContent).toBe(
    "waits for the rate limiter to land Thistle",
  );
  fireEvent.click(view.getByRole("button", { name: "Open Thistle's garden" }));
  expect(seen.acts).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-reed") },
    },
  ]);
});

test("a Tie to a garden that is not here draws one plain line in words, with no id", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Tie("would break it", "t-nobody")])',
    fixture(),
  );
  expect(view.queryByRole("button")).toBeNull();
  expect([
    view.container.querySelector("[data-unread]")?.textContent,
    view.queryByText("t-nobody"),
  ]).toEqual(["That garden is no longer there.", null]);
});
