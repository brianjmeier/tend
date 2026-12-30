import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { DIAGRAM_FLAT_LIMIT, DIAGRAM_MAX_DEGREE } from "../diagram/shared";

const table = (id: string): string =>
  `Entity("${id}", "${id}", [["id", "uuid", "PK"]], "", "added")`;

test("a Migration marks the fields that differ, and names what it leaves out of the drawing", () => {
  expect(
    said(
      inStack(
        'Migration("7.sql", "removes", ["DO block"], [Entity("a", "plots", [["size", "→ bigint", "", "changed"], ["owner", "", "", "removed"]], "", "changed")])',
      ),
    ),
  ).toEqual([]);
  expect(
    said(
      inStack(
        'Migration("7.sql", "removes", [], [Entity("a", "plots", [["size", "bigint", "", "new"]], "", "changed")])',
      ),
    ).join("\n"),
  ).toContain('a fourth word "added", "removed" or "changed"');
});

test("a Migration that draws nothing says what it leaves out", () => {
  expect(
    said(inStack('Migration("7.sql", "changes", ["DO block"], [])')),
  ).toEqual([]);
  expect(
    said(inStack('Migration("7.sql", "changes", [], [])')).join("\n"),
  ).toContain("at least one");
});

test("a Migration draws the schema as it is: tables that point at nothing, and one that many point at", () => {
  const alone = Array.from({ length: DIAGRAM_FLAT_LIMIT }, (_, at) =>
    table(`t${at}`),
  );
  expect(
    said(inStack(`Migration("7.sql", "adds", [], [${alone.join(", ")}])`)),
  ).toEqual([]);
  const many = Array.from({ length: DIAGRAM_MAX_DEGREE + 1 }, (_, at) => at);
  const pointed = [
    table("hub"),
    ...many.map((at) => table(`t${at}`)),
    ...many.map(
      (at) => `Edge("t${at}", "hub", "hub_id", "solid", "", "added")`,
    ),
  ];
  expect(
    said(inStack(`Migration("7.sql", "adds", [], [${pointed.join(", ")}])`)),
  ).toEqual([]);
});

test("a Migration refuses an Edge to a table it does not draw", () => {
  expect(
    said(
      inStack(
        `Migration("7.sql", "adds", [], [${table("a")}, Edge("a", "b", "b_id", "solid", "", "added")])`,
      ),
    ).join("\n"),
  ).toContain('unknown id "b"');
});
