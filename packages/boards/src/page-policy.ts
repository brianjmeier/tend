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

const count = (html: string, pattern: RegExp): number => html.match(pattern)?.length ?? 0

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

const elementLine = (html: string, name: string): string | undefined => {
  const found = count(html, new RegExp(`<${name}[\\s/>]`, "gi"))
  return found === 0 ? undefined : `${plural(found, `<${name}> element`, `<${name}> elements`)} removed`
}

const LINE_RULES: readonly ((html: string) => string | undefined)[] = [
  ...PAGE_REMOVED_ELEMENTS.map((name) => (html: string) => elementLine(html, name)),
  (html) => {
    const found = count(html, /\son[a-z]+\s*=/gi)
    return found === 0 ? undefined : `${plural(found, "event handler", "event handlers")} (on…) removed; pages run no scripts`
  },
  (html) => {
    const found = count(html, new RegExp(`\\s(?:${PAGE_NAVIGATING_ATTRIBUTES.join("|")})\\s*=`, "gi"))
    return found === 0 ? undefined : `${plural(found, "link or navigation attribute", "link or navigation attributes")} (href, action, target…) removed; the text stays`
  },
  (html) => {
    const found = count(html, /\s(?:src|srcset|poster)\s*=\s*["']?\s*(?:https?:|\/\/)/gi) + count(html, /url\(\s*["']?\s*(?:https?:|\/\/)/gi)
    return found === 0 ? undefined : `${plural(found, "remote image or font", "remote images or fonts")} blocked; embed them as data: URIs or draw them in inline SVG`
  },
  (html) => {
    const found = count(html, /@import\b/gi)
    return found === 0 ? undefined : `${plural(found, "@import", "@imports")} blocked; put the CSS inline`
  },
]

export const pageRemovalsOf = (html: string): string[] =>
  LINE_RULES.map((rule) => rule(html)).filter((line): line is string => line !== undefined)
