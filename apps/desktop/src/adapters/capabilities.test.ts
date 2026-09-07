/**
 * The desktop appearance port under a fake shell: the one native call it
 * makes is answered by hand, so what is under test is the translation —
 * which theme the shell is told for each saved preference.
 */

import { describe, expect, test } from "bun:test"

import type { TendAppearance } from "../../../../packages/renderer/src/platform/appearance"
import { createTauriNativeAppearancePort } from "./capabilities"

describe("createTauriNativeAppearancePort", () => {
  test("an explicit face pins the shell's theme and System hands it back to the OS", async () => {
    const themes: Array<TendAppearance | null> = []
    const port = createTauriNativeAppearancePort({
      setTheme: async (theme) => {
        themes.push(theme)
      },
    })

    await port.apply("dark")
    await port.apply("system")
    await port.apply("light")

    expect(themes).toEqual(["dark", null, "light"])
  })
})
