import { Open } from "../../../../../../packages/kit/src/parts/open/open"
import type { Subject } from "../../../../../../packages/protocol/src/index"
import type { ShellCommand } from "../../../shell/keys"
import { KeyHint } from "../../../shell/key-hint"
import { useGround } from "../../ground"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA, id: null }

const OPENED_BY: Readonly<Record<Subject["kind"], ShellCommand["kind"] | null>> = { home: null, tendy: null, settings: "settings", archive: null, health: null, kit: "kit", terminal: null }

export const DrawnOpen = drawn(Open, ({ props }) => {
  const chrome = useGround() === "chrome"
  const subject: Subject = { kind: props.page }
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => {
        const command = OPENED_BY[props.page]
        return (
          <PressButton look={chrome ? "chrome-quiet" : "plain"} glyph={props.glyph} word={props.word} onPress={() => void live.act({ kind: "open", subject })}>
            {command === null ? null : <KeyHint command={command} />}
          </PressButton>
        )
      }}
    </Reading>
  )
})
