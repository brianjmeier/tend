import { Next } from "../../../../../../packages/kit/src/parts/next/next"
import { KeyHint } from "../../../shell/key-hint"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA, id: null }

const GOES = "Go to the next thing that waits on you."

export const DrawnNext = drawn(Next, ({ props }) => {
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => (
        <PressButton look="plain" glyph="inbox" tells={{ word: props.word, sentence: GOES, act: () => void live.act({ kind: "next", tendy: live.here }) }}>
          <KeyHint command="next" />
        </PressButton>
      )}
    </Reading>
  )
})
