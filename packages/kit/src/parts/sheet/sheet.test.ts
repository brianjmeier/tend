import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Sheet holds any part and says what closing it does", () => {
  expect(
    said(
      inStack(
        'Sheet("Invoice totals", @Do("close"), [Title("Which ledger?"), Press("Keep it", "check", @Do("keep"))])',
      ),
    ),
  ).toEqual([]);
});

test("a Sheet has a name", () => {
  expect(said(inStack('Sheet("", @Do("close"), [Text("Inside")])'))).toEqual([
    'In root, Sheet "name": Too small: expected string to have >=1 characters',
  ]);
});

test("a Sheet that closes by anything but @Do refuses the whole description", () => {
  expect(
    said(
      inStack('Sheet("Invoice totals", @ToAssistant("hi"), [Text("Inside")])'),
    ).join("\n"),
  ).toContain("@ToAssistant");
});
