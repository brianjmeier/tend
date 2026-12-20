import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import { fixture } from "../../../../../../packages/view/src/fake";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("an Open opens the page it names and tells no Tendy", () => {
  const { view, seen } = drawnLive(
    'root = Stack("row", [Open("Settings", "settings", "settings"), Open("Home", "home", "home"), Open("The kit", "list", "kit")])',
    fixture(),
  );
  fireEvent.click(view.getByRole("button", { name: "Settings" }));
  fireEvent.click(view.getByRole("button", { name: "Home" }));
  fireEvent.click(view.getByRole("button", { name: "The kit" }));
  expect(seen.acts).toEqual([
    { kind: "open", subject: { kind: "settings" } },
    { kind: "open", subject: { kind: "home" } },
    { kind: "open", subject: { kind: "kit" } },
  ]);
  expect(seen.said).toEqual([]);
});
