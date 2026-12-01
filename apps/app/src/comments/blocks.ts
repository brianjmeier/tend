import { QUOTE_CHARS, type On } from "../../../../packages/protocol/src/index"
import { parseMarkdownBlocks, type MarkdownBlock } from "../../../../packages/view/src/markdown-blocks"

export type PageBlock = { readonly block: MarkdownBlock; readonly selector: string; readonly words: string }

export type Spot = { readonly kind: "block"; readonly index: number } | { readonly kind: "page"; readonly changed: boolean }

const single = (words: string): string => words.replace(/\s+/g, " ").trim()

const unmarked = (text: string): string =>
  text
    .replace(/`([^`\n]*)`/g, "$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/\[([^\]\n]+)\]\((?:<[^>\n]+>|[^)\s]+)\)/g, "$1")

const tagOf = (block: MarkdownBlock): string => {
  switch (block.kind) {
    case "heading":
      return `h${block.level}`
    case "paragraph":
      return "p"
    case "list":
      return block.ordered ? "ol" : "ul"
    case "quote":
      return "blockquote"
    case "code":
      return "pre"
    case "table":
      return "table"
    case "fold":
      return "details"
  }
}

function wordsOf(block: MarkdownBlock): string {
  switch (block.kind) {
    case "heading":
      return unmarked(block.text)
    case "paragraph":
    case "quote":
      return single(unmarked(block.lines.join(" ")))
    case "list":
      return single(block.items.flatMap((item) => item.map((part) => (part.kind === "text" ? unmarked(part.text) : part.lines.join(" ")))).join(" "))
    case "code":
      return single(block.lines.join(" "))
    case "table":
      return single(block.rows.flat().map(unmarked).join(" "))
    case "fold":
      return single([unmarked(block.summary), ...block.blocks.map(wordsOf)].join(" "))
  }
}

export const blocksOf = (markdown: string): readonly PageBlock[] => {
  const blocks = parseMarkdownBlocks(markdown)
  const tags = blocks.map(tagOf)
  return blocks.map((block, index) => {
    const tag = tags[index]!
    const place = tags.slice(0, index + 1).filter((each) => each === tag).length
    return { block, selector: `${tag}:nth-of-type(${place})`, words: wordsOf(block) }
  })
}

export const headOf = (blocks: readonly PageBlock[]): PageBlock | null => blocks.find((one) => one.block.kind === "heading") ?? null

export const quoteOf = (blockWords: string, selected: string): string => {
  const chosen = single(selected)
  return (chosen === "" ? single(blockWords) : chosen).slice(0, QUOTE_CHARS)
}

const holds = (block: PageBlock, quote: string): boolean => single(block.words).includes(single(quote))

export const placeOn = (on: On, blocks: readonly PageBlock[]): Spot => {
  if (on.kind !== "element") return { kind: "page", changed: false }
  const named = blocks.findIndex((block) => block.selector === on.selector && holds(block, on.quote))
  const index = named === -1 ? blocks.findIndex((block) => holds(block, on.quote)) : named
  return index === -1 ? { kind: "page", changed: true } : { kind: "block", index }
}
