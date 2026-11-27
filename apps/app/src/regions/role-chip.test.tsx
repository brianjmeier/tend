import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import type { Palette } from "../../../../packages/view/src/index"
import { RoleChip } from "./role-chip"

afterEach(cleanup)

const PALETTES: readonly Palette[] = ["role-1", "role-2", "role-3", "role-4", "role-5", "role-6", "home"]

const SCARF: Readonly<Record<Palette, string>> = { "role-1": "role-1-mark", "role-2": "role-2-mark", "role-3": "role-3-mark", "role-4": "role-4-mark", "role-5": "role-5-mark", "role-6": "role-6-scarf", home: "home-mark" }

test("a role chip is filled with its role's wash in its role's words, through classes the sheet keeps, with a dot in the scarf's colour", () => {
  const seen = PALETTES.map((palette) => {
    const { container } = render(<RoleChip role="Builder" palette={palette} />)
    const chip = container.querySelector("[data-role-chip]") as HTMLElement
    const dot = chip.querySelector("[data-scarf]")
    const looks = { filled: chip.className.includes(`bg-${palette}-wash`), words: chip.className.includes(`text-${palette}-text`), inline: chip.getAttribute("style"), dot: dot?.className.includes(`bg-${SCARF[palette]}`) ?? false, said: chip.textContent }
    cleanup()
    return looks
  })
  expect(seen).toEqual(PALETTES.map(() => ({ filled: true, words: true, inline: null, dot: true, said: "Builder" })))
})
