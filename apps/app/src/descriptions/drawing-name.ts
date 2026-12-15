import { useContext, useEffect, useMemo, useReducer } from "react"

import { roleNameOf, type PageBody, type PageId, type TendyId } from "../../../../packages/protocol/src/index"
import { htmlTitleOf } from "../../../../packages/view/src/page-title"
import { blocksOf, headOf } from "../comments/blocks"
import type { PageShown } from "../pages/book"
import { PagesContext } from "../pages/context"

export type Named = { readonly kind: "view"; readonly on: { readonly region: string } } | { readonly kind: "page"; readonly tendy: TendyId; readonly page: PageId } | { readonly kind: "unheld"; readonly page: PageId }

export type DrawingNamer = (title: string | null, drawing: Named) => string

const headingOf = (markdown: string): string => headOf(blocksOf(markdown))?.words ?? ""

const ownTitleOf = (body: PageBody): string => (body.kind === "markdown" ? headingOf(body.markdown).trim() : htmlTitleOf(body.html))

export const useDrawingNamer = (): DrawingNamer => {
  const book = useContext(PagesContext)
  const [heardCount, heard] = useReducer((count: number) => count + 1, 0)
  useEffect(() => (book === null ? undefined : book.subscribe(heard)), [book])
  const titles = useMemo(() => new WeakMap<PageBody, string>(), [])
  const ownTitle = (shown: PageShown): string => {
    if (shown.kind === "notCrossed") return shown.title
    if (shown.kind !== "shown") return ""
    const { body } = shown
    const held = titles.get(body) ?? ownTitleOf(body)
    titles.set(body, held)
    return held
  }
  return useMemo(() => (title, drawing) => {
    const titled = title === null ? "" : title.trim()
    if (titled !== "") return titled
    if (drawing.kind === "view") return roleNameOf(drawing.on.region)
    const own = drawing.kind === "page" && book !== null ? ownTitle(book.shown(drawing.tendy, drawing.page)) : ""
    return own === "" ? roleNameOf(drawing.page) : own
  }, [book, heardCount, titles])
}
