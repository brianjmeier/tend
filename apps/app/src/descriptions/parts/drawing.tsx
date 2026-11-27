import { defineComponent, useTriggerAction } from "@openuidev/react-lang"
import { useId, type ComponentType, type ReactNode } from "react"
import type { z } from "zod/v4"

import { doesIn, drawable, drawsAs, heldBy, placedIn, actOf, withDone, withWord, wordOf, type ActionKey, type Do, type LAYOUTS, type Part, type Value } from "../../../../../packages/kit/src/index"
import { cx } from "../../kit/icons"

const NOTHING_HERE = "Nothing here."

export type Does = z.infer<typeof Do.ref>

export type PropsOf<P extends Part> = z.infer<P["props"]>

export type Told = { readonly word: string; readonly sentence: string }

export type Acting = Told & { readonly act: () => void }

export type Setting = Told & { readonly set: (value: Value) => void }

export type Pressing<S extends z.ZodObject> = (action: ActionKey<S>) => Acting

export type Setter<S extends z.ZodObject> = (action: ActionKey<S>) => Setting

export type Kept<P extends Part> = { readonly props: PropsOf<P>; readonly drawn: ReactNode; readonly press: Pressing<P["props"]> }

export type Given<S extends z.ZodObject> = {
  readonly props: z.infer<S>
  readonly held: (children: readonly unknown[]) => ReactNode
  readonly kept: <P extends Part>(children: readonly unknown[], child: P) => readonly Kept<P>[]
  readonly press: Pressing<S>
  readonly set: Setter<S>
}

const PRESSED = { kind: "pressed" } as const

const SET_SECRET = { kind: "set secret" } as const

const UNDRAWN = "a part is drawn only when each of its actions has a word and a sentence"

type Acts = { readonly press: (part: Part, props: Readonly<Record<string, unknown>>, action: string) => Acting; readonly set: (part: Part, props: Readonly<Record<string, unknown>>, action: string) => Setting }

const toldBy = (part: Part, props: Readonly<Record<string, unknown>>, action: string): Told & { readonly does: Does } => {
  const word = wordOf(part, props, action)
  const sentence = doesIn(props[action])
  if (word === null || sentence === null) throw new Error(UNDRAWN)
  return { word, sentence, does: withWord(props[action] as Does, word) }
}

const useActing = (): Acts => {
  const trigger = useTriggerAction()
  const act = (does: Does) => void trigger("", undefined, does)
  return {
    press: (part, props, action) => {
      const { word, sentence, does } = toldBy(part, props, action)
      return { word, sentence, act: () => act(withDone(does, PRESSED)) }
    },
    set: (part, props, action) => {
      const { word, sentence, does } = toldBy(part, props, action)
      const sets = actOf(part, action)
      return { word, sentence, set: (value) => act(withDone(does, sets.kind === "set" && sets.sets === "secret" ? SET_SECRET : { kind: "set", value })) }
    },
  }
}

export const drawn = <S extends z.ZodObject, const N extends string>(part: Part<S, N>, Draw: ComponentType<Given<S>>) => ({
  ...defineComponent({
    name: part.name,
    description: part.description,
    props: part.props,
    component: ({ props, renderNode }) => {
      const acts = useActing()
      const own = props as Readonly<Record<string, unknown>>
      if (!drawable(part, own)) return null
      const keeps = (child: unknown): boolean => heldBy(part.holds, child) && drawsAs(child)
      const held = (children: readonly unknown[]): ReactNode => {
        const shown = children.filter(keeps)
        return shown.length > 0 ? renderNode(shown) : null
      }
      const kept = <P extends Part>(children: readonly unknown[], child: P): readonly Kept<P>[] =>
        children.flatMap((one) => {
          const placed = placedIn(one)
          return placed !== null && placed.part === child.name && keeps(one) ? [{ props: placed.props as PropsOf<P>, drawn: renderNode([one]), press: (action: string) => acts.press(child, placed.props, action) }] : []
        })
      return <Draw props={props} held={held} kept={kept} press={(action) => acts.press(part, own, action)} set={(action) => acts.set(part, own, action)} />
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
