
import { BOARD_COLORS, BOARD_MAX_MERMAID_CHARS } from "../../../boards/src/board-geometry"
import { cleanMermaidSvg, mermaidHeader } from "../../../boards/src/board-mermaid"
import type { DiagramTheme } from "../../../kit/src/board-diagram-theme"
import { keepMermaidStrokesReadable, keepMermaidTextReadable } from "./mermaid-text-contrast"

export type DiagramError = {
  readonly line?: number
  readonly message: string
}

export type DiagramResult =
  | { readonly svg: string }
  | { readonly error: DiagramError }
  | { readonly failed: true }

export type DiagramRenderer = {
  render(id: string, source: string, theme: DiagramTheme): Promise<DiagramResult>
  parse(source: string): Promise<DiagramError | undefined>
  registered(): Promise<readonly string[]>
}

export const ZENUML_REFUSAL = "ZenUML is not supported on the board"
export const MERMAID_LOAD_FAILURE = "Mermaid could not load"
export const NO_DIAGRAM_TYPE = "No diagram type detected"
export const SOURCE_TOO_LONG = `The source is over ${BOARD_MAX_MERMAID_CHARS.toLocaleString("en-US")} characters`

export const SECURED_KEYS: readonly string[] = [
  "secure",
  "securityLevel",
  "startOnLoad",
  "maxTextSize",
  "suppressErrorRendering",
  "maxEdges",
  "theme",
  "themeVariables",
  "themeCSS",
  "darkMode",
  "look",
  "fontFamily",
  "htmlLabels",
  "deterministicIds",
]

type MermaidModule = typeof import("mermaid")["default"]

type Positioned = {
  hash?: { loc?: { first_line?: number }; line?: number }
  result?: {
    lexerErrors?: readonly { line?: number }[]
    parserErrors?: readonly { token?: { startLine?: number } }[]
  }
}

const lineOf = (error: unknown, message: string): number | undefined => {
  const positioned = (error ?? {}) as Positioned
  const jison = positioned.hash?.loc?.first_line ?? (positioned.hash?.line === undefined ? undefined : positioned.hash.line + 1)
  if (jison !== undefined && Number.isFinite(jison)) return jison
  const langium = positioned.result?.lexerErrors?.[0]?.line ?? positioned.result?.parserErrors?.[0]?.token?.startLine
  if (langium !== undefined && Number.isFinite(langium)) return langium
  const spoken = /\bon line (\d+)/i.exec(message)
  return spoken === null ? undefined : Number(spoken[1])
}

export const diagramErrorOf = (error: unknown): DiagramError => {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "Mermaid refused the source"
  const line = lineOf(error, raw)
  let message = raw
  if (message.startsWith("No diagram type detected")) message = NO_DIAGRAM_TYPE
  const quoted = /^Parse error on line \d+:\n[\s\S]*?\n-*\^\n([\s\S]*)$/.exec(message)
  if (quoted !== null) message = quoted[1]!
  message = message
    .replace(/^Parse error on line \d+:\s*/i, "")
    .replace(/^Parsing failed:\s*/i, "")
    .replace(/^(Lexer|Parse) error on line \d+, column \d+:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
  if (message === "") message = "Mermaid refused the source"
  return line === undefined ? { message } : { line, message }
}

const BASE_CONFIG = { startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true } as const

let loading: Promise<MermaidModule> | undefined

export const loadMermaid = (): Promise<MermaidModule> => {
  loading ??= import("mermaid")
    .then((module) => {
      module.default.initialize({ ...BASE_CONFIG })
      return module.default
    })
    .catch((error: unknown) => {
      loading = undefined
      throw error
    })
  return loading
}

export const DIAGRAM_RENDER_WIDTH = 800
export const DIAGRAM_RENDER_HEIGHT = 600

const roomFor = (): { element: HTMLElement | undefined; remove: () => void } => {
  if (typeof document === "undefined" || document.body === null) return { element: undefined, remove: () => {} }
  const element = document.createElement("div")
  element.setAttribute("aria-hidden", "true")
  element.style.cssText = `position:absolute;left:-100000px;top:0;width:${DIAGRAM_RENDER_WIDTH}px;height:${DIAGRAM_RENDER_HEIGHT}px;overflow:hidden;visibility:hidden`
  document.body.appendChild(element)
  return { element, remove: () => element.remove() }
}

const configure = (mermaid: MermaidModule, id: string, theme: DiagramTheme, sourceLength: number) =>
  mermaid.initialize({
    ...BASE_CONFIG,
    deterministicIds: true,
    deterministicIDSeed: id,
    htmlLabels: false,
    theme: "base",
    look: "classic",
    darkMode: theme.darkMode,
    themeVariables: { ...theme.themeVariables },
    fontFamily: theme.fontFamily,
    maxTextSize: Math.max(BOARD_MAX_MERMAID_CHARS, sourceLength),
    secure: [...SECURED_KEYS],
  })

const refusalOf = (source: string): DiagramError | undefined => {
  if (source.length > BOARD_MAX_MERMAID_CHARS) return { message: SOURCE_TOO_LONG }
  if (mermaidHeader(source).keyword === "zenuml") return { message: ZENUML_REFUSAL }
  return undefined
}

const CLASS_DEF_TYPES = new Set(["flowchart", "flowchart-elk", "agentflow-beta", "graph", "classDiagram", "classDiagram-v2", "stateDiagram", "stateDiagram-v2", "erDiagram", "block", "block-beta", "requirementDiagram", "quadrantChart", "usecase-beta"])

export const mermaidPaletteSource = (source: string, theme: DiagramTheme): string => {
  const type = mermaidHeader(source).keyword
  if (type === undefined || !CLASS_DEF_TYPES.has(type)) return source
  const authored = new Set([...source.matchAll(/(?:^|[;\n])\s*classDef\s+((?:[\w-]+\s*,\s*)*[\w-]+)\s/gi)].flatMap(match => match[1]!.split(",").map(name => name.trim())))
  const definitions = BOARD_COLORS.filter(color => !authored.has(color)).map(color => {
    const { stroke, fill } = theme.boardClasses[color]
    const styles = type === "quadrantChart"
      ? `color:${fill},stroke-color:${stroke},stroke-width:1px`
      : `stroke:${stroke},fill:${fill},color:${theme.themeVariables.primaryTextColor}`
    return `classDef ${color} ${styles}`
  })
  return definitions.length === 0 ? source : `${source}\n${definitions.join("\n")}\n`
}

let queue: Promise<unknown> = Promise.resolve()
const serialised = <T>(work: () => Promise<T>): Promise<T> => {
  const next = queue.then(work, work)
  queue = next.catch(() => undefined)
  return next
}

export const mermaidRenderer: DiagramRenderer = {
  async render(id, source, theme) {
    const refused = refusalOf(source)
    if (refused !== undefined) return { error: refused }
    let mermaid: MermaidModule
    try {
      mermaid = await loadMermaid()
    } catch {
      return { failed: true }
    }
    return serialised(async () => {
      const room = roomFor()
      try {
        const coloured = mermaidPaletteSource(source, theme)
        configure(mermaid, id, theme, coloured.length)
        if (coloured !== source) await mermaid.parse(source, { suppressErrors: false })
        const { svg } = await mermaid.render(id, coloured, room.element)
        const safe = cleanMermaidSvg(svg, id)
        if (room.element === undefined) return { svg: safe }
        room.element.innerHTML = safe
        const drawing = room.element.querySelector<SVGSVGElement>("svg")
        if (drawing === null) return { svg: safe }
        keepMermaidTextReadable(drawing, theme)
        keepMermaidStrokesReadable(drawing, theme)
        return { svg: cleanMermaidSvg(drawing.outerHTML, id) }
      } catch (error) {
        return { error: diagramErrorOf(error) }
      } finally {
        room.remove()
      }
    })
  },
  async parse(source) {
    const refused = refusalOf(source)
    if (refused !== undefined) return refused
    let mermaid: MermaidModule
    try {
      mermaid = await loadMermaid()
    } catch {
      return { message: MERMAID_LOAD_FAILURE }
    }
    return serialised(async () => {
      try {
        await mermaid.parse(source, { suppressErrors: false })
        return undefined
      } catch (error) {
        return diagramErrorOf(error)
      }
    })
  },
  async registered() {
    const mermaid = await loadMermaid()
    return mermaid.getRegisteredDiagramsMetadata().map((entry) => entry.id)
  },
}
