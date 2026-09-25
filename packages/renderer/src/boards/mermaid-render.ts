/**
 * The one door to Mermaid (BD-53). Nothing else in the tree imports
 * `mermaid` — `tooling/check-boundaries.ts` refuses any other file that
 * does — and this file imports it lazily, inside `loadMermaid`, so a
 * screen with no diagram on it never fetches the chunk; a diagram off
 * screen asks for nothing (`useDiagram`), so neither does a board whose
 * diagrams all lie outside the camera.
 *
 * What comes back is a `DiagramRenderer`: `render` draws a source into
 * SVG under a given id and appearance, `parse` says where a source is
 * broken, `registered` names the diagram types this Mermaid knows. The
 * canvas takes a renderer as a prop, so its tests inject a recording one
 * and never load Mermaid; this module's real one is the default.
 *
 * Mermaid runs with `securityLevel: "strict"`, error rendering off, HTML
 * labels off and deterministic ids — and whatever it draws still goes
 * through `cleanMermaidSvg` before a page sees it. `bindFunctions` is
 * never called: a diagram on the board has no clicks of its own.
 *
 * Mermaid draws in the live document — the render room below is a real
 * element, so its text measures — and the cleaner sees the drawing only
 * afterwards. What a source makes the browser load meanwhile is not this
 * module's to stop: a flowchart image node's picture is loaded by
 * Mermaid's own `new Image()`, and a `fill:url(https://…)` style is
 * resolved as the room lays out. That is the screen's policy's to
 * refuse — the desktop window's CSP (`native/tend-shell/tauri.conf.json`)
 * and the phone page's (`PHONE_PAGE_CSP`, sent by the daemon) both allow
 * images only from the page's own origin — and the gate proves it under
 * that policy, in Chromium, for each such source. `themeCSS` is secured
 * here because that one Mermaid would write into the drawing itself.
 *
 * ZenUML is refused before Mermaid runs (Brian, 2026-09-23): it is a
 * separate package the board does not carry.
 */

import { BOARD_MAX_MERMAID_CHARS } from "../../../boards/src/board-geometry"
import { cleanMermaidSvg, mermaidHeader } from "../../../boards/src/board-mermaid"
import type { DiagramTheme } from "../../../kit/src/board-diagram-theme"
import { keepMermaidStrokesReadable, keepMermaidTextReadable } from "./mermaid-text-contrast"

export type DiagramError = {
  /** The 1-based source line the error names, when Mermaid names one. */
  readonly line?: number
  readonly message: string
}

export type DiagramResult =
  /** The drawing, cleaned, with ids under the render id it was asked for. */
  | { readonly svg: string }
  /** The source could not be drawn: the face and the editor print this. */
  | { readonly error: DiagramError }
  /** Mermaid itself could not be loaded: the face offers a retry. */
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

/** The configuration keys a source's own `%%{init}%%` or front matter may
 *  not override: Mermaid's defaults, the look the board gives every
 *  diagram, and `themeCSS` — a stylesheet Mermaid would write into the
 *  drawing as it draws, before `cleanMermaidSvg` sees it, so a `url(…)` in
 *  it would fetch from the render room. */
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

/** What a Mermaid or langium error carries about where it happened. */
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

/** Mermaid's error as one line: the "on line N" prefix drops (the line
 *  rides separately), the source Mermaid quotes back under a caret is not
 *  repeated — its last line, the expectation, is the message — and the
 *  whitespace of the multi-line reports collapses. */
export const diagramErrorOf = (error: unknown): DiagramError => {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "Mermaid refused the source"
  const line = lineOf(error, raw)
  let message = raw
  if (message.startsWith("No diagram type detected")) message = NO_DIAGRAM_TYPE
  /* jison: "Parse error on line N:\n<source>\n---^\nExpecting …" */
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

/** What every initialisation sets, the first and each render's. */
const BASE_CONFIG = { startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true } as const

let loading: Promise<MermaidModule> | undefined

/** Mermaid, imported once and initialised so its diagram types are
 *  registered — and imported again after a failed import, so a retry is
 *  a real retry. */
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

/** The room a diagram is laid out in while Mermaid draws it: the width a
 *  gantt or a timeline takes from its container. One fixed size, so a
 *  drawing does not depend on the window it was drawn in — the shape's
 *  box then fits whatever came out. */
export const DIAGRAM_RENDER_WIDTH = 800
export const DIAGRAM_RENDER_HEIGHT = 600

/** A hidden container of that room, appended for one render and removed. */
const roomFor = (): { element: HTMLElement | undefined; remove: () => void } => {
  if (typeof document === "undefined" || document.body === null) return { element: undefined, remove: () => {} }
  const element = document.createElement("div")
  element.setAttribute("aria-hidden", "true")
  element.style.cssText = `position:absolute;left:-100000px;top:0;width:${DIAGRAM_RENDER_WIDTH}px;height:${DIAGRAM_RENDER_HEIGHT}px;overflow:hidden;visibility:hidden`
  document.body.appendChild(element)
  return { element, remove: () => element.remove() }
}

const configure = (mermaid: MermaidModule, id: string, theme: DiagramTheme) =>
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
    maxTextSize: BOARD_MAX_MERMAID_CHARS,
    secure: [...SECURED_KEYS],
  })

/** What refuses before Mermaid runs at all. */
const refusalOf = (source: string): DiagramError | undefined => {
  if (source.length > BOARD_MAX_MERMAID_CHARS) return { message: SOURCE_TOO_LONG }
  if (mermaidHeader(source).keyword === "zenuml") return { message: ZENUML_REFUSAL }
  return undefined
}

/* Renders and parses are serialised: Mermaid's configuration is global.
   parse resets it too, while each render sets its appearance and id seed. */
let queue: Promise<unknown> = Promise.resolve()
const serialised = <T>(work: () => Promise<T>): Promise<T> => {
  const next = queue.then(work, work)
  queue = next.catch(() => undefined)
  return next
}

/** The board's real renderer: Mermaid, loaded on first use. */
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
        configure(mermaid, id, theme)
        const { svg } = await mermaid.render(id, source, room.element)
        /* Mermaid removes its temporary DOM before returning. Only the
           already-cleaned drawing is mounted again for paint measurement. */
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
