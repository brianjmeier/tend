export const PAGE_REMOVED_ELEMENTS = [
  "script",
  "iframe",
  "frame",
  "object",
  "embed",
  "base",
  "meta",
  "link",
  "template",
  "set",
  "animate",
  "animateMotion",
  "animateTransform",
] as const

export const PAGE_NAVIGATING_ATTRIBUTES = ["href", "action", "formaction", "target", "srcdoc", "autofocus", "ping", "shadowrootmode"] as const

export const PAGE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"

/** What `board.patch` tells the hand that wrote a page: the parts the person
 *  will not see. The renderer's sanitizer is the enforcement; this is a
 *  report read from the same lists, so a miss here never lets anything in. */
export type PageReport = {
  id: string
  removed: string[]
}

const count = (html: string, patterns: readonly RegExp[]): number =>
  patterns.reduce((sum, pattern) => sum + (html.match(pattern)?.length ?? 0), 0)

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

type LineRule = { readonly patterns: readonly RegExp[]; readonly line: (found: number) => string }

const LINE_RULES: readonly LineRule[] = [
  ...PAGE_REMOVED_ELEMENTS.map((name) => ({
    patterns: [new RegExp(`<${name}[\\s/>]`, "gi")],
    line: (found: number) => `${plural(found, `<${name}> element`, `<${name}> elements`)} removed`,
  })),
  {
    patterns: [/\son[a-z]+\s*=/gi],
    line: (found) => `${plural(found, "event handler", "event handlers")} (on…) removed; pages run no scripts`,
  },
  {
    patterns: [new RegExp(`\\s(?:${PAGE_NAVIGATING_ATTRIBUTES.join("|")})\\s*=`, "gi")],
    line: (found) => `${plural(found, "link or navigation attribute", "link or navigation attributes")} (href, action, target…) removed; the text stays`,
  },
  {
    patterns: [/\s(?:src|srcset|poster)\s*=\s*["']?\s*(?:https?:|\/\/)/gi, /url\(\s*["']?\s*(?:https?:|\/\/)/gi],
    line: (found) => `${plural(found, "remote image or font", "remote images or fonts")} blocked; embed them as data: URIs or draw them in inline SVG`,
  },
  {
    patterns: [/@import\b/gi],
    line: (found) => `${plural(found, "@import", "@imports")} blocked; put the CSS inline`,
  },
]

export const pageRemovalsOf = (html: string): string[] =>
  LINE_RULES.flatMap((rule) => {
    const found = count(html, rule.patterns)
    return found === 0 ? [] : [rule.line(found)]
  })
