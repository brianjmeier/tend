import { expect, test } from "bun:test";

import { Details } from "./details/details";

test("Details says first that it draws nothing, so an agent writing a page does not place it to show anything", () => {
  expect(Details.description.startsWith("Draws nothing.")).toBe(true);
});
