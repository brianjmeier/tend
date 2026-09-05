/**
 * This renderer's hand on a board — what it announces to the daemon while a
 * board is on its screen, and how it tells the other hands apart from its
 * own. The daemon names every hand (a phone after its pairing, the desktop
 * after the machine), so a hand carries only its kind and the page's
 * handle; the name comes back with the first heartbeat's answer.
 */

import type { TendBoardViewer, TendBoardViewerIdentity } from "../../../protocol/src/client"
import type { Screen } from "../../../kit/src/screen"

/** One handle per page load: the daemon keys heartbeats by it, so two
 *  renderers wearing the same face never share (or end) one hand. */
export const RENDERER_HAND_ID: string =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)

/** The hand a screen announces: the desktop's on the Mac's own screens (the
 *  stage, a window of its own), a phone's or a tablet's on the companion. */
export const handFor = (screen: Pick<Screen, "kind">): TendBoardViewerIdentity =>
  ({ kind: screen.kind })

/** The desktop's hand, the same on every screen of this machine. */
export const DESKTOP_HAND: TendBoardViewerIdentity = handFor({ kind: "desktop" })

/** Every hand on the board that is not this one. A hand that does not
 *  know its own name yet (the daemon names it) is told apart by kind —
 *  honest for the desktop, which is this one machine. */
export const othersOf = (
  viewers: readonly TendBoardViewer[] | undefined,
  self: { readonly kind: TendBoardViewer["kind"]; readonly name?: string },
): readonly TendBoardViewer[] =>
  (viewers ?? []).filter(
    (viewer) =>
      !(viewer.kind === self.kind && (self.name === undefined || viewer.name === self.name)),
  )

/** The one word a chip prints for a hand — the desktop is "mac" on a
 *  phone's screen, the kinds otherwise. */
export const viewerWord = (viewer: TendBoardViewer): string =>
  viewer.kind === "desktop" ? "mac" : viewer.kind
