import { expect, test } from "bun:test";

import { merged } from "../../merge";
import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Column has a name and holds any part", () => {
  expect(
    said(
      inStack(
        'Column("Doing", [Card([Text("A card")]), Text("Loose words")], "plain")',
      ),
    ),
  ).toEqual([]);
  expect(
    said(inStack('Column("", [], "plain")')).map((one) =>
      one.startsWith("In root, Column "),
    ),
  ).toEqual([true]);
});

test("an old Column still names the missing tone while unrelated edits and a repair are kept", () => {
  const kept = [
    'root = Stack("stack", [work, note])',
    'work = Board("Work", [doing])',
    'doing = Column("Doing", [Text("A card")])',
    'note = Text("Old")',
  ].join("\n");
  const unrelated = merged(kept, 'note = Text("New")');
  if (unrelated.kind !== "described")
    throw new Error(unrelated.reasons.join(" "));
  const toned = merged(
    unrelated.text,
    'doing = Column("Doing", [Text("A card")], "plain")',
  );
  expect(
    merged(kept, 'doing = Column("Doing", [Text("A new card")])').kind,
  ).toBe("refused");
  expect([
    unrelated.remaining?.some((reason) =>
      reason.includes('tone*: "plain"|"waits"'),
    ),
    toned.kind,
  ]).toEqual([true, "described"]);
});
