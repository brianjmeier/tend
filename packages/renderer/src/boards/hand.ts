
import type { TendBoardViewer, TendBoardViewerIdentity } from "../../../protocol/src/client"
import type { Screen } from "../../../kit/src/screen"
import { mintId } from "../platform/ids"

export const RENDERER_HAND_ID: string = mintId()

export const handFor = (screen: Pick<Screen, "kind">): TendBoardViewerIdentity =>
  ({ kind: screen.kind })

export const DESKTOP_HAND: TendBoardViewerIdentity = handFor({ kind: "desktop" })

export const othersOf = (
  viewers: readonly TendBoardViewer[] | undefined,
  self: { readonly kind: TendBoardViewer["kind"]; readonly name?: string },
): readonly TendBoardViewer[] =>
  (viewers ?? []).filter(
    (viewer) =>
      !(viewer.kind === self.kind && (self.name === undefined || viewer.name === self.name)),
  )

export const viewerWord = (viewer: TendBoardViewer): string =>
  viewer.kind === "desktop" ? "mac" : viewer.kind
