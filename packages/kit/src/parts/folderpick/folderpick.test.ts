import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a FolderPick is a folder or a repository to choose, by its path", () => {
  expect(
    said(
      inStack(
        'FolderPick("Your folder", "~/work/shop", "folder", @Do("folder"))',
      ),
    ),
  ).toEqual([]);
  expect(
    said(
      inStack('FolderPick("Repository", "", "repository", @Do("repository"))'),
    ),
  ).toEqual([]);
  expect(
    said(inStack('FolderPick("Repository", "", "file", @Do("repository"))')),
  ).toEqual([
    expect.stringMatching(
      /^In root, FolderPick field "\/takes" expects one of/,
    ),
  ]);
});
