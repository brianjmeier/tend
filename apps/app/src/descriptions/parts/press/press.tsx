import { useTriggerAction } from "@openuidev/react-lang"
import type { z } from "zod/v4"

import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { cx, Icon, type IconName } from "../../../kit/icons"
import { FOCUS_RING } from "../../../kit/primitives"
import { drawn } from "../drawing"

const PRESS_LOOK = cx(
  "inline-flex h-7.5 flex-none cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-press border border-line bg-card px-2.5 text-ui font-semibold text-ink touch:min-h-11 touch:px-3",
  "hover:border-line-strong hover:bg-turn active:bg-paper-deep",
  FOCUS_RING,
)

export function PressButton({ word, glyph, onPress }: { readonly word: string; readonly glyph: IconName; readonly onPress: () => void }) {
  return (
    <button type="button" className={PRESS_LOOK} onClick={onPress}>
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
