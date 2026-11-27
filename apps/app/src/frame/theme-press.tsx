import { useSyncExternalStore } from "react"

import { PressButton } from "../descriptions/parts/press/press"
import { useGround } from "../descriptions/ground"
import type { Appearances, Face } from "../settings/appearance"

const OTHER: Readonly<Record<Face, Face>> = { light: "dark", dark: "light" }

const WORD: Readonly<Record<Face, string>> = { light: "Light", dark: "Dark" }

const GLYPH = { light: "sun", dark: "moon" } as const

export function ThemePress({ appearance, onRefused }: { readonly appearance: Appearances; readonly onRefused: (why: string) => void }) {
  const face = useSyncExternalStore(appearance.watch, appearance.face)
  const chrome = useGround() === "chrome"
  const other = OTHER[face]
  const choose = () =>
    void appearance.choose(other).then((why) => {
      if (why !== null) onRefused(why)
    })
  return <PressButton look={chrome ? "chrome-quiet" : "ghost"} glyph={GLYPH[other]} word={WORD[other]} onPress={choose} />
}
