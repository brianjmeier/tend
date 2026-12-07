import { Open } from "../../../../../../packages/kit/src/parts/open/open"
import type { Subject } from "../../../../../../packages/protocol/src/index"
import type { Mods, ShellCommand } from "../../../shell/keys"
import { KeyHint } from "../../../shell/key-hint"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn, type PropsOf } from "../drawing"
import { PressButton } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA }

const OPENED_BY: Readonly<Record<Subject["kind"], { readonly command: ShellCommand["kind"]; readonly mods: Mods } | null>> = { home: null, tendy: null, settings: { command: "settings", mods: "⌘" }, archive: null, health: null, kit: { command: "kit", mods: "none" }, terminal: null }

export function OpenPress({ word, glyph, page }: PropsOf<typeof Open>) {
  const subject: Subject = { kind: page }
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => {
        const command = OPENED_BY[page]
        return (
          <PressButton look="ghost" glyph={glyph} word={word} aria-current={live.inView.kind === "page" && live.inView.page === page ? "page" : undefined} onPress={() => void live.act({ kind: "open", subject })}>
            {command === null ? null : <KeyHint command={command.command} mods={command.mods} />}
          </PressButton>
        )
      }}
    </Reading>
  )
}

export const DrawnOpen = drawn(Open, ({ props }) => <OpenPress {...props} />)
