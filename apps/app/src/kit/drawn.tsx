import { createLibrary, defineComponent, useTriggerAction } from "@openuidev/react-lang"
import { useId, type ComponentType, type ReactNode } from "react"
import type { z } from "zod/v4"

import { Badge, Board, Card, Column, Do, heldBy, KIT_ROOT, Label, LAYOUTS, Press, Section, Stack, Text, Title, TONES, wordsWrong, type Part } from "../../../../packages/kit/src/index"
import { cx, Icon } from "./icons"
import { pressClass } from "./primitives"

type Drawing<S extends z.ZodObject> = ComponentType<{ readonly props: z.infer<S>; readonly held: (children: readonly unknown[]) => ReactNode }>

const drawn = <S extends z.ZodObject>(part: Part<S>, Draw: Drawing<S>) =>
  defineComponent({
    name: part.name,
    description: part.description,
    props: part.props,
    component: ({ props, renderNode }) => {
      if (wordsWrong(part, props as Readonly<Record<string, unknown>>).length > 0) return null
      return <Draw props={props} held={(children) => renderNode(children.filter((child) => heldBy(part.holds, child)))} />
    },
  })

const LAID_OUT: Readonly<Record<(typeof LAYOUTS)[number], string>> = {
  stack: "flex min-w-0 flex-col gap-3",
  row: "flex min-w-0 flex-wrap items-start gap-2",
  cards: "grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] items-start gap-3",
}

const TONE_LOOK: Readonly<Record<(typeof TONES)[number], string>> = {
  plain: "bg-paper-deep text-muted",
  good: "bg-green-wash text-green",
  warn: "bg-amber-wash text-amber",
}

function Named({ name, level, children, className }: { readonly name: string; readonly level: "h3" | "h4"; readonly children: ReactNode; readonly className: string }) {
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

function Pressed({ word, glyph, does }: z.infer<typeof Press.props>) {
  const trigger = useTriggerAction()
  return (
    <button type="button" className={pressClass("quiet")} onClick={() => void trigger(word, undefined, does)}>
      <Icon name={glyph} size={14} />
      {word}
    </button>
  )
}

export const DRAWN = [
  drawn(Stack, ({ props, held }) => <div className={LAID_OUT[props.as]}>{held(props.children)}</div>),
  drawn(Section, ({ props, held }) => (
    <Named name={props.name} level="h3" className="flex min-w-0 flex-col gap-2.5">
      <div className={LAID_OUT[props.as]}>{held(props.children)}</div>
    </Named>
  )),
  drawn(Card, ({ props, held }) => <article className="flex min-w-0 flex-col items-start gap-2 rounded-card border border-line bg-card p-3.5">{held(props.children)}</article>),
  drawn(Title, ({ props }) => <h2 className="m-0 text-page-heading font-semibold text-ink">{props.words}</h2>),
  drawn(Label, ({ props }) => <p className="m-0 text-eyebrow uppercase text-muted">{props.words}</p>),
  drawn(Text, ({ props }) => <p className="m-0 text-prose text-ink">{props.words}</p>),
  drawn(Press, ({ props }) => <Pressed {...props} />),
  drawn(Badge, ({ props }) => <span className={cx("inline-flex h-5 items-center whitespace-nowrap rounded-chip px-[7px] text-meta font-semibold", TONE_LOOK[props.tone])}>{props.words}</span>),
  drawn(Board, ({ props, held }) => (
    <Named name={props.name} level="h3" className="@container/board flex min-w-0 flex-col gap-2.5">
      <div className="grid items-start gap-2.5 @min-[720px]/board:auto-cols-fr @min-[720px]/board:grid-flow-col">{held(props.children)}</div>
    </Named>
  )),
  drawn(Column, ({ props, held }) => (
    <Named name={props.name} level="h4" className="flex min-w-0 flex-col gap-2 rounded-card bg-paper-deep p-2.5">
      {props.children.length > 0 ? held(props.children) : <p className="m-0 text-meta text-muted">Nothing here.</p>}
    </Named>
  )),
]

export const KIT_DRAWN = createLibrary({ root: KIT_ROOT, components: DRAWN, actions: [Do] })
