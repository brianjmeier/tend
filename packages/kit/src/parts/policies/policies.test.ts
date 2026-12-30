import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Policies takes a table with its row security and each policy whole", () => {
  expect(
    said(
      inStack(
        'Policies([["plots", "turned on", [["own", "member", ["select"], "every row", "added"]]], ["logs", "", []]])',
      ),
    ),
  ).toEqual([]);
});

test.each([
  ["no table", "[]", "at least one table"],
  [
    "an operation it does not know",
    '[["plots", "", [["own", "member", ["read"], "", "added"]]]]',
    "a policy is its name",
  ],
  [
    "a change it does not know",
    '[["plots", "", [["own", "member", [], "", "new"]]]]',
    "a policy is its name",
  ],
  [
    "row security in other words",
    '[["plots", "on", []]]',
    "a table is its name",
  ],
])("Policies refuses %s", (_name, tables, why) => {
  expect(said(inStack(`Policies(${tables})`)).join("\n")).toContain(why);
});
