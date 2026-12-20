import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("an Overlay holds any part and says what closing it does", () => {
  expect(
    said(
      inStack(
        'Overlay("Talking to Fern", @Do("put away"), [Title("Fern"), Card([Text("Inside")])])',
      ),
    ),
  ).toEqual([]);
});

test("an Overlay has a name", () => {
  expect(
    said(inStack('Overlay("", @Do("put away"), [Text("Inside")])')),
  ).toEqual([
    'In root, Overlay "name": Too small: expected string to have >=1 characters',
  ]);
});

test("an Overlay that closes by anything but @Do refuses the whole description", () => {
  const told = said(
    inStack(
      'Overlay("Talking", @OpenUrl("https://example.com"), [Text("Inside")])',
    ),
  );
  expect(told.length).toBeGreaterThan(0);
  expect(told.join("\n")).toContain("@OpenUrl");
});
