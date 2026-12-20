import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, within } from "@testing-library/react";

import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("a Bar says where it sits and holds what is put in it", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Bar("foot", [Text("One"), Text("Two")])])',
    fixture(),
  );
  const bar = view.container.querySelector<HTMLElement>('[data-bar="foot"]')!;
  expect(within(bar).getByText("One")).toBeTruthy();
  expect(within(bar).getByText("Two")).toBeTruthy();
});
