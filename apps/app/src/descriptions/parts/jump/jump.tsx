import { Jump } from "../../../../../../packages/kit/src/parts/jump/jump"
import { KeyHint } from "../../../shell/key-hint"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA, id: null }

export const DrawnJump = drawn(Jump, ({ props }) => {
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => (
        <PressButton look="row" glyph="search" word={props.word} onPress={() => void live.act({ kind: "jump", tendy: live.here })}>
          <span className="ml-auto flex">
            <KeyHint command="palette" mods="⌘" />
          </span>
        </PressButton>
      )}
    </Reading>
  )
})
