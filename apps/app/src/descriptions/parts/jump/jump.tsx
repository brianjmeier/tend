import { Jump } from "../../../../../../packages/kit/src/parts/jump/jump"
import { Kbd } from "../../../kit/primitives"
import { useGround } from "../../ground"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA, id: null }

const JUMP_KEYS = "⌘K"

export const DrawnJump = drawn(Jump, ({ props }) => {
  const chrome = useGround() === "chrome"
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => (
        <PressButton look={chrome ? "chrome" : "plain"} glyph="search" word={props.word} onPress={() => void live.act({ kind: "jump", tendy: live.here })}>
          <span aria-hidden="true">
            <Kbd>{JUMP_KEYS}</Kbd>
          </span>
        </PressButton>
      )}
    </Reading>
  )
})
