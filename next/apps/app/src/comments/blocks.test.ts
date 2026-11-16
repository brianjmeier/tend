import { describe, expect, test } from "bun:test"

import { QUOTE_CHARS, type On } from "../../../../packages/protocol/src/index"
import { blocksOf, placeOn, quoteOf } from "./blocks"

const PAGE = ["# Rounding", "", "Round **half to even** on every `invoice` line.", "", "- Line totals round once.", "- Credits too.", "", "## Credits", "", "Credits round the [same way](https://example.test)."].join("\n")

const element = (selector: string, quote: string): On => ({ kind: "element", selector, quote })

describe("a markdown page's blocks", () => {
  test("are named by their tag and their place among the page's blocks of that tag", () => {
    expect(blocksOf(PAGE).map((block) => block.selector)).toEqual(["h1:nth-of-type(1)", "p:nth-of-type(1)", "ul:nth-of-type(1)", "h2:nth-of-type(1)", "p:nth-of-type(2)"])
  })

  test("hold the words a person reads, without the marks that drew them", () => {
    expect(blocksOf(PAGE).map((block) => block.words)).toEqual(["Rounding", "Round half to even on every invoice line.", "Line totals round once. Credits too.", "Credits", "Credits round the same way."])
  })

  test("name an ordered list, a quote, a code block and a table by their own tags", () => {
    const page = ["1. one", "", "> said", "", "```ts", "const a = 1", "```", "", "| A | B |", "| - | - |", "| 1 | 2 |"].join("\n")
    expect(blocksOf(page).map((block) => [block.selector, block.words])).toEqual([
      ["ol:nth-of-type(1)", "one"],
      ["blockquote:nth-of-type(1)", "said"],
      ["pre:nth-of-type(1)", "const a = 1"],
      ["table:nth-of-type(1)", "A B 1 2"],
    ])
  })
})

describe("a quote", () => {
  test("is the selected words when there are any, else the block's own, with its spaces made single", () => {
    expect(quoteOf("Round half  to\neven", "half  to\neven")).toBe("half to even")
    expect(quoteOf("Round half  to\neven", "  ")).toBe("Round half to even")
  })

  test("is cut to what the wire carries", () => {
    expect(quoteOf("a".repeat(QUOTE_CHARS + 20), "")).toHaveLength(QUOTE_CHARS)
  })
})

describe("where a thread is shown", () => {
  const blocks = blocksOf(PAGE)

  test("on the page as a whole is shown with the page", () => {
    expect(placeOn({ kind: "page" }, blocks)).toEqual({ kind: "page", changed: false })
  })

  test("is the block its selector names while that block still holds the quote", () => {
    expect(placeOn(element("p:nth-of-type(2)", "Credits"), blocks)).toEqual({ kind: "block", index: 4 })
  })

  test("is the first block that holds the quote when the named block no longer does", () => {
    const redrawn = blocksOf(`# Added above\n\n${PAGE}`)
    expect(placeOn(element("p:nth-of-type(1)", "half to even"), redrawn)).toEqual({ kind: "block", index: 2 })
  })

  test("is the page, saying the words changed, when no block holds the quote", () => {
    expect(placeOn(element("p:nth-of-type(1)", "half up"), blocks)).toEqual({ kind: "page", changed: true })
  })

  test("reads the quote with its spaces made single", () => {
    expect(placeOn(element("ul:nth-of-type(1)", "once.\nCredits"), blocks)).toEqual({ kind: "block", index: 2 })
  })
})
