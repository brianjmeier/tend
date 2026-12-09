import { createContext, useContext, useId, type ButtonHTMLAttributes, type ClassAttributes, type HTMLAttributes, type ReactElement } from "react"

import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { cx, Icon, type IconName } from "../../../kit/icons"
import { Loader } from "../../../kit/loader"
import { TipAt } from "../../../kit/tip"
import { FOCUS_RING, STANDING_OFF_RING } from "../../../kit/primitives"
import { drawn, type Acting, type Told } from "../drawing"

const PRESS_SHAPE = "press-feedback inline-flex min-h-7.5 min-w-0 max-w-full cursor-pointer items-center gap-[7px] rounded-press border py-1 text-left text-ui font-semibold touch:min-h-11 disabled:cursor-default"

const PADDED = "px-2.5 touch:px-3"

const ON_THE_GLYPH_COLUMN = "px-[7px]"

export type PressShape = "words" | "glyph"

export const PressShapeContext = createContext<PressShape>("words")

export const usePressShape = (): PressShape => useContext(PressShapeContext)

export type PressLook = "plain" | "row" | "primary" | "ghost" | "toast" | "toast-quiet"

const TOAST_FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-toast-focus focus-visible:outline-offset-0"

const PLAIN = cx("border-line bg-card text-ink aria-expanded:bg-selected enabled:hover:border-line-strong enabled:hover:bg-turn enabled:active:bg-paper-deep disabled:text-muted", FOCUS_RING)

const LOOKS: Readonly<Record<PressLook, string>> = {
  plain: cx(PLAIN, PADDED),
  row: cx(PLAIN, "w-full", ON_THE_GLYPH_COLUMN),
  primary: cx(PADDED, "border-transparent bg-accent text-accent-foreground enabled:hover:opacity-90 disabled:border-line disabled:bg-paper-deep disabled:text-muted", STANDING_OFF_RING),
  ghost: cx(PADDED, "border-transparent bg-transparent text-muted enabled:hover:bg-hover enabled:hover:text-ink aria-[current=page]:bg-selected aria-[current=page]:text-ink", FOCUS_RING),
  toast: cx(PADDED, TOAST_FOCUS_RING, "border-transparent bg-toast-raised text-toast-ink hover:bg-toast-high"),
  "toast-quiet": cx(PADDED, TOAST_FOCUS_RING, "border-transparent bg-transparent text-toast-muted hover:bg-toast-raised hover:text-toast-ink"),
}

const pressLook = (look: PressLook): string => cx(PRESS_SHAPE, LOOKS[look])

type Native = Pick<ClassAttributes<HTMLButtonElement>, "ref"> & Pick<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "aria-label" | "aria-describedby" | "aria-busy" | "aria-current" | "disabled" | "autoFocus" | "onBlur" | "onKeyDown" | "onClick" | "children">

export function Sentence({ told, children }: { readonly told: Told; readonly children: (describedBy: string) => ReactElement }) {
  const id = useId()
  return (
    <>
      <TipAt keys={null} text={told.sentence} side="top">
        {children(id)}
      </TipAt>
      <span id={id} hidden>
        {told.sentence}
      </span>
    </>
  )
}

export type Pressed = { readonly word: string; readonly onPress: () => void } | { readonly tells: Acting } | { readonly submits: Told } | { readonly opens: string }

type Resolved = { readonly word: string; readonly type: "button" | "submit"; readonly onClick: (() => void) | undefined; readonly told: Told | null }

const resolved = (pressed: Pressed): Resolved => {
  if ("tells" in pressed) return { word: pressed.tells.word, type: "button", onClick: pressed.tells.act, told: pressed.tells }
  if ("submits" in pressed) return { word: pressed.submits.word, type: "submit", onClick: undefined, told: pressed.submits }
  if ("opens" in pressed) return { word: pressed.opens, type: "button", onClick: undefined, told: null }
  return { word: pressed.word, type: "button", onClick: pressed.onPress, told: null }
}

const describedBy = (...ids: readonly (string | undefined)[]): string | undefined => {
  const named = ids.filter((id) => id !== undefined)
  return named.length === 0 ? undefined : named.join(" ")
}

const OWN: ReadonlySet<string> = new Set(["look", "glyph", "word", "onPress", "tells", "submits", "opens", "children"])

const ownedBySomeoneElse = (given: object): HTMLAttributes<HTMLButtonElement> => Object.fromEntries(Object.entries(given).filter(([key]) => !OWN.has(key)))

export function PressButton(given: { readonly look: PressLook; readonly glyph: IconName | "busy" } & Pressed & Native) {
  const { look, glyph, children } = given
  const { word, type, onClick, told } = resolved(given)
  const button = (described: string | undefined) => (
    <button {...ownedBySomeoneElse(given)} ref={given.ref} type={type} className={pressLook(look)} onClick={onClick ?? given.onClick} aria-describedby={describedBy(given["aria-describedby"], described)}>
      <span className="flex flex-none">{glyph === "busy" ? <Loader /> : <Icon name={glyph} size={14} />}</span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{word}</span>
      {children}
    </button>
  )
  return told === null ? button(undefined) : <Sentence told={told}>{button}</Sentence>
}

export const DrawnPress = drawn(Press, ({ props, press }) => <PressButton look="plain" glyph={props.glyph} tells={press("does")} />)
