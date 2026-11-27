import { useTriggerAction } from "@openuidev/react-lang"
import type { z } from "zod/v4"

import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { cx, Icon, type IconName } from "../../../kit/icons"
import { FOCUS_RING, STANDING_OFF_RING } from "../../../kit/primitives"
import { drawn } from "../drawing"

export const PRESS_SHAPE = "inline-flex h-7.5 flex-none cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-press border px-2.5 text-ui font-semibold touch:min-h-11 touch:px-3 disabled:cursor-default"

export type PressLook = "plain" | "primary" | "ghost"

const LOOKS: Readonly<Record<PressLook, string>> = {
  plain: cx("border-line bg-card text-ink enabled:hover:border-line-strong enabled:hover:bg-turn enabled:active:bg-paper-deep disabled:text-muted", FOCUS_RING),
  primary: cx("border-transparent bg-accent text-accent-foreground enabled:hover:opacity-90 disabled:border-line disabled:bg-paper-deep disabled:text-muted", STANDING_OFF_RING),
  ghost: cx("border-transparent bg-transparent text-muted enabled:hover:bg-hover enabled:hover:text-ink", FOCUS_RING),
}

export const pressLook = (look: PressLook): string => cx(PRESS_SHAPE, LOOKS[look])

export function PressButton({ word, glyph, onPress }: { readonly word: string; readonly glyph: IconName; readonly onPress: () => void }) {
  return (
    <button type="button" className={pressLook("plain")} onClick={onPress}>
      <Icon name={glyph} size={14} />
      {word}
    </button>
  )
}

function Pressed({ word, glyph, does }: z.infer<typeof Press.props>) {
  const trigger = useTriggerAction()
  return <PressButton word={word} glyph={glyph} onPress={() => void trigger(word, undefined, does)} />
}

export const DrawnPress = drawn(Press, ({ props }) => <Pressed {...props} />)
