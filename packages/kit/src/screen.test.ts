import { describe, expect, test } from "bun:test"

import { companionOf, PHONE_MAX_WIDTH_PX, screenKindOf, TABLET_MAX_WIDTH_PX, canSplitAt } from "./screen"

describe("the screen's width rules (h7, ledger 178)", () => {
  test("the kind a width falls in: phone under 700, tablet to 1099, desktop from 1100", () => {
    expect(screenKindOf(390)).toBe("phone")
    expect(screenKindOf(PHONE_MAX_WIDTH_PX)).toBe("phone")
    expect(screenKindOf(PHONE_MAX_WIDTH_PX + 1)).toBe("tablet")
    expect(screenKindOf(820)).toBe("tablet")
    expect(screenKindOf(TABLET_MAX_WIDTH_PX)).toBe("tablet")
    expect(screenKindOf(TABLET_MAX_WIDTH_PX + 1)).toBe("desktop")
    expect(screenKindOf(1440)).toBe("desktop")
  })

  test("the board companion a frame calls for: the phone by width, the tablet by its turn", () => {
    expect(companionOf({ width: 390, height: 844 })).toBe("phone")
    expect(companionOf({ width: PHONE_MAX_WIDTH_PX, height: 400 })).toBe("phone")
    expect(companionOf({ width: 820, height: 1180 })).toBe("tablet-portrait")
    expect(companionOf({ width: 1180, height: 820 })).toBe("tablet")
    /* Square: landscape's palette. */
    expect(companionOf({ width: 900, height: 900 })).toBe("tablet")
  })

  test("two readable panes fit a wide tablet but not a phone or narrow tablet", () => {
    expect(canSplitAt(390)).toBe(false)
    expect(canSplitAt(834)).toBe(false)
    expect(canSplitAt(1024)).toBe(true)
    expect(canSplitAt(1440)).toBe(true)
  })
})
