import { Open } from "../../../../../../packages/kit/src/parts/open/open"
import type { Subject } from "../../../../../../packages/protocol/src/index"
import type { Mods, ShellCommand } from "../../../shell/keys"
import { KeyHint } from "../../../shell/key-hint"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA, id: null }

const OPENED_BY: Readonly<Record<Subject["kind"], { readonly command: ShellCommand["kind"]; readonly mods: Mods } | null>> = { home: null, tendy: null, settings: { command: "settings", mods: "⌘" }, archive: null, health: null, kit: { command: "kit", mods: "none" }, terminal: null }

export const DrawnOpen = drawn(Open, ({ props }) => {
  const subject: Subject = { kind: props.page }
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => {
        const command = OPENED_BY[props.page]
        return (
          <PressButton look="ghost" glyph={props.glyph} word={props.word} aria-current={live.inView.kind === "page" && live.inView.page === props.page ? "page" : undefined} onPress={() => void live.act({ kind: "open", subject })}>
            {command === null ? null : <KeyHint command={command.command} mods={command.mods} />}
          </PressButton>
        )
      }}
    </Reading>
  )
})
