/**
 * The shape Reviewers publishes on `setPresentation({ data })` and the shape
 * its `tend.view.tsx` reads back — one declaration, imported by both with
 * `import type` so nothing of the context's code follows the view into the
 * browser bundle.
 *
 * One fact per row: which pull request a session was asked to review. The
 * context learns it where the review is born — the `create-review` command,
 * or the intake answer at the door — and publishes it through the one
 * publisher its `setup` captured, because commands and arrival handlers are
 * not handed `setPresentation` themselves. Memory-only on purpose: after a
 * daemon restart a session's assignment is unknown again, and the view says
 * so by showing the card unlabeled rather than guessing.
 */
export type ReviewerViewData = {
  readonly reviews: readonly {
    readonly sessionId: string
    readonly pr: string
  }[]
}
