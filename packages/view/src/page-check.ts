import { PAGE_ALL_WORDS, PAGE_COLOURS, PAGE_RUN_WORDS, PAGE_SHOWING_WORDS, type PageBody } from "../../protocol/src/index"
import { parseMarkdownBlocks, type ListItem, type MarkdownBlock } from "./markdown-blocks"

const NAMED_COLOURS = new Set(
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen canvas canvastext linktext visitedtext activetext buttonface buttontext buttonborder field fieldtext highlight highlighttext selecteditem selecteditemtext mark marktext graytext accentcolor accentcolortext activeborder activecaption appworkspace buttonhighlight buttonshadow captiontext inactiveborder inactivecaption inactivecaptiontext infobackground infotext menutext threeddarkshadow threedface threedhighlight threedlightshadow threedshadow windowframe windowtext".split(" "),
)

const COLOUR_ATTRIBUTES = new Set(["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color", "bgcolor", "values", "to", "from", "by", "text", "link", "vlink", "alink"])

const RAW_TEXT = new Set(["script", "style", "template", "title", "textarea"])

const UNSHOWN = new Set(["script", "style", "template", "title"])

const BLOCKS = new Set(["address", "article", "aside", "blockquote", "br", "caption", "dd", "details", "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "summary", "table", "td", "th", "tr", "ul", "svg", "text", "tspan", "g", "foreignobject"])

const HEX = /#([0-9a-f]+)(?![\w-])/gi

const FUNCTION = /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/gi

const WORD = /(?<![\w.#-])[a-z]+(?![\w-])/gi

const WEBKIT = /(?<![\w-])-webkit-(?:link|text|activelink|focus-ring-color)(?![\w-])/gi

type Found = { readonly at: number; readonly colour: string }

const literalsIn = (value: string): readonly string[] => {
  const plain = value.replace(/"[^"]*"|'[^']*'/g, (quoted) => " ".repeat(quoted.length)).replace(/url\([^)]*\)|var\(\s*--[\w-]+/gi, (skipped) => " ".repeat(skipped.length))
  const hexes = [...plain.matchAll(HEX)].filter((match) => [3, 4, 6, 8].includes(match[1]!.length)).map((match): Found => ({ at: match.index, colour: match[0] }))
  const functions = [...plain.matchAll(FUNCTION)].map((match): Found => ({ at: match.index, colour: match[0] }))
  const named = [...plain.matchAll(WORD)].filter((match) => NAMED_COLOURS.has(match[0].toLowerCase())).map((match): Found => ({ at: match.index, colour: match[0] }))
  const webkit = [...plain.matchAll(WEBKIT)].map((match): Found => ({ at: match.index, colour: match[0] }))
  return [...hexes, ...functions, ...named, ...webkit].sort((one, other) => one.at - other.at).map((found) => found.colour)
}

const DECLARATION = /([-\w]+)\s*:\s*([^;{}]+)/g

const stylesheetLiterals = (css: string): readonly string[] => [...css.replace(/\/\*[\s\S]*?\*\//g, " ").matchAll(DECLARATION)].flatMap((match) => literalsIn(match[2]!))

type Tag = { readonly name: string; readonly closing: boolean; readonly attributes: ReadonlyMap<string, string> }

type Piece = { readonly kind: "tag"; readonly tag: Tag } | { readonly kind: "text"; readonly text: string; readonly raw: string | null }

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", hairsp: " ", numsp: " ", puncsp: " ", emsp13: " ", emsp14: " ", MediumSpace: " ", NewLine: " ", Tab: " " }

const ENTITY = /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));?/g

const character = (code: number): string => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd")

const decoded = (written: string): string =>
  written.replace(ENTITY, (whole, decimal: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (decimal !== undefined) return character(Number(decimal))
    if (hex !== undefined) return character(parseInt(hex, 16))
    return ENTITIES[name ?? ""] ?? whole
  })

const ATTRIBUTE = /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g

const attributesOf = (written: string): ReadonlyMap<string, string> => new Map([...written.matchAll(ATTRIBUTE)].map((match) => [match[1]!.toLowerCase(), decoded(match[2] ?? match[3] ?? match[4] ?? "")]))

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

type Run = { words: number; readonly first: string[]; kind: string }

type Count = { showing: number; tables: number; all: number; readonly run: Run; longest: Run; readonly colours: string[]; readonly open: string[] }

const KINDS: Readonly<Record<string, string>> = { p: "paragraph", li: "list item", dd: "list item", dt: "list item", td: "table cell", th: "table cell", pre: "code block", blockquote: "quote", h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading", summary: "summary", caption: "caption", figcaption: "caption" }

const VOID = new Set(["br", "hr"])

const FIRST_WORDS = 6

const wordsOf = (text: string): readonly string[] => decoded(text).split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word))

const hidden = (folds: readonly Fold[]): boolean => folds.some((fold, at) => fold.closed && !(at === folds.length - 1 && fold.summary))

const tagColours = (tag: Tag): readonly string[] =>
  [...tag.attributes].flatMap(([name, value]) => {
    if (name === "style") return literalsIn(value).map((colour) => `${colour} in a style attribute`)
    if (COLOUR_ATTRIBUTES.has(name)) return literalsIn(value).length === 0 ? [] : [`${name}="${value}"`]
    return []
  })

const kindOf = (open: readonly string[]): string => KINDS[[...open].reverse().find((name) => name in KINDS) ?? ""] ?? "block of text"

const ended = (count: Count): void => {
  if (count.run.words > count.longest.words) count.longest = { words: count.run.words, first: [...count.run.first], kind: count.run.kind }
  count.run.words = 0
  count.run.first.length = 0
}

const closedTo = (open: string[], name: string): void => {
  const at = open.lastIndexOf(name)
  if (at !== -1) open.length = at
}

const tagged = (count: Count, folds: Fold[], tag: Tag): void => {
  if (BLOCKS.has(tag.name)) ended(count)
  if (tag.closing && tag.name === "details") folds.pop()
  if (tag.closing && tag.name === "summary" && folds.length > 0) folds[folds.length - 1]!.summary = false
  if (tag.closing) return closedTo(count.open, tag.name)
  if (BLOCKS.has(tag.name) && !VOID.has(tag.name)) count.open.push(tag.name)
  count.colours.push(...tagColours(tag))
  if (tag.name === "details") folds.push({ closed: !tag.attributes.has("open"), summary: false })
  if (tag.name === "summary" && folds.length > 0) folds[folds.length - 1]!.summary = true
}

const worded = (count: Count, folds: readonly Fold[], text: string): void => {
  const words = wordsOf(text)
  if (words.length === 0) return
  if (count.run.words === 0) count.run.kind = kindOf(count.open)
  count.run.first.push(...words.slice(0, FIRST_WORDS - count.run.first.length))
  count.all += words.length
  count.run.words += words.length
  if (hidden(folds)) return
  count.showing += words.length
  if (count.open.includes("table")) count.tables += words.length
}

const counted = (html: string): Count => {
  const count: Count = { showing: 0, tables: 0, all: 0, run: { words: 0, first: [], kind: "" }, longest: { words: 0, first: [], kind: "" }, colours: [], open: [] }
  const folds: Fold[] = []
  piecesOf(html).forEach((piece) => {
    if (piece.kind === "tag") return tagged(count, folds, piece.tag)
    if (piece.raw === "style") return void count.colours.push(...stylesheetLiterals(piece.text).map((colour) => `${colour} in a <style> element`))
    if (piece.raw !== null && UNSHOWN.has(piece.raw)) return
    worded(count, folds, piece.text)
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

const FOLD_REST = "put the rest behind <details> with a <summary> that says what is inside"

const ADVICE: Readonly<Record<string, string>> = { "table cell": "a cell holds a word or a short line", "code block": "a listing that long is reference, so put it behind <details> or give it as a file", summary: "a summary says in a few words what is inside" }

const numbered = (count: number): string => count.toLocaleString("en-US")

const showingOver = (count: Count): string => {
  const said = `shows ${numbered(count.showing)} words before anything is pressed`
  if (count.tables === 0 || count.showing - count.tables > PAGE_SHOWING_WORDS) return `${said}, and a page shows at most ${PAGE_SHOWING_WORDS}`
  return `${said}, ${numbered(count.tables)} of them in a table, and a page shows at most ${PAGE_SHOWING_WORDS}: show the rows that need the person and ${FOLD_REST}`
}

const runOver = (run: Run): string => `has a ${run.kind} of ${numbered(run.words)} words, starting "${run.first.join(" ")}…", and one holds at most ${PAGE_RUN_WORDS}: ${ADVICE[run.kind] ?? "say it in one short line"}`

const overBounds = (count: Count): readonly string[] => [
  ...(count.showing > PAGE_SHOWING_WORDS ? [showingOver(count)] : []),
  ...(count.all > PAGE_ALL_WORDS ? [`holds ${numbered(count.all)} words in all, and a page holds at most ${numbered(PAGE_ALL_WORDS)}`] : []),
  ...(count.longest.words > PAGE_RUN_WORDS ? [runOver(count.longest)] : []),
]

export const pageRefusal = (page: string, body: PageBody): string | null => {
  const count = counted(htmlOf(body))
  if (count.colours.length > 0) return `page ${page} names its own colours: ${count.colours.slice(0, 3).join(", ")}. ${PAGE_COLOURS}`
  const over = overBounds(count)
  if (over.length === 0) return null
  return `page ${page} ${over.join("; it ")}. ${BOARD_IS}`
}
