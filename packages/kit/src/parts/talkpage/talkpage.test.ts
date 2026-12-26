import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a TalkPage is named by its word and holds nothing", () => {
  expect(said(inStack('TalkPage("Board")'))).toEqual([]);
  expect(said(inStack('TalkPage("")')).length).toBe(1);
});
