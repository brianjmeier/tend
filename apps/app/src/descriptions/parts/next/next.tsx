import { Next } from "../../../../../../packages/kit/src/parts/next/next"
import { KeyHint } from "../../../shell/key-hint"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA, id: null }

export const DrawnNext = drawn(Next, ({ props }) => {
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => (
        <PressButton look="plain" glyph="inbox" word={props.word} onPress={() => void live.act({ kind: "next", tendy: live.here })}>
          <KeyHint command="next" />
        </PressButton>
      )}
    </Reading>
  )
})
