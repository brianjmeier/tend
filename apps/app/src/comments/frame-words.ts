import { spotWords } from "../../../../packages/protocol/src/index"
import type { Spot } from "../transcript/scroll"

export type Worded = { readonly words: string; readonly heading: string }

export const NO_WORDS: Worded = { words: "", heading: "" }

const BLOCK = "p, li, tr, dt, dd, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, caption, summary, label, button"

const HEADING = "h1, h2, h3, h4, h5, h6"

const textsIn = (node: Node): readonly string[] => (node.nodeType === node.TEXT_NODE ? [node.nodeValue ?? ""] : [...node.childNodes].flatMap(textsIn))

const textOf = (element: Element): string => spotWords(textsIn(element).join(" "))

const headingBefore = (block: Element): string => {
  const before = [...block.ownerDocument.querySelectorAll(HEADING)].filter((one) => one !== block && !one.contains(block) && (one.compareDocumentPosition(block) & one.DOCUMENT_POSITION_FOLLOWING) !== 0)
  const nearest = before.at(-1)
  return nearest === undefined ? "" : textOf(nearest)
}

export const wordsUnder = (element: Element): Worded => {
  const block = element.closest(BLOCK) ?? element
  const words = textOf(block)
  return words === "" ? NO_WORDS : { words, heading: block.matches(HEADING) ? "" : headingBefore(block) }
}

export const wordsAt = (frame: HTMLIFrameElement | null, at: Spot, pointed: (document: Document, at: Spot) => Element | null): Worded => {
  const document = frame?.contentDocument ?? null
  const under = document === null ? null : pointed(document, at)
  return under === null ? NO_WORDS : wordsUnder(under)
}
