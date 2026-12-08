import { Open } from "../../../../../../packages/kit/src/parts/open/open"
import type { Subject } from "../../../../../../packages/protocol/src/index"
import { GlyphPress } from "../../../composer/glyph-press"
import { printedFor, type Mods, type ShellCommand } from "../../../shell/keys"
import { KeyHint } from "../../../shell/key-hint"
import { NO_LIVE_DATA, Reading } from "../../live"
import { drawn, type PropsOf } from "../drawing"
import { PressButton, usePressShape } from "../press/press"

const NOTHING = { words: NO_LIVE_DATA }

const OPENED_BY: Readonly<Record<Subject["kind"], { readonly command: ShellCommand["kind"]; readonly mods: Mods } | null>> = { home: null, tendy: null, settings: { command: "settings", mods: "⌘" }, archive: null, health: null, kit: { command: "kit", mods: "none" }, terminal: null }

export function OpenPress({ word, glyph, page }: PropsOf<typeof Open>) {
  const subject: Subject = { kind: page }
  const shape = usePressShape()
  return (
    <Reading find={(live) => live} missing={NOTHING}>
      {(live) => {
        const command = OPENED_BY[page]
        const current = live.inView.kind === "page" && live.inView.page === page
        const open = (): void => void live.act({ kind: "open", subject })
        if (shape === "glyph") return <GlyphPress glyph={glyph} words={word} hint={command === null ? null : printedFor(command.command, command.mods)} look="square" current={current} disabled={false} onPress={open} />
        return (
          <PressButton look="ghost" glyph={glyph} word={word} aria-current={current ? "page" : undefined} onPress={open}>
            {command === null ? null : <KeyHint command={command.command} mods={command.mods} />}
          </PressButton>
        )
      }}
    </Reading>
  )
}

export const DrawnOpen = drawn(Open, ({ props }) => <OpenPress {...props} />)
