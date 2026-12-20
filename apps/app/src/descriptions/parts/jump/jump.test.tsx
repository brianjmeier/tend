import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import { TendyId } from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const at = (id: string) => TendyId.spelled(id);

test("a Jump opens the jump box for the garden in view", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Jump("Jump")])',
    fixture(),
    at("t-fern"),
  );
  fireEvent.click(view.getByRole("button", { name: /^Jump/ }));
  expect(seen.acts).toEqual([{ kind: "jump", tendy: at("t-fern") }]);
});
