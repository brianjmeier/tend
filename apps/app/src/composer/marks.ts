export type Mark = "bold" | "italic" | "code" | "link"

export type Range = { readonly from: number; readonly to: number }

export type Edit = { readonly range: Range; readonly text: string; readonly select: Range }

const WRAPS: Readonly<Record<Exclude<Mark, "link">, string>> = { bold: "**", italic: "*", code: "`" }

export const markEdit = (draft: string, range: Range, mark: Mark): Edit => {
  const inner = draft.slice(range.from, range.to)
  if (mark === "link") {
    const text = `[${inner}]()`
    const at = inner === "" ? range.from + 1 : range.from + text.length - 1
    return { range, text, select: { from: at, to: at } }
  }
  const wrap = WRAPS[mark]
  const start = range.from + wrap.length
  return { range, text: `${wrap}${inner}${wrap}`, select: { from: start, to: start + inner.length } }
}

const WEB_ADDRESS = /^https?:\/\/\S+$/i

export const pastedLink = (draft: string, range: Range, pasted: string): Edit | null => {
  const url = pasted.trim()
  if (range.from === range.to || !WEB_ADDRESS.test(url)) return null
  const text = `[${draft.slice(range.from, range.to)}](${url})`
  const end = range.from + text.length
  return { range, text, select: { from: end, to: end } }
}

export const applied = (draft: string, edit: Edit): string => `${draft.slice(0, edit.range.from)}${edit.text}${draft.slice(edit.range.to)}`

export type Look = "plain" | "marker" | "bold" | "italic" | "code" | "link"

export type Span = { readonly text: string; readonly look: Look; readonly heading: boolean }

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|((?<![\w*])\*[^*\n]+\*(?![\w*]))|(\[[^\]\n]+\]\([^)\s]+\))|(https?:\/\/[^\s)]+)/g

const LINK = /^\[([^\]\n]+)\](\([^)\s]+\))$/

const tokenSpans = (token: string, heading: boolean): readonly Span[] => {
  const span = (text: string, look: Look): Span => ({ text, look, heading })
  if (token.startsWith("`")) return [span("`", "marker"), span(token.slice(1, -1), "code"), span("`", "marker")]
  if (token.startsWith("**")) return [span("**", "marker"), span(token.slice(2, -2), "bold"), span("**", "marker")]
  if (token.startsWith("*")) return [span("*", "marker"), span(token.slice(1, -1), "italic"), span("*", "marker")]
  const link = LINK.exec(token)
  if (link === null) return [span(token, "link")]
  return [span("[", "marker"), span(link[1]!, "link"), span(`]${link[2]!}`, "marker")]
}

const inlineSpans = (text: string, heading: boolean): readonly Span[] => {
  const spans: Span[] = []
  let last = 0
  for (const found of text.matchAll(INLINE)) {
    if (found.index > last) spans.push({ text: text.slice(last, found.index), look: "plain", heading })
    spans.push(...tokenSpans(found[0], heading))
    last = found.index + found[0].length
  }
  if (last < text.length) spans.push({ text: text.slice(last), look: "plain", heading })
  return spans
}

const LINE_START = /^(#{1,6} |\s*(?:[-*+]|\d+[.)]) |\s*> ?)/

const FENCE = /^\s*```/

const lineSpans = (line: string): readonly Span[] => {
  const start = LINE_START.exec(line)
  if (start === null) return inlineSpans(line, false)
  const heading = start[1]!.startsWith("#")
  return [{ text: start[1]!, look: "marker", heading }, ...inlineSpans(line.slice(start[1]!.length), heading)]
}

export const markdownSpans = (text: string): readonly Span[] => {
  const spans: Span[] = []
  let fenced = false
  text.split("\n").forEach((line, at) => {
    if (at > 0) spans.push({ text: "\n", look: "plain", heading: false })
    if (FENCE.test(line)) {
      fenced = !fenced
      spans.push({ text: line, look: "marker", heading: false })
      return
    }
    if (fenced) spans.push({ text: line, look: "code", heading: false })
    else spans.push(...lineSpans(line))
  })
  return spans.filter((span) => span.text !== "")
}
