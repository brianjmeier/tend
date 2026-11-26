import { defineComponent } from "@openuidev/react-lang"
import { useId, type ComponentType, type ReactNode } from "react"
import type { z } from "zod/v4"

import { drawable, drawsAs, heldBy } from "../../../../../packages/kit/src/check"
import type { Part } from "../../../../../packages/kit/src/part"
import type { LAYOUTS } from "../../../../../packages/kit/src/parts/stack/stack"
import { cx } from "../../kit/icons"

const NOTHING_HERE = "Nothing here."

type Drawing<S extends z.ZodObject> = ComponentType<{ readonly props: z.infer<S>; readonly held: (children: readonly unknown[]) => ReactNode }>

export const drawn = <S extends z.ZodObject, const N extends string>(part: Part<S, N>, Draw: Drawing<S>) => ({
  ...defineComponent({
    name: part.name,
    description: part.description,
    props: part.props,
    component: ({ props, renderNode }) => {
      if (!drawable(part, props as Readonly<Record<string, unknown>>)) return null
      const held = (children: readonly unknown[]): ReactNode => {
        const kept = children.filter((child) => heldBy(part.holds, child) && drawsAs(child))
        return kept.length > 0 ? renderNode(kept) : null
      }
      return <Draw props={props} held={held} />
    },
  }),
  name: part.name,
})

export const LAID_OUT: Readonly<Record<(typeof LAYOUTS)[number], string>> = {
  stack: "flex min-w-0 flex-col gap-3",
  row: "flex min-w-0 flex-wrap items-start gap-2",
  cards: "grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] items-start gap-3",
}

export function Named({ name, level, children, className }: { readonly name: string; readonly level: "h3" | "h4"; readonly children: ReactNode; readonly className: string }) {
  const id = useId()
  const Heading = level
  return (
    <section aria-labelledby={id} className={className}>
      <Heading id={id} className={cx("m-0 text-ink", level === "h3" ? "text-pane-title font-semibold" : "text-row-title font-semibold")}>
        {name}
      </Heading>
      {children}
    </section>
  )
}

export function Nothing() {
  return <p className="m-0 text-meta text-muted">{NOTHING_HERE}</p>
}
