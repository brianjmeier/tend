import { useEffect, useRef, useState } from "react"

import type { BoardCommentBox, BoardCommentElement } from "../../../boards/src/board-comments"
import { BOARD_COLORS, type BoardLink } from "../../../boards/src/board-geometry"
import type { BoardGoMark } from "../../../kit/src/board"
import { PAGE_LINK_ATTRIBUTES, PAGE_NAVIGATING_ATTRIBUTES, PAGE_POLICY, PAGE_REMOVED_ELEMENTS, pageLinkTargetOf } from "../../../boards/src/page-policy"
import type { DiagramResult } from "./mermaid-render"
import { PAGE_BRIDGE_SCRIPT, type PageAnchorPick, type PageDrawn, type PageFrames, type PageHit, type PageRegion, type PageRegionView, type PageBox, type PageLabelEdit, type PageLinkAttributes, type PageOrder, type PagePoint, type PageSubmitField } from "./page-bridge"
import { PageDocument, type PageDocumentNews } from "./page-document"
import { PAGE_KIT_STYLE } from "./page-kit"

export type HtmlElementBox = BoardCommentBox

export type HtmlElementTarget = BoardCommentElement

export type HtmlPoint = PagePoint

export type HtmlFrame = {
  readonly editAt: (at: HtmlPoint) => Promise<boolean>
  readonly scrollRegion: (at: HtmlPoint, dx: number) => Promise<number>
  readonly anchorAt: (at: HtmlPoint) => Promise<PageAnchorPick | null>
  readonly locate: (selector: string) => PageBox | undefined
  readonly measures: (selector: string) => boolean
  readonly pick: (at: HtmlPoint) => HtmlElementTarget | undefined
  readonly linkAt: (at: HtmlPoint) => BoardLink | undefined
  readonly links: () => readonly BoardLink[]
}

export const HTML_PAGE_MAX_PX = 20_000

export const PAGE_LEFT_WORDS = "This page tried to leave the board; it is shown without scripts"

export const PAGE_BROKEN_WORDS = "This page could not be drawn"

export const elementBoxIn = (shapeBox: HtmlElementBox, frame: HtmlFrame | undefined, selector: string): HtmlElementBox | undefined => {
  const found = frame?.locate(selector)
  if (found === undefined) return undefined
  const inside = (value: number, size: number) => Math.min(Math.max(value, 0), size)
  const left = inside(found.x, shapeBox.w)
  const top = inside(found.y, shapeBox.h)
  return {
    x: shapeBox.x + left,
    y: shapeBox.y + top,
    w: inside(found.x + found.w, shapeBox.w) - left,
    h: inside(found.y + found.h, shapeBox.h) - top,
  }
}

export type HtmlTokens = Readonly<Record<string, string>>

const DEFAULT_STYLE = [
  "html{background:var(--tend-surface);color:var(--tend-ink);color-scheme:var(--tend-scheme);overflow:hidden;touch-action:none}",
  ":where(body){margin:0;overflow-x:auto}",
  "[data-tend-hover]{outline:2px solid var(--tend-accent);outline-offset:1px}",
  "[data-tend-picked]{outline:2px solid var(--tend-accent);outline-offset:1px;background-color:var(--tend-accent-wash)}",
  "[data-tend-board-go]{cursor:pointer}",
  "[data-tend-board-glyph]{display:inline-flex;align-items:center;gap:.2em;margin-left:.3em;vertical-align:-.1em;color:var(--tend-accent);font-size:.8em;line-height:1}",
  "[data-tend-board-glyph] svg{width:1.1em;height:1.1em;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}",
  "[data-tend-board-glyph=stale]{color:var(--tend-muted)}",
  "[data-tend-editing]{visibility:hidden}",
  PAGE_KIT_STYLE,
].join("")

export const pageShellOf = (nonce: string): string => `<!doctype html><html data-tend-shell="" data-tend-nonce="${nonce}"><head><meta data-tend-own="" http-equiv="Content-Security-Policy" content="${PAGE_POLICY}"><script data-tend-own="">${PAGE_BRIDGE_SCRIPT}</script><style data-tend-own="">${DEFAULT_STYLE}</style></head><body></body></html>`

const PAGE_SANITIZER = { elements: [...PAGE_REMOVED_ELEMENTS], attributes: [...PAGE_NAVIGATING_ATTRIBUTES] }

const pageOrderOf = (html: string, revision: number, picking: boolean, picked: string | null, passwords: boolean): PageOrder =>
  ({ kind: "page", revision, html, policy: PAGE_SANITIZER, tokens: readTokens(), picking, picked, passwords })

export const PLAIN_GOES = (link: BoardLink): BoardGoMark => {
  const name = link.to === undefined ? link.session : link.to.board
  return { board: name, title: name, standing: { kind: "live" } }
}

const PAGE_TOKENS = ["muted", "faint", "line", "line-strong", "card", "green", "amber", "red", "red-wash", "warning-text"] as const

const readTokens = (): HtmlTokens => {
  const root = document.documentElement
  const style = getComputedStyle(root)
  const token = (name: string) => style.getPropertyValue(`--color-${name}`).trim()
  return {
    surface: token("surface"),
    ink: token("ink"),
    accent: token("accent"),
    "accent-wash": token("accent-wash"),
    ...Object.fromEntries(PAGE_TOKENS.map((name) => [name, token(name)])),
    ...Object.fromEntries(BOARD_COLORS.map((color) => [`board-${color}`, token(`board-${color}`)])),
    scheme: root.dataset.appearance === "dark" ? "dark" : "light",
  }
}

export type PageDiagrams = {
  readonly theme: string
  readonly draw: (id: string, source: string) => Promise<DiagramResult>
}

const drawnOf = (result: DiagramResult): PageDrawn => {
  if ("svg" in result) return { svg: result.svg }
  if ("error" in result) return { reason: result.error.message }
  return { reason: "The diagram could not be drawn" }
}

const targetOfLink = (attributes: PageLinkAttributes): BoardLink | undefined => {
  const byName: Readonly<Record<string, string | null>> = {
    [PAGE_LINK_ATTRIBUTES.board]: attributes.board,
    [PAGE_LINK_ATTRIBUTES.session]: attributes.session,
    [PAGE_LINK_ATTRIBUTES.station]: attributes.station,
    [PAGE_LINK_ATTRIBUTES.shape]: attributes.shape,
  }
  return pageLinkTargetOf((name) => byName[name] ?? null)
}

const wordsOf = (element: Element): string => (element.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 300)

export type PageOutline = { readonly title: string; readonly headings: readonly string[] }

const OUTLINES_HELD = 64
const outlines = new Map<string, PageOutline>()

export const pageOutlineOf = (html: string, untitled: string): PageOutline => {
  const held = outlines.get(html)
  if (held !== undefined) return held
  const doc = new window.DOMParser().parseFromString(html, "text/html")
  const heads = [...doc.querySelectorAll("h1,h2")].map(wordsOf).filter((words) => words !== "")
  const named = doc.title.trim()
  const title = named !== "" ? named : heads[0] ?? untitled
  const outline = { title, headings: heads.filter((words) => words !== title) }
  if (outlines.size >= OUTLINES_HELD) outlines.delete(outlines.keys().next().value!)
  outlines.set(html, outline)
  return outline
}

export function HtmlPageStandIn({ box, outline }: {
  box: HtmlElementBox
  outline: PageOutline
}) {
  return <foreignObject x={box.x} y={box.y} width={box.w} height={box.h} className="pointer-events-none" data-page-stand-in="">
    <div role="img" aria-label={outline.title} className="h-full overflow-hidden font-sans" style={{ padding: box.w / 16 }}>
      <div className="line-clamp-2 font-semibold text-ink" style={{ fontSize: box.w / 8, lineHeight: 1.3 }}>{outline.title}</div>
      {outline.headings.map((words, index) =>
        <div key={index} className="truncate text-muted" style={{ fontSize: box.w / 14, lineHeight: 1.6 }}>{words}</div>)}
    </div>
  </foreignObject>
}

export type HtmlShapeHooks = {
  readonly onEdit: (edit: PageLabelEdit, source: string) => Promise<boolean>
  readonly onEditing: (active: boolean) => void
  readonly regions: readonly PageRegion[]
  readonly regionView: PageRegionView
  readonly drawings: readonly PageHit[]
  readonly goes: (link: BoardLink) => BoardGoMark
  readonly picking: boolean
  readonly picked?: string
  readonly live: boolean
  readonly frames: PageFrames
  readonly diagrams: PageDiagrams
  readonly onFrame: (frame: HtmlFrame | undefined) => void
  readonly onHeight: (height: number) => void
  readonly onSubmit: (html: string, form: string, fields: readonly PageSubmitField[]) => void
  readonly passwords: boolean
  readonly onButton: (html: string, element: string) => void
}

type ShownDocument = { readonly nonce: string; readonly html: string; readonly theme: string }

export function HtmlShape({ html, title, ...hooks }: HtmlShapeHooks & {
  html: string
  title: string
}) {
  const latest = useRef<HtmlShapeHooks>(hooks)
  latest.current = hooks
  const theme = hooks.diagrams.theme
  const [documents, setDocuments] = useState<readonly ShownDocument[]>(() => [{ nonce: hooks.frames.nonce(), html, theme }])
  const [ended, setEnded] = useState<{ readonly html: string; readonly words: string } | null>(null)
  const frames = useRef(new Map<string, HtmlFrame>())
  const shownNonce = documents[0]!.nonce
  const newest = documents.at(-1)!

  useEffect(() => {
    if (newest.html === html && newest.theme === theme) return
    setDocuments((standing) => [standing[0]!, { nonce: latest.current.frames.nonce(), html, theme }])
  }, [html, theme])

  const publish = (nonce: string) => {
    if (nonce === shownNonce) latest.current.onFrame(frames.current.get(nonce))
  }

  const onNews = (nonce: string, news: PageDocumentNews) => {
    switch (news.kind) {
      case "frame":
        if (news.frame === undefined) frames.current.delete(nonce)
        else frames.current.set(nonce, news.frame)
        publish(nonce)
        return
      case "height": {
        latest.current.onHeight(Math.min(news.px, HTML_PAGE_MAX_PX))
        if (nonce === shownNonce) return
        setDocuments((standing) => {
          const at = standing.findIndex((held) => held.nonce === nonce)
          return at <= 0 ? standing : standing.slice(at)
        })
        const arrived = frames.current.get(nonce)
        latest.current.onFrame(arrived)
        return
      }
      case "left":
        latest.current.onFrame(undefined)
        setEnded({ html, words: PAGE_LEFT_WORDS })
        return
      case "broken":
        latest.current.onFrame(undefined)
        setEnded({ html, words: `${PAGE_BROKEN_WORDS}: ${news.reason}` })
        return
    }
  }

  useEffect(() => () => latest.current.onFrame(undefined), [])

  if (ended !== null && ended.html === html) {
    return <div role="alert" className="flex h-full w-full items-center justify-center bg-surface p-4 type-stamp text-muted">{ended.words}</div>
  }
  return <div className="relative h-full w-full">
    {documents.map((held, index) => (
      <PageDocument
        key={held.nonce}
        nonce={held.nonce}
        html={held.html}
        title={title}
        frameTitle={index === 0 ? `HTML ${title}` : `HTML ${title} (next revision)`}
        shell={pageShellOf(held.nonce)}
        shown={index === 0}
        hooks={latest}
        pageOrder={pageOrderOf}
        tokens={readTokens}
        targetOf={targetOfLink}
        drawnOf={drawnOf}
        onNews={onNews}
      />
    ))}
  </div>
}
