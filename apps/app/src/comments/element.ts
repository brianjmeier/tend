import { QUOTE_CHARS, WHOLE, type On } from "../../../../packages/protocol/src/index"
import { textsIn } from "./frame-words"

const ELEMENT = "[data-comment-element], p, li, tr, dt, dd, h1, h2, h3, h4, h5, h6, blockquote, pre, figcaption, caption"

const single = (words: string): string => words.replace(/\s+/g, " ").trim()

const pathOf = (card: Element, element: Element): string => {
  const steps: string[] = []
  for (let at = element; at !== card && at.parentElement !== null; at = at.parentElement) {
    const tag = at.tagName
    const place = [...at.parentElement.children].filter((one) => one.tagName === tag).indexOf(at) + 1
    steps.unshift(`${tag.toLowerCase()}:nth-of-type(${place})`)
  }
  return `:scope > ${steps.join(" > ")}`
}

const selectorIn = (card: Element, element: Element): string => {
  const named = element.getAttribute("data-comment-element")
  return named === null ? pathOf(card, element) : `[data-comment-element="${CSS.escape(named)}"]`
}

const elementOf = (card: Element, node: Node): Element | null => {
  const from = node instanceof Element ? node : node.parentElement
  const found = from?.closest(ELEMENT) ?? null
  return found !== null && found !== card && card.contains(found) ? found : null
}

const onElement = (card: Element, element: Element | null, words: string): On => {
  const quote = single(words).slice(0, QUOTE_CHARS)
  return element === null || quote === "" ? WHOLE : { kind: "element", selector: selectorIn(card, element), quote }
}

export const selectedOn = (card: Element): On | null => {
  const selection = card.ownerDocument.getSelection()
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null
  const on = onElement(card, elementOf(card, selection.getRangeAt(0).startContainer), selection.toString())
  return on.kind === "element" ? on : null
}

export const pressedOnElement = (card: Element, target: EventTarget | null): On => {
  const element = target instanceof Node ? elementOf(card, target) : null
  return onElement(card, element, element === null ? "" : textsIn(element).join(" "))
}

export const elementAt = (card: Element, on: On): Element | null => (on.kind === "element" ? card.querySelector(on.selector) : null)
