import type { ButtonHTMLAttributes } from "react"

import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { cx, Icon, type IconName } from "../../../kit/icons"
import { Loader } from "../../../kit/loader"
import { FOCUS_RING, STANDING_OFF_RING } from "../../../kit/primitives"
import { drawn } from "../drawing"

export const PRESS_SHAPE = "inline-flex h-7.5 flex-none cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-press border px-2.5 text-ui font-semibold touch:min-h-11 touch:px-3 disabled:cursor-default"

export type PressLook = "plain" | "primary" | "ghost" | "toast" | "toast-quiet"

const TOAST_FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-toast-focus focus-visible:outline-offset-0"

const LOOKS: Readonly<Record<PressLook, string>> = {
  plain: cx("border-line bg-card text-ink enabled:hover:border-line-strong enabled:hover:bg-turn enabled:active:bg-paper-deep disabled:text-muted", FOCUS_RING),
  primary: cx("border-transparent bg-accent text-accent-foreground enabled:hover:opacity-90 disabled:border-line disabled:bg-paper-deep disabled:text-muted", STANDING_OFF_RING),
  ghost: cx("border-transparent bg-transparent text-muted enabled:hover:bg-hover enabled:hover:text-ink", FOCUS_RING),
  toast: cx(TOAST_FOCUS_RING, "border-transparent bg-toast-raised text-toast-ink hover:bg-toast-high"),
  "toast-quiet": cx(TOAST_FOCUS_RING, "border-transparent bg-transparent text-toast-muted hover:bg-toast-raised hover:text-toast-ink"),
}

export const pressLook = (look: PressLook): string => cx(PRESS_SHAPE, LOOKS[look])

type Native = Pick<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "aria-describedby" | "aria-busy" | "disabled" | "autoFocus" | "onBlur" | "onKeyDown" | "children">

export function PressButton({ look, glyph, word, onPress, children, ...native }: { readonly look: PressLook; readonly glyph: IconName | "busy"; readonly word: string; readonly onPress: (() => void) | "submit" } & Native) {
  return (
    <button type={onPress === "submit" ? "submit" : "button"} className={pressLook(look)} onClick={onPress === "submit" ? undefined : onPress} {...native}>
      {glyph === "busy" ? <Loader /> : <Icon name={glyph} size={14} />}
      {word}
      {children}
    </button>
  )
}

export const DrawnPress = drawn(Press, ({ props, press }) => <PressButton look="plain" word={props.word} glyph={props.glyph} onPress={press(props.does)} />)
