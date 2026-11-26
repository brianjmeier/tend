import { useTriggerAction } from "@openuidev/react-lang"
import type { z } from "zod/v4"

import { Press } from "../../../../../../packages/kit/src/parts/press/press"
import { Icon } from "../../../kit/icons"
import { pressClass } from "../../../kit/primitives"
import { drawn } from "../drawing"

function Pressed({ word, glyph, does }: z.infer<typeof Press.props>) {
  const trigger = useTriggerAction()
  return (
    <button type="button" className={pressClass("quiet")} onClick={() => void trigger(word, undefined, does)}>
      <Icon name={glyph} size={14} />
      {word}
    </button>
  )
}

export const DrawnPress = drawn(Press, ({ props }) => <Pressed {...props} />)
