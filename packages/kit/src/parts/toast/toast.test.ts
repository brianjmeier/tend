import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Toast says what happened and the way to take it back", () => {
  expect(
    said(
      inStack(
        'Toast("Answered: one migration, tonight.", "Take back", "retry", @Do("take back"), @Do("dismiss"))',
      ),
    ),
  ).toEqual([]);
});

test("a Toast with no line, or no word to take it back, is a problem", () => {
  expect(
    said(
      inStack(
        'Toast("", "Take back", "retry", @Do("take back"), @Do("dismiss"))',
      ),
    ),
  ).toEqual([
    'In root, Toast "said": Too small: expected string to have >=1 characters',
  ]);
  expect(
    said(
      inStack(
        'Toast("Answered.", "", "retry", @Do("take back"), @Do("dismiss"))',
      ),
    ),
  ).toEqual([
    'In root, Toast "word": Too small: expected string to have >=1 characters',
  ]);
});
