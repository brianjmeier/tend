import { Next } from "../../../../../../packages/kit/src/parts/next/next"
import { Kbd } from "../../../kit/primitives"
import { useGround } from "../../ground"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA, id: null }

const NEXT_KEY = "N"

export const DrawnNext = drawn(Next, ({ props }) => {
  const chrome = useGround() === "chrome"
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => (
        <PressButton look={chrome ? "chrome" : "plain"} glyph="inbox" word={props.word} onPress={() => void live.act({ kind: "next", tendy: live.here })}>
          <span aria-hidden="true">
            <Kbd>{NEXT_KEY}</Kbd>
          </span>
        </PressButton>
      )}
    </Reading>
  )
})
