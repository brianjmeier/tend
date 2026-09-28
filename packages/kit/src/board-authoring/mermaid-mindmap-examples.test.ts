import { expect, test } from "bun:test"
import { decodeBoardShape } from "../../../boards/src/board-geometry"
import { mermaidMindmap, readMindmap } from "./mermaid-mindmap"

/** Every literal `mermaid-example` fence in the official Mermaid 12.0.0
 * mindmap.md, fetched from the release tag and verified byte-for-byte against
 * its peeled commit 98a0945. Fence line numbers are one-based and inclusive.
 * Source: https://github.com/mermaid-js/mermaid/blob/mermaid%4012.0.0/packages/mermaid/src/docs/syntax/mindmap.md
 * SHA-256: 262394dbc1ab2e4f69be3a06dd9c970ddc6bcf338f877affc631b823c81ae8bc
 */
const examples = [
  { openLine: 64, closeLine: 67, name: "square", outcome: "native", source: "mindmap\n    id[I am a square]\n" },
  { openLine: 71, closeLine: 74, name: "rounded square", outcome: "native", source: "mindmap\n    id(I am a rounded square)\n" },
  { openLine: 78, closeLine: 81, name: "circle", outcome: "native", source: "mindmap\n    id((I am a circle))\n" },
  { openLine: 85, closeLine: 88, name: "bang", outcome: "bang", source: "mindmap\n    id))I am a bang((\n" },
  { openLine: 92, closeLine: 95, name: "cloud", outcome: "cloud", source: "mindmap\n    id)I am a cloud(\n" },
  { openLine: 99, closeLine: 102, name: "hexagon", outcome: "hexagon", source: "mindmap\n    id{{I am a hexagon}}\n" },
  { openLine: 106, closeLine: 109, name: "default", outcome: "native", source: "mindmap\n    I am the default shape\n" },
  { openLine: 119, closeLine: 126, name: "icons", outcome: "icon", source: "mindmap\n    Root\n        A\n        ::icon(fa fa-book)\n        B(B)\n        ::icon(mdi mdi-skull-outline)\n" },
  { openLine: 132, closeLine: 139, name: "classes", outcome: "class", source: "mindmap\n    Root\n        A[A]\n        :::urgent large\n        B(B)\n        C\n" },
  { openLine: 169, closeLine: 176, name: "Markdown strings", outcome: "Markdown string", source: "mindmap\n    id1[\"`**Root** with\na second line\nUnicode works too: 🤓`\"]\n      id2[\"`The dog in **the** hog... a *very long text* that wraps to a new line`\"]\n      id3[Regular labels still works]\n" },
] as const

const input = () => ({
  destination: { context: "design", board: "architecture" },
  board: { revision: 7, shapes: [] }, namespace: "docs12", origin: { x: 40, y: 60 },
})

for (const example of examples) {
  test(`Mermaid 12.0.0 mindmap.md:${example.openLine}-${example.closeLine} ${example.name}`, () => {
    if (example.outcome !== "native") {
      expect(() => mermaidMindmap(example.source, input())).toThrow(example.outcome)
      return
    }
    const parsed = readMindmap(example.source)
    const plan = mermaidMindmap(example.source, input())
    expect(plan.patch.ops).toHaveLength(2 * parsed.nodes.length - 1)
    for (const op of plan.patch.ops) {
      if (op.op !== "add") throw new Error("only additions expected")
      decodeBoardShape(op.shape, "result", detail => { throw new Error(detail) })
    }
  })
}
