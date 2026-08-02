/**
 * The shape the fleet publishes on `setPresentation({ data })` and the shape
 * its `tend.view.tsx` reads back — one declaration, imported by both with
 * `import type` so nothing of the watcher's code follows the view into the
 * browser bundle.
 *
 * Tend has no opinion about any of this. `bucket`, `verdict` and
 * `failingChecks` are pull-request words; the canvas carries them as opaque
 * JSON and never looks inside.
 */
export type FleetViewData = {
  readonly pullRequests: readonly {
    /** The Tend session the fleet started for this pull request. */
    readonly sessionId: string
    readonly number: number
    readonly bucket: string
    readonly verdict: string
    readonly failingChecks: readonly string[]
  }[]
}
