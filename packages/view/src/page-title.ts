import { html, parse } from "parse5"

export const htmlTitleOf = (source: string): string => {
  const document = parse(source, { scriptingEnabled: false })
  const pending = [...document.childNodes].reverse()
  while (pending.length > 0) {
    const node = pending.pop()!
    if ("tagName" in node) {
      if (node.namespaceURI === html.NS.HTML && node.tagName === "title") {
        const text = node.childNodes.map((child) => ("value" in child ? child.value : "")).join("")
        return text.replace(/[\t\n\f\r ]+/g, " ").trim()
      }
      for (let i = node.childNodes.length - 1; i >= 0; i--) pending.push(node.childNodes[i]!)
    }
  }
  return ""
}
