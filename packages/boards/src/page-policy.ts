import { BOARD_MAX_ID_CHARS, type BoardLink } from "./board-geometry"
import { targetOn, type BoardHolder } from "./board-holder"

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

const NAVIGATING_ATTRIBUTES: ReadonlySet<string> = new Set(PAGE_NAVIGATING_ATTRIBUTES)

export const isTendAttribute = (name: string): boolean => name.toLowerCase().startsWith("data-tend-")

export const isRemovedPageAttribute = (name: string): boolean => {
  const lowered = name.toLowerCase()
  const local = lowered.slice(lowered.indexOf(":") + 1)
  return local.startsWith("on") || NAVIGATING_ATTRIBUTES.has(local) || isTendAttribute(lowered)
}

export const PAGE_LINK_ATTRIBUTES = {
  board: "data-board-link",
  session: "data-board-session",
  station: "data-board-station",
  shape: "data-board-shape",
} as const

export const pageLinkTargetOf = (attribute: (name: string) => string | null): BoardLink | undefined => {
  const read = Object.fromEntries(
    Object.entries(PAGE_LINK_ATTRIBUTES).flatMap(([key, name]) => {
      const value = attribute(name)
      return value === null || value === "" ? [] : [[key, value]]
    }),
  ) as Partial<Record<keyof typeof PAGE_LINK_ATTRIBUTES, string>>
  const { board, session, station, shape } = read
  if (Object.values(read).some((value) => value.length > BOARD_MAX_ID_CHARS)) return undefined
  if (board === undefined) return session === undefined || station !== undefined || shape !== undefined ? undefined : { session }
  const holders: BoardHolder[] = [...(session === undefined ? [] : [{ session }]), ...(station === undefined ? [] : [{ station }])]
  const [holder, ...others] = holders
  if (holder === undefined || others.length > 0) return undefined
  const target = targetOn(holder, board)
  return { to: shape === undefined ? target : { ...target, shape } }
}

export const PAGE_BRIDGE_SCRIPT_HASH = "sha256-ywqUmvxDt/qBARV7HU6lkDZtwIJgSOfpMUvrfm4NtYw="

export const PAGE_BRIDGE_SCRIPT_SOURCE = `'${PAGE_BRIDGE_SCRIPT_HASH}'`

export const PAGE_POLICY = `default-src 'none'; script-src ${PAGE_BRIDGE_SCRIPT_SOURCE}; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'`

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
