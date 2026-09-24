/**
 * What the boards package knows about a Mermaid diagram (BD-53): only what
 * a label and a screen need, and nothing of what the diagram says.
 *
 * The board keeps a diagram's source as bounded text and never parses it.
 * These helpers are pure, DOM-free and Mermaid-free, and shared by the
 * daemon, the kit and the renderer:
 *
 * - `mermaidHeader` and `mermaidLabel` read the header keyword and the
 *   title — the two things the agent's image names on its placeholder, and
 *   the one thing `boardMermaid` routes on. They interpret nothing else.
 * - `cleanMermaidSvg` is the one gate between Mermaid's output and a page:
 *   whatever a source made Mermaid draw, no script, handler, link, outside
 *   fetch or unscoped style survives it.
 * - `mermaidDigest` names a source for a renderer's cache, and `fitDiagram`
 *   contains a drawing in its box.
 */

/** Every header keyword Mermaid 12.0.0 starts a diagram with, as the
 *  type table in BD-53 lists them — ZenUML's included, so a ZenUML source
 *  is named for what it is even though the board does not draw it. */
export const MERMAID_HEADER_KEYWORDS: readonly string[] = Object.freeze([
  "flowchart",
  "graph",
  "flowchart-elk",
  "swimlane-beta",
  "sequenceDiagram",
  "classDiagram",
  "stateDiagram-v2",
  "stateDiagram",
  "erDiagram",
  "journey",
  "gantt",
  "pie",
  "quadrantChart",
  "requirementDiagram",
  "usecase-beta",
  "gitGraph",
  "C4Context",
  "C4Container",
  "C4Component",
  "C4Dynamic",
  "C4Deployment",
  "mindmap",
  "timeline",
  "zenuml",
  "sankey",
  "sankey-beta",
  "xychart",
  "xychart-beta",
  "block",
  "block-beta",
  "packet",
  "packet-beta",
  "kanban",
  "architecture-beta",
  "radar-beta",
  "eventmodeling",
  "treemap-beta",
  "venn-beta",
  "ishikawa-beta",
  "wardley-beta",
  "cynefin-beta",
  "treeView-beta",
  "agentflow-beta",
  "railroad-ebnf-beta",
  "railroad-abnf-beta",
  "railroad-peg-beta",
  "railroad-beta",
  "info",
])

const BOM = String.fromCharCode(0xfeff)

export type MermaidHeader = {
  /** The first token of the first line that is not front matter, a
   *  directive, a comment or blank. Absent when there is no such line. */
  keyword?: string
  title?: string
}

const unquote = (value: string): string => {
  const trimmed = value.trim()
  const first = trimmed[0]
  return trimmed.length >= 2 && (first === '"' || first === "'") && trimmed.at(-1) === first
    ? trimmed.slice(1, -1).trim()
    : trimmed
}

const TITLE_STATEMENT = /^\s*title\s+(.*\S)\s*$/

/** The header keyword and the title, read past a BOM, `---` front matter,
 *  `%%{…}%%` directives (on one line or several), `%%` comments and blank
 *  lines. The title is the front matter's top-level `title:`, else a
 *  `title …` on the header line (`pie title Pets`), else the first `title`
 *  statement on a diagram line. */
export const mermaidHeader = (source: string): MermaidHeader => {
  const lines = (source.startsWith(BOM) ? source.slice(1) : source).split(/\r\n|\r|\n/)
  let at = 0
  while (at < lines.length && lines[at]!.trim() === "") at += 1
  let title: string | undefined
  if (lines[at]?.trim() === "---") {
    const close = lines.findIndex((line, index) => index > at && line.trim() === "---")
    if (close !== -1) {
      for (const line of lines.slice(at + 1, close)) {
        const found = /^title:\s*(.*)$/.exec(line)
        if (found !== null && unquote(found[1]!) !== "") {
          title = unquote(found[1]!)
          break
        }
      }
      at = close + 1
    }
  }
  let header: string | undefined
  for (; at < lines.length; at += 1) {
    const line = lines[at]!.trim()
    if (line === "" || (line.startsWith("%%") && !line.startsWith("%%{"))) continue
    if (!line.startsWith("%%{")) {
      header = line
      break
    }
    /* A directive runs to its `}%%`, perhaps lines later; what follows it
       on that line is read as the next line. */
    let end = lines[at]!.indexOf("}%%")
    while (end === -1 && at + 1 < lines.length) {
      at += 1
      end = lines[at]!.indexOf("}%%")
    }
    if (end === -1) break
    const rest = lines[at]!.slice(end + 3).trim()
    if (rest !== "" && !rest.startsWith("%%")) {
      header = rest
      break
    }
  }
  if (header === undefined) return title === undefined ? {} : { title }
  const keyword = /^[^\s;]+/.exec(header)![0]
  if (title === undefined) {
    const onHeader = /(?:^|\s)title\s+(.*\S)\s*$/.exec(header.slice(keyword.length))
    if (onHeader !== null) title = unquote(onHeader[1]!)
  }
  if (title === undefined) {
    for (const line of lines.slice(at + 1)) {
      if (line.trim().startsWith("%%")) continue
      const found = TITLE_STATEMENT.exec(line)
      if (found !== null && unquote(found[1]!) !== "") {
        title = unquote(found[1]!)
        break
      }
    }
  }
  return title === undefined || title === "" ? { keyword } : { keyword, title }
}

export type MermaidLabel = {
  /** The header keyword, when it is one of Mermaid's. */
  type?: string
  title?: string
  /** "Mermaid <keyword>", or "Mermaid diagram" when the keyword is not
   *  one of Mermaid's. */
  text: string
}

/** What the agent's image prints on a diagram's placeholder. */
export const mermaidLabel = (source: string): MermaidLabel => {
  const { keyword, title } = mermaidHeader(source)
  const type = keyword !== undefined && MERMAID_HEADER_KEYWORDS.includes(keyword) ? keyword : undefined
  return {
    ...(type === undefined ? {} : { type }),
    ...(title === undefined ? {} : { title }),
    text: type === undefined ? "Mermaid diagram" : `Mermaid ${type}`,
  }
}

/** The label on one line: "Mermaid <type> — <title>", or without the title. */
export const mermaidLabelLine = (label: MermaidLabel): string =>
  label.title === undefined ? label.text : `${label.text} — ${label.title}`

/* ————— the SVG gate ————— */

type Attribute = { name: string; value: string }
type Token =
  | { kind: "text"; text: string }
  | { kind: "open"; name: string; attributes: Attribute[]; selfClosing: boolean }
  | { kind: "close"; name: string }

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: String.fromCharCode(0xa0) }

/** The character a numeric reference or CSS escape names; U+FFFD for
 *  zero, a surrogate or past Unicode, as a browser reads them. */
const characterOf = (code: number): string =>
  code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : String.fromCharCode(0xfffd)

const decodeEntities = (text: string): string =>
  text.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g, (whole, body: string) => {
    if (body[0] !== "#") return NAMED[body] ?? whole
    return characterOf(body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10))
  })

const escapeText = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const escapeAttribute = (text: string): string => escapeText(text).replace(/"/g, "&quot;")

/** HTML's void elements never close, so they cannot hold what follows. */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])

/** Markup read as XML, leniently: a tag that does not parse is text, and
 *  what a comment, doctype or processing instruction says is dropped. */
const tokenize = (markup: string): Token[] => {
  const tokens: Token[] = []
  let at = 0
  const text = (value: string) => {
    if (value !== "") tokens.push({ kind: "text", text: value })
  }
  while (at < markup.length) {
    const lt = markup.indexOf("<", at)
    if (lt === -1) {
      text(decodeEntities(markup.slice(at)))
      break
    }
    text(decodeEntities(markup.slice(at, lt)))
    at = lt
    const skipPast = (end: string) => {
      const found = markup.indexOf(end, at)
      at = found === -1 ? markup.length : found + end.length
    }
    if (markup.startsWith("<!--", at)) {
      skipPast("-->")
    } else if (markup.startsWith("<![CDATA[", at)) {
      const end = markup.indexOf("]]>", at)
      text(markup.slice(at + 9, end === -1 ? markup.length : end))
      at = end === -1 ? markup.length : end + 3
    } else if (markup[at + 1] === "!" || markup[at + 1] === "?") {
      skipPast(">")
    } else if (markup[at + 1] === "/") {
      const name = /^<\/([^\s/>]+)/.exec(markup.slice(at))
      skipPast(">")
      if (name !== null) tokens.push({ kind: "close", name: name[1]! })
    } else if (/[A-Za-z]/.test(markup[at + 1] ?? "")) {
      const name = /^<([^\s/>]+)/.exec(markup.slice(at))![1]!
      at += name.length + 1
      const attributes: Attribute[] = []
      let selfClosing = false
      while (at < markup.length) {
        while (/\s/.test(markup[at] ?? "")) at += 1
        if (markup.startsWith("/>", at)) {
          selfClosing = true
          at += 2
          break
        }
        if (markup[at] === ">") {
          at += 1
          break
        }
        const attribute = /^[^\s=/>]+/.exec(markup.slice(at))
        if (attribute === null) {
          at += 1
          continue
        }
        at += attribute[0].length
        while (/\s/.test(markup[at] ?? "")) at += 1
        let value = ""
        if (markup[at] === "=") {
          at += 1
          while (/\s/.test(markup[at] ?? "")) at += 1
          const quote = markup[at]
          if (quote === '"' || quote === "'") {
            const end = markup.indexOf(quote, at + 1)
            value = markup.slice(at + 1, end === -1 ? markup.length : end)
            at = end === -1 ? markup.length : end + 1
          } else {
            const bare = /^[^\s>]*/.exec(markup.slice(at))![0]
            value = bare
            at += bare.length
          }
        }
        attributes.push({ name: attribute[0], value: decodeEntities(value) })
      }
      tokens.push({ kind: "open", name, attributes, selfClosing: selfClosing || VOID.has(name.toLowerCase()) })
    } else {
      text("<")
      at += 1
    }
  }
  return tokens
}

/** Removed with everything inside them: what runs, what embeds another
 *  document, and what animates (an animation can rewrite an href). */
const DROPPED = new Set([
  "script", "iframe", "frame", "frameset", "embed", "object", "applet", "noscript", "template",
  "set", "animate", "animatemotion", "animatetransform", "animatecolor", "discard", "mpath",
  "handler", "listener",
])

/** The SVG elements a drawing is made of. Any other element — an `a`, or
 *  HTML that would break out of the SVG — is unwrapped: it goes, and what
 *  it held stays. */
const SVG_ELEMENTS = new Set([
  "svg", "g", "defs", "symbol", "use", "desc", "title", "metadata", "switch", "view",
  "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "textpath",
  "marker", "pattern", "clippath", "mask", "lineargradient", "radialgradient", "stop", "image",
  "filter", "feblend", "fecolormatrix", "fecomponenttransfer", "fecomposite", "feconvolvematrix",
  "fediffuselighting", "fedisplacementmap", "fedistantlight", "fedropshadow", "feflood", "fefunca",
  "fefuncb", "fefuncg", "fefuncr", "fegaussianblur", "feimage", "femerge", "femergenode",
  "femorphology", "feoffset", "fepointlight", "fespecularlighting", "fespotlight", "fetile",
  "feturbulence",
])

const SAFE_REFERENCE = /^(#|data:image\/(png|jpeg|gif|webp)[;,])/i
const isReference = (name: string): boolean => name === "href" || name === "src" || name.endsWith(":href")

/** CSS as the browser reads it: a `\` escape — `\72` or `\000072 ` for
 *  `r`, `\(` for `(` — stands for its character, so `u\72l(` is the `url(`
 *  token. Every check below reads this form and never the raw text. */
const unescapeCss = (css: string): string =>
  css.replace(/\\([0-9a-fA-F]{1,6})[ \t\n\f\r]?|\\(.)/g, (whole, hex: string | undefined, char: string | undefined) =>
    hex === undefined ? (char ?? whole) : characterOf(Number.parseInt(hex, 16)),
  )

/** Every `url(…)` in `read` — CSS already unescaped — points inside the
 *  document (`#…`). */
const urlsAreLocalIn = (read: string): boolean => {
  const urls = /url\(\s*(["']?)\s*([^"')]*)/gi
  for (let found = urls.exec(read); found !== null; found = urls.exec(read)) {
    if (!found[2]!.startsWith("#")) return false
  }
  return true
}

const urlsAreLocal = (css: string): boolean => urlsAreLocalIn(unescapeCss(css))

/** A declaration that fetches from outside, or runs anything, is dropped. */
const isSafeDeclaration = (declaration: string): boolean => {
  const read = unescapeCss(declaration)
  return urlsAreLocalIn(read) && !/image-set\(|image\(|cross-fade\(|expression\(|-moz-binding|(^|[\s;])behavior\s*:|@import/i.test(read)
}

/** Split at `separator` outside strings, parentheses and brackets. */
const splitTopLevel = (text: string, separator: string): string[] => {
  const parts: string[] = []
  let depth = 0
  let quote: string | undefined
  let start = 0
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]!
    if (quote !== undefined) {
      if (char === "\\") at += 1
      else if (char === quote) quote = undefined
    } else if (char === '"' || char === "'") quote = char
    else if (char === "(" || char === "[") depth += 1
    else if ((char === ")" || char === "]") && depth > 0) depth -= 1
    else if (char === separator && depth === 0) {
      parts.push(text.slice(start, at))
      start = at + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

const declarations = (block: string): string =>
  splitTopLevel(block, ";")
    .map((declaration) => declaration.trim())
    .filter((declaration) => declaration !== "" && isSafeDeclaration(declaration))
    .join(";")

type CssItem = { prelude: string; block?: string }

/** Top-level rules and statements, comments removed. */
const cssItems = (css: string): CssItem[] => {
  const items: CssItem[] = []
  let start = 0
  let at = 0
  let quote: string | undefined
  while (at < css.length) {
    const char = css[at]!
    if (quote !== undefined) {
      if (char === "\\") at += 1
      else if (char === quote) quote = undefined
      at += 1
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
    } else if (char === ";") {
      items.push({ prelude: css.slice(start, at) })
      start = at + 1
    } else if (char === "{") {
      let depth = 1
      let end = at + 1
      let inner: string | undefined
      for (; end < css.length && depth > 0; end += 1) {
        const next = css[end]!
        if (inner !== undefined) {
          if (next === "\\") end += 1
          else if (next === inner) inner = undefined
        } else if (next === '"' || next === "'") inner = next
        else if (next === "{") depth += 1
        else if (next === "}") depth -= 1
      }
      items.push({ prelude: css.slice(start, at), block: css.slice(at + 1, depth === 0 ? end - 1 : end) })
      at = end
      start = end
      continue
    }
    at += 1
  }
  if (css.slice(start).trim() !== "") items.push({ prelude: css.slice(start) })
  return items
}

const IDENT = /[A-Za-z0-9_\-\\]/

/** Only rules scoped to this render survive, so a diagram's style cannot
 *  restyle the board; conditional groups keep their scoped rules; every
 *  other at-rule — an import, a font, keyframes, whose names are the
 *  page's — goes. */
const scopeCss = (css: string, renderId: string): string => {
  const scope = `#${renderId}`
  const scoped = (selector: string): boolean => {
    const trimmed = selector.trim()
    return trimmed.startsWith(scope) && !IDENT.test(trimmed[scope.length] ?? "")
  }
  return cssItems(css.replace(/\/\*[\s\S]*?(\*\/|$)/g, ""))
    .flatMap((item): string[] => {
      const prelude = item.prelude.trim()
      if (item.block === undefined || prelude === "") return []
      if (prelude.startsWith("@")) {
        if (!/^@(media|supports)\b/i.test(prelude)) return []
        const inner = scopeCss(item.block, renderId)
        return inner === "" ? [] : [`${prelude}{${inner}}`]
      }
      if (!splitTopLevel(prelude, ",").every(scoped)) return []
      const kept = declarations(item.block)
      return kept === "" ? [] : [`${prelude}{${kept}}`]
    })
    .join("")
}

const keptAttributes = (attributes: readonly Attribute[]): string =>
  attributes
    .flatMap(({ name, value }): string[] => {
      const lower = name.toLowerCase()
      if (!/^[A-Za-z_:][A-Za-z0-9_:.-]*$/.test(name) || lower.startsWith("on")) return []
      if (isReference(lower)) return SAFE_REFERENCE.test(value.trim()) ? [` ${name}="${escapeAttribute(value.trim())}"`] : []
      if (lower === "style") {
        const kept = declarations(value)
        return kept === "" ? [] : [` ${name}="${escapeAttribute(kept)}"`]
      }
      return urlsAreLocal(value) ? [` ${name}="${escapeAttribute(value)}"`] : []
    })
    .join("")

const numberOf = (attributes: readonly Attribute[], name: string): number | undefined => {
  const found = attributes.find((attribute) => attribute.name.toLowerCase() === name)
  const value = found === undefined ? Number.NaN : Number(found.value)
  return Number.isFinite(value) ? value : undefined
}

const format = (n: number): string => String(Math.round(n * 1000) / 1000)

/**
 * Mermaid's SVG, cleaned before any of it reaches a page. It is read as
 * XML and written out again, escaped, so nothing passes through as it came:
 *
 * - `script`, frames, `embed`, `object` and animation elements go, with
 *   everything inside them; an `a`, and any element that is not SVG, is
 *   unwrapped, keeping what it held;
 * - every `on…` handler goes; `href`, `xlink:href` and `src` stay only for
 *   a `#fragment` or a PNG, JPEG, GIF or WebP `data:` image; a paint or
 *   style that fetches a `url(…)` from outside goes — read with its CSS
 *   escapes resolved, so `u\72l(` is `url(` here as it is to the browser;
 * - a `foreignObject` becomes SVG `<text>` of the words inside it;
 * - a `<style>` keeps only the rules whose every selector starts with
 *   `#<renderId>`, so it styles this drawing and nothing else on the page.
 */
export const cleanMermaidSvg = (svg: string, renderId: string): string => {
  const out: string[] = []
  type Open = { name: string; written?: string }
  const open: Open[] = []
  let dropping: { name: string; depth: number } | undefined
  let foreign: { depth: number; words: string[]; x?: number; y?: number } | undefined
  let style: string[] | undefined
  const writeStyle = (css: readonly string[]) => {
    const kept = scopeCss(css.join(""), renderId)
    if (kept !== "") out.push(`<style>${escapeText(kept)}</style>`)
  }
  for (const token of tokenize(svg)) {
    const name = token.kind === "text" ? "" : token.name.toLowerCase()
    if (dropping !== undefined) {
      if (token.kind === "open" && name === dropping.name && !token.selfClosing) dropping.depth += 1
      if (token.kind === "close" && name === dropping.name && --dropping.depth === 0) dropping = undefined
      continue
    }
    if (foreign !== undefined) {
      if (token.kind === "text") foreign.words.push(token.text)
      else if (token.kind === "open" && name === "foreignobject" && !token.selfClosing) foreign.depth += 1
      else if (token.kind === "close" && name === "foreignobject" && --foreign.depth === 0) {
        const words = foreign.words.join(" ").replace(/\s+/g, " ").trim()
        const place = `${foreign.x === undefined ? "" : ` x="${format(foreign.x)}"`}${foreign.y === undefined ? "" : ` y="${format(foreign.y)}"`}`
        if (words !== "") out.push(`<text${place} dominant-baseline="middle">${escapeText(words)}</text>`)
        foreign = undefined
      }
      continue
    }
    if (style !== undefined) {
      if (token.kind === "text") style.push(token.text)
      else if (token.kind === "close" && name === "style") {
        writeStyle(style)
        style = undefined
      }
      continue
    }
    if (token.kind === "text") {
      out.push(escapeText(token.text))
      continue
    }
    if (token.kind === "close") {
      const index = open.map((entry) => entry.name).lastIndexOf(name)
      if (index === -1) continue
      for (const entry of open.splice(index).reverse()) if (entry.written !== undefined) out.push(`</${entry.written}>`)
      continue
    }
    if (DROPPED.has(name)) {
      if (!token.selfClosing) dropping = { name, depth: 1 }
      continue
    }
    if (name === "foreignobject") {
      if (!token.selfClosing) {
        const x = numberOf(token.attributes, "x")
        const y = numberOf(token.attributes, "y")
        const height = numberOf(token.attributes, "height")
        foreign = {
          depth: 1,
          words: [],
          ...(x === undefined ? {} : { x }),
          ...(y === undefined ? {} : { y: y + (height ?? 0) / 2 }),
        }
      }
      continue
    }
    if (name === "style") {
      if (!token.selfClosing) style = []
      continue
    }
    if (!SVG_ELEMENTS.has(name)) {
      if (!token.selfClosing) open.push({ name })
      continue
    }
    out.push(`<${token.name}${keptAttributes(token.attributes)}${token.selfClosing ? "/>" : ">"}`)
    if (!token.selfClosing) open.push({ name, written: token.name })
  }
  if (style !== undefined) writeStyle(style)
  for (const entry of open.reverse()) if (entry.written !== undefined) out.push(`</${entry.written}>`)
  return out.join("")
}

/* ————— naming and fitting a drawing ————— */

const utf8 = new TextEncoder()

/** FNV-1a, 64 bits, over the source's UTF-8 bytes, as 16 hex digits —
 *  synchronous, so a renderer can key a cache by it while it draws. The
 *  arithmetic runs on four 16-bit limbs, so no step leaves a double's
 *  exact range. */
export const mermaidDigest = (source: string): string => {
  let h0 = 0x2325, h1 = 0x8422, h2 = 0x9ce4, h3 = 0xcbf2
  for (const byte of utf8.encode(source)) {
    h0 ^= byte
    /* × 0x100000001b3: 0x1b3 on every limb, and 2^40 is 0x100 on limb two. */
    const t0 = h0 * 0x1b3
    const t1 = h1 * 0x1b3 + (t0 >>> 16)
    const t2 = h2 * 0x1b3 + h0 * 0x100 + (t1 >>> 16)
    const t3 = h3 * 0x1b3 + h1 * 0x100 + (t2 >>> 16)
    h0 = t0 & 0xffff
    h1 = t1 & 0xffff
    h2 = t2 & 0xffff
    h3 = t3 & 0xffff
  }
  return [h3, h2, h1, h0].map((limb) => limb.toString(16).padStart(4, "0")).join("")
}

/** How far a drawing sits inside its box's edge, in board px. */
export const MERMAID_FIT_INSET = 12

export type DiagramFit = { scale: number; dx: number; dy: number }

/** The drawing contained in the box: its aspect kept, centred, `inset` px
 *  clear of each edge, never cropped — `translate(dx, dy) scale(scale)`
 *  maps a point of the drawing onto the board. An empty drawing, or a box
 *  with no room inside its inset, is drawn at zero scale at the box's
 *  centre. */
export const fitDiagram = (
  box: { x: number; y: number; w: number; h: number },
  drawing: { x: number; y: number; w: number; h: number },
  inset = MERMAID_FIT_INSET,
): DiagramFit => {
  const roomW = box.w - 2 * inset
  const roomH = box.h - 2 * inset
  if (!(drawing.w > 0 && drawing.h > 0 && roomW > 0 && roomH > 0)) {
    return { scale: 0, dx: box.x + box.w / 2, dy: box.y + box.h / 2 }
  }
  const scale = Math.min(roomW / drawing.w, roomH / drawing.h)
  return {
    scale,
    dx: box.x + inset + (roomW - drawing.w * scale) / 2 - drawing.x * scale,
    dy: box.y + inset + (roomH - drawing.h * scale) / 2 - drawing.y * scale,
  }
}
