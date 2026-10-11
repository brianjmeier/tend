import { decodeHTML, decodeHTMLAttribute } from "entities"
import { speakably } from "../../../../packages/protocol/src/errors"

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])
const SILENT = new Set(["script", "style", "template", "noscript", "head", "title"])

type PageLeaf = { leaf: boolean; text: string[] }

export const replacePageLabel = (html: string, id: string, before: string, after: string): string => {
  const found: PageLeaf[] = []
  let active: PageLeaf | null = null
  let silent = 0
  new HTMLRewriter().on("*", {
    element(element) {
      if (active !== null) active.leaf = false
      if (SILENT.has(element.tagName)) {
        silent += 1
        element.onEndTag(() => { silent -= 1 })
      }
      const named = element.getAttribute("id")
      if (silent === 0 && named !== null && decodeHTMLAttribute(named) === id) {
        const leaf: PageLeaf = { leaf: !VOID.has(element.tagName), text: [] }
        found.push(leaf)
        if (leaf.leaf) {
          active = leaf
          element.onEndTag(() => { if (active === leaf) active = null })
        }
      }
    },
    text(chunk) { if (active !== null) active.text.push(chunk.text) },
    comments() { if (active !== null) active.leaf = false },
  }).transform(html)
  const leaf = found[0]
  if (found.length !== 1 || leaf === undefined || !leaf.leaf) speakably(`The element ${JSON.stringify(id)} must be one leaf with only text inside.`)
  if (decodeHTML(leaf.text.join("")).replace(/\r\n?/g, "\n") !== before) speakably(`The label ${JSON.stringify(id)} has changed; read its current words before editing.`)
  return new HTMLRewriter().on("*", {
    element(element) {
      const named = element.getAttribute("id")
      if (named !== null && decodeHTMLAttribute(named) === id) element.setInnerContent(after)
    },
  }).transform(html)
}
