import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import {
  drawnLive,
  type Pressed,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const OPENS_REED: Pressed[] = [
  {
    kind: "open",
    subject: { kind: "tendy", tendy: TendyId.spelled("t-reed") },
  },
];

describe("a garden linked anywhere", () => {
  test("a Garden beside words in a row is the garden's live name, and pressing it opens that garden", () => {
    const { view, seen } = drawnLive(
      'root = Stack("row", [Text("This PR is on"), Garden("t-reed")])',
      fixture(),
    );
    fireEvent.click(
      view.getByRole("button", { name: "Open Thistle's garden" }),
    );
    expect(view.container.textContent).toBe("This PR is onThistle");
    expect(seen.acts).toEqual(OPENS_REED);
  });

  test("a Garden whose Tendy is not here draws one plain line, with no id", () => {
    const { view } = drawnLive(
      'root = Stack("stack", [Garden("t-nobody")])',
      fixture(),
    );
    expect([
      view.queryByRole("button"),
      view.container.querySelector("[data-unread]")?.textContent,
      view.queryByText("t-nobody"),
    ]).toEqual([null, "That garden is no longer there.", null]);
  });

  test("a Tendy's id in a Text's words is that garden, inside the sentence", () => {
    const { view, seen } = drawnLive(
      'root = Stack("stack", [Text("This PR is on t-reed today.")])',
      fixture(),
    );
    fireEvent.click(
      view.getByRole("button", { name: "Open Thistle's garden" }),
    );
    expect(view.container.textContent).toBe("This PR is on Thistle today.");
    expect(seen.acts).toEqual(OPENS_REED);
  });

  test("a Tendy's id in a table row's cell is that garden", () => {
    const { view, seen } = drawnLive(
      'root = Stack("stack", [Table("Pull requests", ["Pull request", "Where"], [["#482", "This PR is on t-reed"]], false)])',
      fixture(),
    );
    const row = within(view.getAllByRole("row")[1]!);
    fireEvent.click(row.getByRole("button", { name: "Open Thistle's garden" }));
    expect(seen.acts).toEqual(OPENS_REED);
  });

  test("a Tendy's id in Markdown is that garden, in backticks or bare", () => {
    const { view, seen } = drawnLive(
      'root = Stack("stack", [Markdown("This PR is on `t-reed`, and t-moss reviews it.")])',
      fixture(),
    );
    fireEvent.click(
      view.getByRole("button", { name: "Open Thistle's garden" }),
    );
    expect(view.getAllByRole("button").map((chip) => chip.textContent)).toEqual(
      ["Thistle", "Moss"],
    );
    expect(seen.acts).toEqual(OPENS_REED);
  });
});
