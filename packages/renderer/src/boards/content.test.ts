import { expect, test } from "bun:test";
import { Diagram } from "../../../kit/src/parts/diagram/diagram";
import { Migration } from "../../../kit/src/parts/migration/migration";
import { Risks } from "../../../kit/src/parts/risks/risks";
import { Policies } from "../../../kit/src/parts/policies/policies";
import { descriptionBlocks, selectBlocks } from "./content";
import { flowchart } from "./mermaid";

const nameOf = (id: string) => id;
const board = descriptionBlocks(
  [
    'root = Stack("stack", [supplyMap, details])',
    'supplyMap = Card([Title("Map"), shipping])',
    'shipping = Graph("Shipping", [["a", "Pick", "", "", "", ""], ["b", "Pack", "", "", "", ""], ["c", "Sell", "", "", "", ""]], [["a", "b", "first"], ["b", "c", "next"]])',
    'details = Text("Private notes")',
  ].join("\n"),
  nameOf,
);

test("whole board, named statement and node selections keep only edges with both endpoints present", () => {
  const all = flowchart(board);
  expect(all).toContain("Private notes");
  expect(all).toContain("Sell");
  const part = selectBlocks(board, {
    kind: "some",
    elements: ["supply-map/a", "supply-map/b"],
  });
  if (part.kind !== "selected") throw new Error(part.why);
  const drawn = flowchart(part.blocks);
  expect(drawn).toContain("Pick");
  expect(drawn).toContain("Pack");
  expect(drawn).toContain("first");
  expect(drawn).not.toContain("next");
  expect(drawn).not.toContain("Sell");
  expect(drawn).not.toContain("Private notes");
  expect(
    selectBlocks(board, { kind: "some", elements: ["shipping"] }).kind,
  ).toBe("selected");
  expect(
    selectBlocks(board, { kind: "some", elements: ["details", "missing"] })
      .kind,
  ).toBe("refused");
  expect(
    selectBlocks(board, { kind: "some", elements: ["supply-map/missing"] })
      .kind,
  ).toBe("refused");
});

test("the kit diagram's groups, node states, pins and arrows survive export", () => {
  const source = flowchart(descriptionBlocks(Diagram.sample.text, nameOf));
  for (const label of [
    "Daemon",
    "Sync queue",
    "bottleneck",
    "sealed batch",
    "RPC receiver",
    "New retry boundary",
  ])
    expect(source).toContain(label);
  expect(source.match(/-->|-\.->/g)).toHaveLength(2);
});

test("labels cannot break out into Mermaid directives, links or markup", () => {
  const source = flowchart(
    descriptionBlocks(
      'root = Stack("stack", [Text("end\\\" ]\\n%%{init: x}%%\\nclick x <script>")])',
      nameOf,
    ),
  );
  expect(source).not.toContain("%%");
  expect(source).not.toContain("\nclick");
  expect(source).not.toContain("<script>");
});

test("a single note in a conversation remains selectable by its name and the title the person picked", () => {
  const only = descriptionBlocks(
    'root = Stack("stack", [talk])\ntalk = Conversation("Talk", [routeMap])\nrouteMap = Card([Title("Garden map"), Text("Tulips")])',
    nameOf,
  );
  for (const key of ["route-map", "Garden map"]) {
    const selected = selectBlocks(only, { kind: "some", elements: [key] });
    if (selected.kind === "refused") throw new Error(selected.why);
    expect(flowchart(selected.blocks)).toContain("Tulips");
  }
});

test("arrows and pins may point at a whole group", () => {
  const grouped = descriptionBlocks(
    'root = Stack("stack", [Diagram("Delivery", "flow", [Group("g", "Packing", "same", [Node("a", "Start", [], "", "same")]), Node("b", "End", [], "", "same"), Edge("g", "b", "ships", "solid", "", "same"), Pin("g", "1", "By noon", "plain")])])',
    nameOf,
  );
  const source = flowchart(grouped);
  expect(source).toContain("By noon");
  expect(source).not.toContain("undefined");
  const packed = source.match(/subgraph (n\d+)\["Packing/)![1];
  expect(source).toContain(packed + " -->");
});

test("Mermaid keeps each value with its column when table headings wrap", () => {
  const table = descriptionBlocks(
    'root = Stack("stack", [Table("Crates", ["Fruit", "Cold storage", "Local delivery"], [["Apples", "3", "1"], ["Pears", "1", "2"]], false)])',
    nameOf,
  );
  const source = flowchart(table);
  expect(source).toContain(
    "Fruit · Apples<br/>Cold storage · 3<br/>Local delivery · 1",
  );
  expect(source).toContain(
    "Fruit · Pears<br/>Cold storage · 1<br/>Local delivery · 2",
  );
});

test("an unreadable older Graph only blocks an export that includes it", () => {
  const parts = descriptionBlocks(
    'root = Stack("stack", [title, plan])\ntitle = Title("Before")\nplan = Graph("Old plan", [["a", "Cut", "", "", ""]], [])',
    nameOf,
  );
  const selected = selectBlocks(parts, { kind: "some", elements: ["title"] });
  if (selected.kind !== "selected") throw new Error(selected.why);
  expect(flowchart(selected.blocks)).toContain("Before");
  expect(selectBlocks(parts, { kind: "whole" }).kind).toBe("refused");
  expect(selectBlocks(parts, { kind: "some", elements: ["plan"] }).kind).toBe(
    "refused",
  );
});

test("a title shared with another element's name cannot select the wrong content", () => {
  const parts = descriptionBlocks(
    'root = Stack("stack", [plans, other])\nplans = Card([Title("Draft"), Text("Private")])\nother = Card([Title("plans"), Text("Public")])',
    nameOf,
  );
  expect(selectBlocks(parts, { kind: "some", elements: ["plans"] }).kind).toBe(
    "refused",
  );
  expect(selectBlocks(parts, { kind: "some", elements: ["other"] }).kind).toBe(
    "selected",
  );
});

test("a selection keeps pins and edges on the groups it retains", () => {
  const grouped = descriptionBlocks(
    'root = Stack("stack", [route])\nroute = Diagram("Delivery", "flow", [Group("g", "Packing", "same", [Node("a", "Start", [], "", "same")]), Node("b", "End", [], "", "same"), Edge("g", "b", "ships", "solid", "", "same"), Pin("g", "1", "By noon", "plain")])',
    nameOf,
  );
  const both = selectBlocks(grouped, {
    kind: "some",
    elements: ["route/a", "route/b"],
  });
  if (both.kind !== "selected") throw new Error(both.why);
  expect(flowchart(both.blocks)).toContain("ships");
  expect(flowchart(both.blocks)).toContain("By noon");
  const one = selectBlocks(grouped, { kind: "some", elements: ["route/a"] });
  if (one.kind !== "selected") throw new Error(one.why);
  expect(flowchart(one.blocks)).not.toContain("ships");
});

test("a Chart exports as what its numbers count, then its numbers under its headings, a row for each place along the bottom", () => {
  const blocks = descriptionBlocks(
    'root = Stack("stack", [open])\nopen = Chart("Open PRs", "line", "PRs", ["Day", "Open", "Merged"], [["18 Nov", 40, 14], ["19 Nov", 37.5, 5]])',
    nameOf,
  );
  expect(blocks).toEqual([
    {
      kind: "group",
      names: ["open"],
      title: "Open PRs",
      children: [
        { kind: "text", text: "PRs" },
        {
          kind: "table",
          columns: ["Day", "Open", "Merged"],
          rows: [
            ["18 Nov", "40", "14"],
            ["19 Nov", "37.5", "5"],
          ],
        },
      ],
      columns: false,
    },
  ] as never);
});

test("a migration's marked fields, relations and what it leaves out survive export", () => {
  const source = flowchart(descriptionBlocks(Migration.sample.text, nameOf));
  for (const label of [
    "keeper_id uuid FK added",
    "size int → bigint changed",
    "owner_name removed",
    "Every row is rewritten.",
    "Not drawn: DO block",
  ])
    expect(source).toContain(label);
  expect(source.match(/-->/g)).toHaveLength(1);
});

test("each table's policies survive export with who, what and which rows", () => {
  const source = flowchart(descriptionBlocks(Policies.sample.text, nameOf));
  for (const label of [
    "plots · row security turned on",
    "added: read_own for member may select on keeper_id = current_member()",
    "removed: open_to_all",
  ])
    expect(source).toContain(label);
});

test("each risk keeps its prevention, or that it has none, on export", () => {
  const source = flowchart(descriptionBlocks(Risks.sample.text, nameOf));
  for (const label of [
    "Prevention: Each plot is read only through its own garden",
    "A count could be a minute old.<br/>Not prevented",
    "old plot names are deleted.<br/>Yours to judge",
  ])
    expect(source).toContain(label);
});
