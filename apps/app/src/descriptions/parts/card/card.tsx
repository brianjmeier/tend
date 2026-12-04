import type { ReactNode } from "react"

import { cx } from "../../../kit/icons"
import { FOCUS_RING } from "../../../kit/primitives"

import { Card } from "../../../../../../packages/kit/src/parts/card/card"
import { drawn } from "../drawing"
import { Card as Selectable } from "../../card"
import { useLive } from "../../live"
import { noteNameOf } from "../../../../../../packages/tend/src/describe"

const FACE = "relative flex min-w-0 flex-col items-start gap-2 rounded-card border border-line bg-card p-3.5 shadow-card"

export function CardFace({ stop, children }: { readonly stop: boolean; readonly children: ReactNode }) {
  return (
    <article data-kit-card="" data-stop={stop ? "" : undefined} tabIndex={stop ? 0 : undefined} className={cx(FACE, stop ? cx(FOCUS_RING, "hover:border-line-strong") : "")}>
      {children}
    </article>
  )
}

export const DrawnCard = drawn(Card, ({ props, held }) => <CardFace stop={false}>{held(props.children)}</CardFace>)

function Note({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  const live = useLive()
  return (
    <Selectable tendy={live.here} about={{ kind: "part", name }} name={name} proposals={[]} erases={{ kind: "note", name }} as="article" look={FACE} marks={{ "data-kit-card": "", "data-note": name }}>
      {children}
    </Selectable>
  )
}

export const DrawnNote = drawn(Card, ({ props, held, statement }) => (statement === null ? <CardFace stop={false}>{held(props.children)}</CardFace> : <Note name={noteNameOf(statement)}>{held(props.children)}</Note>))
