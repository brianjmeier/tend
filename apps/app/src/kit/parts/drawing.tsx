import { defineComponent } from "@openuidev/react-lang"
import { useId, type ComponentType, type ReactNode } from "react"
import type { z } from "zod/v4"

import { heldBy, wordsWrong } from "../../../../../packages/kit/src/check"
import type { Part } from "../../../../../packages/kit/src/part"
import type { LAYOUTS } from "../../../../../packages/kit/src/parts/stack/stack"
import { cx } from "../icons"

type Drawing<S extends z.ZodObject> = ComponentType<{ readonly props: z.infer<S>; readonly held: (children: readonly unknown[]) => ReactNode }>

export const drawn = <S extends z.ZodObject>(part: Part<S>, Draw: Drawing<S>) =>
  defineComponent({
    name: part.name,
    description: part.description,
    props: part.props,
    component: ({ props, renderNode }) => {
      if (wordsWrong(part, props as Readonly<Record<string, unknown>>).length > 0) return null
      return <Draw props={props} held={(children) => renderNode(children.filter((child) => heldBy(part.holds, child)))} />
    },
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
