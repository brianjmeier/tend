import { describe, expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { Diagram } from "./diagram";

describe("Diagram and its composable parts", () => {
  test("accepts valid flow, erd, and map diagrams with nested Groups, Entities, TendyNodes, Edges, and Pins", () => {
    expect(said(Diagram.sample.text)).toEqual([]);
    const erd = inStack(
      'Diagram("Schema", "erd", [Entity("gardens", "gardens", [["id", "uuid", "PK"], ["parent_id", "uuid", "FK"]], "", "same"), Entity("asks", "asks", [["id", "uuid", "PK"], ["garden_id", "uuid", "FK"]], ["new index", "good"], "changed"), Edge("gardens", "gardens", "grows in", "dashed", "1..*", "same"), Edge("gardens", "asks", "raises", "solid", "1..*", "same"), Pin("asks", "1", "Composite index avoids full scan.", "good")])',
    );
    expect(said(erd)).toEqual([]);
    const nested = inStack(
      'Diagram("Work", "flow", [Group("outer", "Release", "same", [Group("inner", "PR 412", "changed", [TendyNode("t-fern", "Waiting on checks")])]), Node("land", "Land", [], "", "same"), Edge("t-fern", "land", "unblocks", "solid", "", "same"), Pin("outer", "!", "Blocks tonight", "warn")])',
    );
    expect(said(nested)).toEqual([]);
  });

  test("refuses dangling Edge endpoints, dangling Pin targets, and duplicate IDs", () => {
    const bad = inStack(
      'Diagram("Broken", "flow", [Node("a", "Alpha", [], "", "same"), Node("a", "Beta", [], "", "same"), Edge("a", "ghost", "calls", "solid", "", "same"), Pin("missing->edge", "1", "Dangling", "warn")])',
    );
    const problems = said(bad).join("\n");
    expect(problems).toContain('two elements share the id "a"');
    expect(problems).toContain('names unknown id "ghost"');
    expect(problems).toContain('targets "missing->edge"');
  });

  test("refuses a flat unlinked plane of 5 or more nodes", () => {
    const flat = inStack(
      'Diagram("Flat", "map", [Node("n1", "One", [], "", "same"), Node("n2", "Two", [], "", "same"), Node("n3", "Three", [], "", "same"), Node("n4", "Four", [], "", "same"), Node("n5", "Five", [], "", "same")])',
    );
    expect(said(flat).join("\n")).toContain(
      "a flat list belongs in a Table or Board",
    );
  });

  test("refuses a hub node exceeding the readable degree ceiling", () => {
    const targets = Array.from(
      { length: 11 },
      (_, i) => `Node("n${i}", "Box ${i}", [], "", "same")`,
    ).join(", ");
    const edges = Array.from(
      { length: 11 },
      (_, i) => `Edge("hub", "n${i}", "", "solid", "", "same")`,
    ).join(", ");
    const tangle = inStack(
      `Diagram("Tangle", "flow", [Node("hub", "Hub", [], "", "same"), ${targets}, ${edges}])`,
    );
    expect(said(tangle).join("\n")).toContain("has 11 edges (at most 10)");
  });

  test("refuses Group nesting deeper than 3 levels", () => {
    const deep = inStack(
      'Diagram("Deep", "map", [Group("g1", "L1", "same", [Group("g2", "L2", "same", [Group("g3", "L3", "same", [Group("g4", "L4", "same", [Node("a", "Leaf", [], "", "same")])])])])])',
    );
    expect(said(deep).join("\n")).toContain(
      "nests Groups at most 3 levels deep",
    );
  });
});
