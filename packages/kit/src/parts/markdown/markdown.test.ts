import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Markdown is Markdown text, and a Sheet can hold it", () => {
  expect(
    said(
      inStack(
        'Sheet("How to run a relay", @Do("close"), [Markdown("# Run a relay\\n\\nStart it with `bun run relay`.")])',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack('Markdown("")'))).toEqual([
    'In root, Markdown "text": Too small: expected string to have >=1 characters',
  ]);
});
