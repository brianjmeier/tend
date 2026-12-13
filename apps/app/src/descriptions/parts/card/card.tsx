import type { ReactNode } from "react"

import { cx } from "../../../kit/icons"
import { FOCUS_RING } from "../../../kit/primitives"

import { Card } from "../../../../../../packages/kit/src/parts/card/card"
import { Title } from "../../../../../../packages/kit/src/parts/title/title"
import { drawn, Framed, useSizedBy, type SizedBy } from "../drawing"
import { Card as Selectable } from "../../card"
import { PLACED_READING } from "../../region-kinds/frames"
import { useLive } from "../../live"
import { noteNameOf } from "../../../../../../packages/tend/src/describe"

const HOLDING_WIDE: Readonly<Record<SizedBy, string>> = {
  "what it holds": "has-[[data-wide]]:w-max",
  "its room": "has-[[data-wide]]:w-full [&>*:has([data-wide])]:w-full",
}

const useFace = (): string => cx("flex min-w-0", HOLDING_WIDE[useSizedBy()], "flex-col items-start gap-2 rounded-card border border-line bg-card p-3.5 shadow-card *:max-w-full")

export function CardFace({ stop, children }: { readonly stop: boolean; readonly children: ReactNode }) {
  return (
    <article data-kit-card="" data-stop={stop ? "" : undefined} tabIndex={stop ? 0 : undefined} className={cx("relative", useFace(), stop ? cx(FOCUS_RING, "hover:border-line-strong") : "")}>
      <Framed>{children}</Framed>
    </article>
  )
}

export const DrawnCard = drawn(Card, ({ props, held }) => <CardFace stop={false}>{held(props.children)}</CardFace>)

function Note({ name, title, children }: { readonly name: string; readonly title: string; readonly children: ReactNode }) {
  const live = useLive()
  return (
    <Selectable tendy={live.here} about={{ kind: "part", name }} name={title} proposals={[]} erases={{ kind: "note", name }} as="article" look={cx(useFace(), PLACED_READING)} marks={{ "data-kit-card": "", "data-note": name }}>
      <Framed>{children}</Framed>
    </Selectable>
  )
}

export const DrawnNote = drawn(Card, ({ props, held, kept, statement }) => {
  if (statement === null) return <CardFace stop={false}>{held(props.children)}</CardFace>
  const name = noteNameOf(statement)
  return (
    <Note name={name} title={kept(props.children, Title)[0]?.props.words ?? name}>
      {held(props.children)}
    </Note>
  )
})
