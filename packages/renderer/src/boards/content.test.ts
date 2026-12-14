import { expect, test } from "bun:test"
import { Diagram } from "../../../kit/src/parts/diagram/diagram"
import { descriptionBlocks, selectBlocks } from "./content"
import { flowchart } from "./mermaid"

const nameOf = (id: string) => id
const board = descriptionBlocks([
  'root = Stack("stack", [supplyMap, details])',
  'supplyMap = Card([Title("Map"), shipping])',
  'shipping = Graph("Shipping", [["a", "Pick", "", "", "", ""], ["b", "Pack", "", "", "", ""], ["c", "Sell", "", "", "", ""]], [["a", "b", "first"], ["b", "c", "next"]])',
  'details = Text("Private notes")',
].join("\n"), nameOf)

test("whole board, named statement and node selections keep only edges with both endpoints present", () => {
  const all = flowchart(board)
  expect(all).toContain("Private notes")
  expect(all).toContain("Sell")
  const part = selectBlocks(board, ["supply-map/a", "supply-map/b"])
  if (part.kind !== "selected") throw new Error(part.why)
  const drawn = flowchart(part.blocks)
  expect(drawn).toContain("Pick")
  expect(drawn).toContain("Pack")
  expect(drawn).toContain("first")
  expect(drawn).not.toContain("next")
  expect(drawn).not.toContain("Sell")
  expect(drawn).not.toContain("Private notes")
  expect(selectBlocks(board, ["shipping"]).kind).toBe("selected")
  expect(selectBlocks(board, ["details", "missing"]).kind).toBe("refused")
  expect(selectBlocks(board, ["supply-map/missing"]).kind).toBe("refused")
})

test("the kit diagram's groups, node states, pins and arrows survive export", () => {
  const source = flowchart(descriptionBlocks(Diagram.sample.text, nameOf))
  for (const label of ["Daemon", "Sync queue", "bottleneck", "sealed batch", "RPC receiver", "New retry boundary"]) expect(source).toContain(label)
  expect(source.match(/-->|-\.->/g)).toHaveLength(2)
})

test("labels cannot break out into Mermaid directives, links or markup", () => {
  const source = flowchart(descriptionBlocks('root = Stack("stack", [Text("end\\\" ]\\n%%{init: x}%%\\nclick x <script>")])', nameOf))
  expect(source).not.toContain("%%")
  expect(source).not.toContain("\nclick")
  expect(source).not.toContain("<script>")
})

test("a single note in a conversation remains selectable by its name and the title the person picked", () => {
  const only = descriptionBlocks('root = Stack("stack", [talk])\ntalk = Conversation("Talk", [routeMap])\nrouteMap = Card([Title("Garden map"), Text("Tulips")])', nameOf)
  for (const key of ["route-map", "Garden map"]) {
    const selected = selectBlocks(only, [key])
    if (selected.kind === "refused") throw new Error(selected.why)
    expect(flowchart(selected.blocks)).toContain("Tulips")
  }
})

test("arrows and pins may point at a whole group", () => {
  const grouped = descriptionBlocks('root = Stack("stack", [Diagram("Delivery", "flow", [Group("g", "Packing", "same", [Node("a", "Start", [], "", "same")]), Node("b", "End", [], "", "same"), Edge("g", "b", "ships", "solid", "", "same"), Pin("g", "1", "By noon", "plain")])])', nameOf)
  const source = flowchart(grouped)
  expect(source).toContain("By noon")
  expect(source).not.toContain("undefined")
  const packed = source.match(/subgraph (n\d+)\["Packing/)![1]
  expect(source).toContain(packed + " -->")
})
