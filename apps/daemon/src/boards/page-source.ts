import { decodedAttribute } from "../../../../packages/boards/src/board-anchors"
import { speakably } from "../../../../packages/protocol/src/errors"

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])
export const SILENT_PAGE_TAGS: ReadonlySet<string> = new Set(["script", "style", "template", "noscript", "title"])
const CLOSED_BY: Record<string, ReadonlySet<string>> = {
  p: new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "table", "ul"]),
  li: new Set(["li"]),
  dt: new Set(["dt", "dd"]),
  dd: new Set(["dt", "dd"]),
  td: new Set(["td", "th", "tr"]),
  th: new Set(["td", "th", "tr"]),
  tr: new Set(["tr"]),
  option: new Set(["option", "optgroup"]),
}

type PageLeaf = { leaf: boolean; tag: string }

const closedBy = (tag: string, closer: string): boolean => CLOSED_BY[tag]?.has(closer) ?? false

export const replacePageLabel = (html: string, id: string, before: string, after: string): string => {
  const found: PageLeaf[] = []
  let active: PageLeaf | null = null
  let silent = 0
  new HTMLRewriter().on("*", {
    element(element) {
      if (active !== null) {
        if (closedBy(active.tag, element.tagName)) active = null
        else active.leaf = false
      }
      if (SILENT_PAGE_TAGS.has(element.tagName)) {
        silent += 1
        element.onEndTag(() => { silent -= 1 })
      }
      const named = element.getAttribute("id")
      if (silent === 0 && named !== null && decodedAttribute(named) === id) {
        const leaf: PageLeaf = { leaf: !VOID.has(element.tagName), tag: element.tagName }
        found.push(leaf)
        if (leaf.leaf) {
          active = leaf
          element.onEndTag(() => { if (active === leaf) active = null })
        }
      }
    },
    comments() { if (active !== null) active.leaf = false },
  }).transform(html)
  const leaf = found[0]
  if (found.length !== 1 || leaf === undefined || !leaf.leaf) speakably(`The element ${JSON.stringify(id)} must be one leaf with only text inside.`)
  const target = found.indexOf(leaf)

  let at = -1
  let rewriting: string | null = null
  let hasReplaced = false
  silent = 0
  return new HTMLRewriter().on("*", {
    element(element) {
      if (rewriting !== null && closedBy(rewriting, element.tagName)) rewriting = null
      if (SILENT_PAGE_TAGS.has(element.tagName)) {
        silent += 1
        element.onEndTag(() => { silent -= 1 })
      }
      const named = element.getAttribute("id")
      if (silent === 0 && named !== null && decodedAttribute(named) === id) {
        at += 1
        if (at === target) {
          const tag = element.tagName
          rewriting = tag
          hasReplaced = false
          element.onEndTag(() => { if (rewriting === tag) rewriting = null })
        }
      }
    },
    text(chunk) {
      if (rewriting === null) return
      if (hasReplaced) chunk.replace("")
      else { chunk.replace(after); hasReplaced = true }
    },
  }).transform(html)
}
