import { useContext, useEffect, useMemo, useReducer } from "react"

import { roleNameOf, type PageBody } from "../../../../packages/protocol/src/index"
import type { Drawing } from "../../../../packages/view/src/index"
import { htmlTitleOf } from "./region-kinds/framing"
import { parseMarkdownBlocks } from "../transcript/markdown-blocks"
import type { PageShown } from "../pages/book"
import { PagesContext } from "../pages/context"

export type DrawingNamer = (title: string | null, drawing: Drawing) => string

const headingOf = (markdown: string): string => parseMarkdownBlocks(markdown).flatMap((block) => (block.kind === "heading" ? [block.text] : []))[0] ?? ""

const ownTitleOf = (body: PageBody): string => (body.kind === "markdown" ? headingOf(body.markdown).trim() : htmlTitleOf(body.html))

const bodyOf = (shown: PageShown): PageBody | null => (shown.kind === "shown" ? shown.body : null)

export const useDrawingNamer = (): DrawingNamer => {
  const book = useContext(PagesContext)
  const [, heard] = useReducer((count: number) => count + 1, 0)
  useEffect(() => (book === null ? undefined : book.subscribe(heard)), [book])
  const titles = useMemo(() => new WeakMap<PageBody, string>(), [])
  const ownTitle = (body: PageBody): string => {
    const held = titles.get(body) ?? ownTitleOf(body)
    titles.set(body, held)
    return held
  }
  return (title, drawing) => {
    const titled = title === null ? "" : title.trim()
    if (titled !== "") return titled
    if (drawing.kind === "view") return drawing.on.region
    const body = drawing.kind === "page" && book !== null ? bodyOf(book.shown(drawing.tendy, drawing.page)) : null
    const own = body === null ? "" : ownTitle(body)
    return own === "" ? roleNameOf(drawing.page) : own
  }
}
