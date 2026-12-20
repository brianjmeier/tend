import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";

afterEach(cleanup);

test("a Label draws its words", () => {
  expect(
    drawnFrom('root = Stack("stack", [Label("Now")])').getByText("Now"),
  ).toBeTruthy();
});
