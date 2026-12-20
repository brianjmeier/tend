import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("a stored description that names Details still draws, with nothing in its place: its Tendy's standing heads the conversation and Open terminal ends the head", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Text("Before"), Details("About Moss"), Text("After")])',
    fixture(),
    TendyId.spelled("t-moss"),
  );
  expect([
    view.queryByRole("region", { name: "About Moss" }),
    view.queryByRole("button", { name: "Open terminal" }),
    view.container.querySelector("[data-problems]"),
    view.getByText("After") !== null,
  ]).toEqual([null, null, null, true]);
});
