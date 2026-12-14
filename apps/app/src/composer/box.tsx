import type { ReactNode } from "react"

import { cx } from "../kit/icons"
import { BOX_FOCUS_RING } from "../kit/primitives"

export function ComposerBox({ children }: { readonly children: ReactNode }) {
  return <div className={cx("rounded-card border border-line bg-surface", BOX_FOCUS_RING)}>{children}</div>
}
