import { PAGE_ALL_WORDS, PAGE_COLOURS, PAGE_RUN_WORDS, PAGE_SHOWING_WORDS, type PageBody } from "../../protocol/src/index"
import { parseMarkdownBlocks, type ListItem, type MarkdownBlock } from "./markdown-blocks"

const NAMED_COLOURS = new Set(
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen".split(" "),
)

const COLOUR_ATTRIBUTES = new Set(["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color", "bgcolor"])

const RAW_TEXT = new Set(["script", "style", "template", "title", "textarea"])

const BLOCKS = new Set(["address", "article", "aside", "blockquote", "br", "caption", "dd", "details", "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "summary", "table", "td", "th", "tr", "ul", "svg", "text", "tspan", "g", "foreignobject"])

const HEX = /#([0-9a-f]+)(?![\w-])/gi

const FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/gi

const WORD = /(?<![\w.#-])[a-z]+(?![\w-])/gi

type Found = { readonly at: number; readonly colour: string }

const literalsIn = (value: string): readonly string[] => {
  const plain = value.replace(/"[^"]*"|'[^']*'/g, (quoted) => " ".repeat(quoted.length)).replace(/url\([^)]*\)|var\(\s*--[\w-]+/gi, (skipped) => " ".repeat(skipped.length))
  const hexes = [...plain.matchAll(HEX)].filter((match) => [3, 4, 6, 8].includes(match[1]!.length)).map((match): Found => ({ at: match.index, colour: match[0] }))
  const functions = [...plain.matchAll(FUNCTION)].map((match): Found => ({ at: match.index, colour: match[0] }))
  const named = [...plain.matchAll(WORD)].filter((match) => NAMED_COLOURS.has(match[0].toLowerCase())).map((match): Found => ({ at: match.index, colour: match[0] }))
  return [...hexes, ...functions, ...named].sort((one, other) => one.at - other.at).map((found) => found.colour)
}

const DECLARATION = /([-\w]+)\s*:\s*([^;{}]+)/g

const stylesheetLiterals = (css: string): readonly string[] => [...css.replace(/\/\*[\s\S]*?\*\//g, " ").matchAll(DECLARATION)].flatMap((match) => literalsIn(match[2]!))

type Tag = { readonly name: string; readonly closing: boolean; readonly attributes: ReadonlyMap<string, string> }

type Piece = { readonly kind: "tag"; readonly tag: Tag } | { readonly kind: "text"; readonly text: string; readonly raw: string | null }

const ATTRIBUTE = /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g

const attributesOf = (written: string): ReadonlyMap<string, string> => new Map([...written.matchAll(ATTRIBUTE)].map((match) => [match[1]!.toLowerCase(), match[2] ?? match[3] ?? match[4] ?? ""]))

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/y

const TAG_START = /^<\/?[a-zA-Z]/

const tagAt = (html: string, at: number): RegExpExecArray | null => {
  TAG.lastIndex = at
  return TAG.exec(html)
}

const piecesOf = (html: string): readonly Piece[] => {
  const lower = html.toLowerCase()
  const pieces: Piece[] = []
  let at = 0
  while (at < html.length) {
    const opens = html[at] === "<" && TAG_START.test(html.slice(at, at + 3))
    const tag = opens ? tagAt(html, at) : null
    if (opens && tag === null) {
      at = html.length
    } else if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at + 4)
      at = end === -1 ? html.length : end + 3
    } else if (tag !== null) {
      const name = tag[2]!.toLowerCase()
      const closing = tag[1] === "/"
      pieces.push({ kind: "tag", tag: { name, closing, attributes: attributesOf(tag[3]!) } })
      at += tag[0].length
      if (!closing && RAW_TEXT.has(name)) {
        const end = lower.indexOf(`</${name}`, at)
        const stop = end === -1 ? html.length : end
        pieces.push({ kind: "text", text: html.slice(at, stop), raw: name })
        at = stop
      }
    } else {
      const next = html.indexOf("<", at + 1)
      const stop = next === -1 ? html.length : next
      pieces.push({ kind: "text", text: html.slice(at, stop), raw: null })
      at = stop
    }
  }
  return pieces
}

type Fold = { readonly closed: boolean; summary: boolean }

type Count = { showing: number; all: number; longest: number; run: number; readonly colours: string[] }

const wordsIn = (text: string): number =>
  text
    .replace(/&nbsp;|&#160;/gi, " ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length

const hidden = (folds: readonly Fold[]): boolean => folds.some((fold, at) => fold.closed && !(at === folds.length - 1 && fold.summary))

const tagColours = (tag: Tag): readonly string[] =>
  [...tag.attributes].flatMap(([name, value]) => {
    if (name === "style") return literalsIn(value).map((colour) => `${colour} in a style attribute`)
    if (COLOUR_ATTRIBUTES.has(name)) return literalsIn(value).length === 0 ? [] : [`${name}="${value}"`]
    return []
  })

const ended = (count: Count): void => {
  count.longest = Math.max(count.longest, count.run)
  count.run = 0
}

const tagged = (count: Count, folds: Fold[], tag: Tag): void => {
  if (BLOCKS.has(tag.name)) ended(count)
  if (tag.closing && tag.name === "details") folds.pop()
  if (tag.closing && tag.name === "summary" && folds.length > 0) folds[folds.length - 1]!.summary = false
  if (tag.closing) return
  count.colours.push(...tagColours(tag))
  if (tag.name === "details") folds.push({ closed: !tag.attributes.has("open"), summary: false })
  if (tag.name === "summary" && folds.length > 0) folds[folds.length - 1]!.summary = true
}

const counted = (html: string): Count => {
  const count: Count = { showing: 0, all: 0, longest: 0, run: 0, colours: [] }
  const folds: Fold[] = []
  piecesOf(html).forEach((piece) => {
    if (piece.kind === "tag") return tagged(count, folds, piece.tag)
    if (piece.raw === "style") return void count.colours.push(...stylesheetLiterals(piece.text).map((colour) => `${colour} in a <style> element`))
    if (piece.raw !== null) return
    const words = wordsIn(piece.text)
    count.all += words
    count.run += words
    if (!hidden(folds)) count.showing += words
  })
  ended(count)
  return count
}

const escaped = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

const itemHtml = (item: ListItem): string => `<li>${item.map((part) => (part.kind === "text" ? escaped(part.text) : `<pre>${escaped(part.lines.join("\n"))}</pre>`)).join("")}</li>`

const blockHtml = (block: MarkdownBlock): string => {
  switch (block.kind) {
    case "code":
      return `<pre>${escaped(block.lines.join("\n"))}</pre>`
    case "heading":
      return `<h${block.level}>${escaped(block.text)}</h${block.level}>`
    case "list":
      return `<ul>${block.items.map(itemHtml).join("")}</ul>`
    case "quote":
      return `<blockquote>${escaped(block.lines.join(" "))}</blockquote>`
    case "table":
      return `<table>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${escaped(cell)}</td>`).join("")}</tr>`).join("")}</table>`
    case "paragraph":
      return `<p>${escaped(block.lines.join(" "))}</p>`
    case "fold":
      return `<details><summary>${escaped(block.summary)}</summary>${block.blocks.map(blockHtml).join("")}</details>`
  }
}

const htmlOf = (body: PageBody): string => (body.kind === "markdown" ? parseMarkdownBlocks(body.markdown).map(blockHtml).join("") : body.html)

const BOARD_IS = "A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again"

const overBounds = (count: Count): readonly string[] => [
  ...(count.showing > PAGE_SHOWING_WORDS ? [`shows ${count.showing.toLocaleString("en-US")} words before anything is pressed, and a page shows at most ${PAGE_SHOWING_WORDS}`] : []),
  ...(count.all > PAGE_ALL_WORDS ? [`holds ${count.all.toLocaleString("en-US")} words in all, and a page holds at most ${PAGE_ALL_WORDS.toLocaleString("en-US")}`] : []),
  ...(count.longest > PAGE_RUN_WORDS ? [`has a paragraph or list item of ${count.longest.toLocaleString("en-US")} words, and each holds at most ${PAGE_RUN_WORDS}`] : []),
]

export const pageRefusal = (page: string, body: PageBody): string | null => {
  const count = counted(htmlOf(body))
  if (count.colours.length > 0) return `page ${page} names its own colours: ${count.colours.slice(0, 3).join(", ")}. ${PAGE_COLOURS}`
  const over = overBounds(count)
  if (over.length === 0) return null
  return `page ${page} ${over.join("; it ")}. ${BOARD_IS}`
}
