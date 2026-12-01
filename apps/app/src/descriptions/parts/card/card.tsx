import type { ReactNode } from "react"

import { cx } from "../../../kit/icons"
import { FOCUS_RING } from "../../../kit/primitives"

import { Card } from "../../../../../../packages/kit/src/parts/card/card"
import { drawn } from "../drawing"

export function CardFace({ stop, children }: { readonly stop: boolean; readonly children: ReactNode }) {
  return (
    <article data-kit-card="" data-stop={stop ? "" : undefined} tabIndex={stop ? 0 : undefined} className={cx("relative flex min-w-0 flex-col items-start gap-2 rounded-card border border-line bg-card p-3.5 shadow-card", stop ? cx(FOCUS_RING, "hover:border-line-strong") : "")}>
      {children}
    </article>
  )
}

export const DrawnCard = drawn(Card, ({ props, held }) => <CardFace stop={false}>{held(props.children)}</CardFace>)
