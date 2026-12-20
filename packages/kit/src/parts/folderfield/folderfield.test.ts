import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a FolderField may start with no folder", () => {
  expect(
    said(inStack('FolderField("Your folder", "", @Do("own-folder"))')),
  ).toEqual([]);
  expect(
    said(inStack('FolderField("", "~/work/shop", @Do("own-folder"))')),
  ).toEqual([expect.stringMatching(/^In root, FolderField /)]);
});
