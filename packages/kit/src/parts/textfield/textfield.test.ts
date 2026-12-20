import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a TextField has a name and may start with nothing typed", () => {
  expect(
    said(inStack('TextField("Account name", "", @Do("account"))')),
  ).toEqual([]);
  expect(said(inStack('TextField("", "shop-team", @Do("account"))'))).toEqual([
    expect.stringMatching(/^In root, TextField /),
  ]);
  expect(
    said(
      inStack(
        'TextField("Account name", "shop-team", @OpenUrl("https://example.com"))',
      ),
    ),
  ).toEqual([expect.stringMatching(/^In root, TextField /)]);
});
