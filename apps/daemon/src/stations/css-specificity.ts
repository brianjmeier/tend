/**
 * Selector specificity, the way the cascade weighs it — for the view-sheet
 * contract (ledger 241): a station view's compiled sheet is adopted AFTER
 * the app's, so a bare utility in it (`.hidden`, 0,1,0) would beat the
 * app's `phone:` variant unless the variant outranks it on specificity.
 * The app's width variants weigh (0,3,0); a view's own rules must stay at
 * or under (0,2,0) unless they wear the mark themselves.
 *
 * Pure text, no browser: `:is()` / `:has()` / `:not()` take their most
 * specific argument, `:where()` weighs nothing, pseudo-elements count as
 * types. Enough for what Tailwind emits; not a general CSS engine.
 */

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

/** Splits at top-level commas (none inside parentheses or brackets). */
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

/** The index of the `)` matching the `(` at `open`. */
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
      /* An escaped character belongs to the identifier it sits in. */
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
          /* weighs nothing */
        } else if (name === "nth-child" || name === "nth-last-child" || name === "nth-of-type" || name === "nth-last-of-type") {
          /* `:nth-child(2n of .x)` weighs the pseudo-class plus its most
             specific argument (codex #1). */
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
    /* A type selector. */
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

/** The specificity of one selector (a list takes its most specific member). */
export const specificityOf = (selector: string): Specificity => most(splitList(selector).map(compound))

/**
 * Every style rule's selector list in a stylesheet, at-rule preludes
 * walked into (@layer, @media, @supports, @container) and skipped
 * otherwise (@keyframes, @font-face, @property). Comments and strings do
 * not fool the walk.
 */
export const selectorsOf = (css: string): readonly string[] => rulesOf(css).map((rule) => rule.selector)

export type StyleRule = {
  readonly selector: string
  /** The cascade layer the rule sits in ('utilities', 'theme'…); null when
   *  unlayered — which no view sheet may be (ledger 241). */
  readonly layer: string | null
}

/** Every style rule with the layer it sits in. */
export const rulesOf = (css: string): readonly StyleRule[] => {
  const text = css.replaceAll(/\/\*[\s\S]*?\*\//g, "")
  const rules: StyleRule[] = []
  const walk = (from: number, to: number, layer: string | null): void => {
    let index = from
    while (index < to) {
      const open = nextBrace(text, index, to)
      if (open === -1) return
      /* The run may carry block-less statements before the block's own head
         (`@layer a, b;`, `@import …;`): the head is what follows the last `;`. */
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
    /* A backslash escapes the next character anywhere — a `\{` in an
       escaped class name is a letter, not a brace (ledger 273). */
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
