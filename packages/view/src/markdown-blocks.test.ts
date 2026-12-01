import { expect, test } from "bun:test"

import { MOST_FOLDED, parseMarkdownBlocks, type MarkdownBlock } from "./markdown-blocks"

const depthOf = (blocks: readonly MarkdownBlock[]): number => Math.max(0, ...blocks.map((block) => (block.kind === "fold" ? 1 + depthOf(block.blocks) : 0)))

test(`folds nest at most ${MOST_FOLDED} deep, and a <details> line deeper than that is read as words, so thousands of them read in one pass`, () => {
  const nested = 3000
  const markdown = [...Array.from({ length: nested }, (_, at) => `<details><summary>Alder ${at}</summary>`), "Birch", ...Array.from({ length: nested }, () => "</details>")].join("\n")
  expect(depthOf(parseMarkdownBlocks(markdown))).toBe(MOST_FOLDED)
})
