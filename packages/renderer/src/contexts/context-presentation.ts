import { useEffect, useMemo, useState } from "react"
import type { TendBoardContext, TendClientPort } from "../../../protocol/src/client"
import type { ContextPresenter } from "../../../protocol/src/presentation"
import { loadView } from "./RegionView"
import { validPresentation } from "./presentation-validation"

/** A presentation failure cannot take down the context's view or session list. */
export const presentContext = (context: TendBoardContext, present?: ContextPresenter): TendBoardContext => {
  if (present === undefined) return context
  try {
    const presentation = present({ draw: context.draw, sessions: context.sessions })
    if (!validPresentation(presentation)) throw new Error("The view returned an invalid presentation.")
    return { ...context, presentation }
  } catch (error) {
    console.error(`The presentation for ${context.id} failed.`, error)
    return context
  }
}

const EMPTY: readonly TendBoardContext[] = []
export function usePresentedContexts(contexts: readonly TendBoardContext[] = EMPTY, fetch: TendClientPort["fetchViewBundle"]) {
  const [presenters, setPresenters] = useState<ReadonlyMap<string, ContextPresenter>>(new Map())
  const hrefs = [...new Set(contexts.flatMap((context) => context.view === null ? [] : [context.view.href]))]
  // A new reading retries a failed load even when its immutable href is unchanged.
  const key = JSON.stringify(contexts.map((context) => [context.view?.href, context.updatedRevision]))
  useEffect(() => {
    let disposed = false
    for (const href of hrefs) {
      void loadView(href, fetch).then((view) => {
        if (disposed || view.present === undefined) return
        setPresenters((current) => current.get(href) === view.present ? current : new Map(current).set(href, view.present!))
      }, () => { /* The region owns its view-load failure; navigation stays generic. */ })
    }
    return () => { disposed = true }
  }, [key, fetch])
  return useMemo(() => contexts.map((context) => presentContext(context, context.view === null ? undefined : presenters.get(context.view.href))), [contexts, presenters])
}
