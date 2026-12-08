import { useSyncExternalStore } from "react"

import { GlyphPress } from "../composer/glyph-press"
import { PressButton, usePressShape } from "../descriptions/parts/press/press"
import type { Appearances, Face } from "../settings/appearance"

const OTHER: Readonly<Record<Face, Face>> = { light: "dark", dark: "light" }

const WORD: Readonly<Record<Face, string>> = { light: "Light", dark: "Dark" }

const GLYPH = { light: "sun", dark: "moon" } as const

export function ThemePress({ appearance, onRefused }: { readonly appearance: Appearances; readonly onRefused: (why: string) => void }) {
  const face = useSyncExternalStore(appearance.watch, appearance.face)
  const shape = usePressShape()
  const other = OTHER[face]
  const choose = () =>
    void appearance.choose(other).then((why) => {
      if (why !== null) onRefused(why)
    })
  if (shape === "glyph") return <GlyphPress glyph={GLYPH[other]} words={WORD[other]} hint={null} look="square" current={false} disabled={false} onPress={choose} />
  return <PressButton look="ghost" glyph={GLYPH[other]} word={WORD[other]} onPress={choose} />
}
