import type { ReactNode } from "react"

import { Card } from "../../../../../../packages/kit/src/parts/card/card"
import { drawn } from "../drawing"

export function CardFace({ children }: { readonly children: ReactNode }) {
  return <article className="flex min-w-0 flex-col items-start gap-2 rounded-card border border-line bg-card p-3.5 shadow-card">{children}</article>
}

export const DrawnCard = drawn(Card, ({ props, held }) => <CardFace>{held(props.children)}</CardFace>)
