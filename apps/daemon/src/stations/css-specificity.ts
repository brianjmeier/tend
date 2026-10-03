
export type Specificity = readonly [ids: number, classes: number, types: number]

const PSEUDO_ELEMENTS = new Set([
  "before",
  "after",
  "placeholder",
  "selection",
  "marker",
  "backdrop",
  "file-selector-button",
  "first-line",
  "first-letter",
])

const add = (left: Specificity, right: Specificity): Specificity => [
  left[0] + right[0],
  left[1] + right[1],
  left[2] + right[2],
]

export const compareSpecificity = (left: Specificity, right: Specificity): number =>
  left[0] - right[0] || left[1] - right[1] || left[2] - right[2]

const most = (options: readonly Specificity[]): Specificity =>
  options.reduce((best, next) => (compareSpecificity(next, best) > 0 ? next : best), [0, 0, 0])

const splitList = (selector: string): readonly string[] => {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let at = 0; at < selector.length; at += 1) {
    const character = selector[at]
    if (character === "(" || character === "[") depth += 1
    else if (character === ")" || character === "]") depth -= 1
    else if (character === "," && depth === 0) {
      parts.push(selector.slice(start, at))
      start = at + 1
    }
  }
  parts.push(selector.slice(start))
  return parts.map((part) => part.trim()).filter((part) => part.length > 0)
}

const closingParen = (selector: string, open: number): number => {
  let depth = 0
  for (let at = open; at < selector.length; at += 1) {
    if (selector[at] === "(") depth += 1
    else if (selector[at] === ")") {
      depth -= 1
      if (depth === 0) return at
    }
  }
  return selector.length - 1
}

const compound = (selector: string): Specificity => {
  let total: Specificity = [0, 0, 0]
  let at = 0
  while (at < selector.length) {
    const character = selector[at]!
    if (character === "\\") {
      at += 2
      continue
    }
    if (character === "#") {
      total = add(total, [1, 0, 0])
      at = identifierEnd(selector, at + 1)
      continue
    }
    if (character === ".") {
      total = add(total, [0, 1, 0])
      at = identifierEnd(selector, at + 1)
      continue
    }
    if (character === "[") {
      total = add(total, [0, 1, 0])
      at = selector.indexOf("]", at) + 1 || selector.length
      continue
    }
    if (character === ":") {
      const element = selector[at + 1] === ":"
      const nameStart = element ? at + 2 : at + 1
      const nameEnd = identifierEnd(selector, nameStart)
      const name = selector.slice(nameStart, nameEnd)
      if (selector[nameEnd] === "(") {
        const end = closingParen(selector, nameEnd)
        const inner = selector.slice(nameEnd + 1, end)
        if (name === "is" || name === "not" || name === "has" || name === "matches") {
          total = add(total, most(splitList(inner).map(specificityOf)))
        } else if (name === "where") {
        } else if (name === "nth-child" || name === "nth-last-child" || name === "nth-of-type" || name === "nth-last-of-type") {
          const of = / of (.+)$/.exec(inner)
          total = add(add(total, [0, 1, 0]), of === null ? [0, 0, 0] : most(splitList(of[1]!).map(specificityOf)))
        } else {
          total = add(total, [0, 1, 0])
        }
        at = end + 1
        continue
      }
      total = add(total, element || PSEUDO_ELEMENTS.has(name) ? [0, 0, 1] : [0, 1, 0])
      at = nameEnd
      continue
    }
    if (character === "*" || /[\s>+~]/.test(character)) {
      at += 1
      continue
    }
    const end = identifierEnd(selector, at)
    if (end === at) {
      at += 1
      continue
    }
    total = add(total, [0, 0, 1])
    at = end
  }
  return total
}

const identifierEnd = (selector: string, from: number): number => {
  let at = from
  while (at < selector.length) {
    const character = selector[at]!
    if (character === "\\") {
      at += 2
      continue
    }
    if (!/[A-Za-z0-9_-]/.test(character)) break
    at += 1
  }
  return at
}

export const specificityOf = (selector: string): Specificity => most(splitList(selector).map(compound))

export const selectorsOf = (css: string): readonly string[] => rulesOf(css).map((rule) => rule.selector)

export type StyleRule = {
  readonly selector: string
  readonly layer: string | null
}

export const rulesOf = (css: string): readonly StyleRule[] => {
  const text = css.replaceAll(/\/\*[\s\S]*?\*\//g, "")
  const rules: StyleRule[] = []
  const walk = (from: number, to: number, layer: string | null): void => {
    let index = from
    while (index < to) {
      const open = nextBrace(text, index, to)
      if (open === -1) return
      const run = text.slice(index, open)
      const head = run.slice(run.lastIndexOf(";") + 1).trim().replace(/^[^@.:#[\w*&>+~-]*/, "")
      const close = matchingBrace(text, open)
      if (head.startsWith("@")) {
        const named = /^@layer\s+([\w-]+)/.exec(head)
        if (named !== null) walk(open + 1, close, layer === null ? named[1]! : `${layer}.${named[1]!}`)
        else if (/^@(layer|media|supports|container)\b/.test(head)) walk(open + 1, close, layer)
      } else if (head.length > 0) {
        rules.push({ selector: head, layer })
      }
      index = close + 1
    }
  }
  walk(0, text.length, null)
  return rules
}

const nextBrace = (css: string, from: number, to: number): number => {
  for (let at = from; at < to; at += 1) {
    const character = css[at]
    if (character === "\\") {
      at += 1
      continue
    }
    if (character === '"' || character === "'") {
      at += 1
      while (at < to && css[at] !== character) at += css[at] === "\\" ? 2 : 1
      continue
    }
    if (character === "{") return at
  }
  return -1
}

const matchingBrace = (css: string, open: number): number => {
  let depth = 0
  for (let at = open; at < css.length; at += 1) {
    const character = css[at]
    if (character === "\\") {
      at += 1
      continue
    }
    if (character === '"' || character === "'") {
      at += 1
      while (at < css.length && css[at] !== character) at += css[at] === "\\" ? 2 : 1
      continue
    }
    if (character === "{") depth += 1
    else if (character === "}") {
      depth -= 1
      if (depth === 0) return at
    }
  }
  return css.length - 1
}
