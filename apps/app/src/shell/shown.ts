import type { Subject } from "../../../../packages/protocol/src/index"
import type { Layout } from "../screen/screen"
import { focusedLeaf, HOME, opened, sameTab, type Workspace } from "./layout"

export type Shown =
  | { readonly kind: "panes" }
  | { readonly kind: "one"; readonly shown: Subject; readonly back: boolean }
  | { readonly kind: "beside"; readonly shown: Subject | null }

const PANES: Shown = { kind: "panes" }

export const shownIn = (workspace: Workspace, layout: Layout): Shown => {
  if (layout === "panes") return PANES
  const shown = focusedLeaf(workspace).active
  const home = sameTab(shown, HOME)
  if (layout === "one") return { kind: "one", shown, back: !home }
  return { kind: "beside", shown: home ? null : shown }
}

export const backHome = (workspace: Workspace): Workspace => (sameTab(focusedLeaf(workspace).active, HOME) ? workspace : opened(workspace, HOME))

export const startedIn = (left: Workspace, layout: Layout): Workspace => (layout === "one" ? backHome(left) : left)
