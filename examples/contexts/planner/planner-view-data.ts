/**
 * The shape the planner publishes on `setPresentation({ data })` and the
 * shape its `tend.view.tsx` reads back — one declaration, imported by both
 * with `import type` so nothing of the watcher's code follows the view into
 * the browser bundle.
 *
 * Tend has no opinion about any of this. "project" and "ticket" are Linear's
 * words, carried through as opaque JSON: the grouping the region shows is
 * the outside world's own, names and order included, and the canvas never
 * learns what either means.
 */
export type PlannerViewData = {
  /** The projects in the feed's own order — the order the region groups in. */
  readonly projects: readonly { readonly name: string }[]
  readonly tickets: readonly {
    /** The Tend session planning this ticket. */
    readonly sessionId: string
    readonly ticket: string
    readonly title: string
    readonly project: string
  }[]
}
