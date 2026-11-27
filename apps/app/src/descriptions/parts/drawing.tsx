import { defineComponent, useTriggerAction } from "@openuidev/react-lang"
import { useId, type ComponentType, type ReactNode } from "react"
import type { z } from "zod/v4"

import { drawable, drawsAs, heldBy, placedIn, withValue, type Do, type LAYOUTS, type Part, type Value } from "../../../../../packages/kit/src/index"
import { cx } from "../../kit/icons"

const NOTHING_HERE = "Nothing here."

export type Does = z.infer<typeof Do.ref>

export type PropsOf<P extends Part> = z.infer<P["props"]>

export type Kept<P extends Part> = { readonly props: PropsOf<P>; readonly drawn: ReactNode }

export type Pressing = (does: Does) => () => void

export type Setting = (does: Does) => (value: Value) => void

export type Given<S extends z.ZodObject> = {
  readonly props: z.infer<S>
  readonly held: (children: readonly unknown[]) => ReactNode
  readonly kept: <P extends Part>(children: readonly unknown[], child: P) => readonly Kept<P>[]
  readonly press: Pressing
  readonly set: Setting
}

const useActing = (): { readonly press: Pressing; readonly set: Setting } => {
  const trigger = useTriggerAction()
  const act = (does: Does) => void trigger("", undefined, does)
  return { press: (does) => () => act(does), set: (does) => (value) => act(withValue(does, value)) }
}

export const drawn = <S extends z.ZodObject, const N extends string>(part: Part<S, N>, Draw: ComponentType<Given<S>>) => ({
  ...defineComponent({
    name: part.name,
    description: part.description,
    props: part.props,
    component: ({ props, renderNode }) => {
      const { press, set } = useActing()
      if (!drawable(part, props as Readonly<Record<string, unknown>>)) return null
      const keeps = (child: unknown): boolean => heldBy(part.holds, child) && drawsAs(child)
      const held = (children: readonly unknown[]): ReactNode => {
        const shown = children.filter(keeps)
        return shown.length > 0 ? renderNode(shown) : null
      }
      const kept = <P extends Part>(children: readonly unknown[], child: P): readonly Kept<P>[] =>
        children.flatMap((one) => {
          const placed = placedIn(one)
          return placed !== null && placed.part === child.name && keeps(one) ? [{ props: placed.props as PropsOf<P>, drawn: renderNode([one]) }] : []
        })
      return <Draw props={props} held={held} kept={kept} press={press} set={set} />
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
