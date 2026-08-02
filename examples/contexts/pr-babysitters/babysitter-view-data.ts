/**
 * The shape PR Babysitters publishes on `setPresentation({ data })` and the
 * shape its `tend.view.tsx` reads back — one declaration, imported by both
 * with `import type` so nothing of the poller's code follows the view into
 * the browser bundle.
 *
 * Tend has no opinion about any of this. "checks", "failingChecks" and
 * "stack" are pull-request words: the babysitter derives them from the same
 * `gh pr view` call it already makes to watch comments, and the canvas
 * carries them as opaque JSON. Which stack a PR belongs to, and where it
 * stands in it, is computed here in userland from base and head branches —
 * Tend never learns what a branch is.
 */
export interface BabysitterStackPlacement {
  /** The PR number at the bottom of this stack — the stack's name. */
  readonly root: number
  /** 1-based depth from the root; the root itself is 1. */
  readonly position: number
  /** How many watched PRs share this stack. */
  readonly size: number
  /** The watched PR this one is stacked on. Absent on the root. */
  readonly onNumber?: number
}

export interface BabysitterPullRequestView {
  /** The Tend session babysitting this pull request. */
  readonly sessionId: string
  readonly number: number
  readonly state: "OPEN" | "CLOSED"
  readonly headRefName?: string
  readonly baseRefName?: string
  /** `none` is a PR with no checks reported — quiet, not suspicious. */
  readonly checks: "passing" | "failing" | "pending" | "none"
  /** Names of the checks that failed, capped by the publisher. */
  readonly failingChecks: readonly string[]
  /** Present only when this PR is part of a stack of watched PRs. */
  readonly stack?: BabysitterStackPlacement
}

export type BabysitterViewData = {
  readonly pullRequests: readonly BabysitterPullRequestView[]
}
