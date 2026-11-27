import { Open } from "../../../../../../packages/kit/src/parts/open/open"
import type { Subject } from "../../../../../../packages/protocol/src/index"
import { useGround } from "../../ground"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA, id: null }

export const DrawnOpen = drawn(Open, ({ props }) => {
  const chrome = useGround() === "chrome"
  const subject: Subject = { kind: props.page }
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => <PressButton look={chrome ? "chrome-quiet" : "plain"} glyph={props.glyph} word={props.word} onPress={() => void live.act({ kind: "open", subject })} />}
    </Reading>
  )
})
