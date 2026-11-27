import { describe, expect, test } from "bun:test"

import { keysOf, keysRefusal, OVERLAY_KEYS_DEFAULT, overlayOnRefusal, pressedKeys, spelledKeys } from "./overlay"

describe("the overlay's key combination", () => {
  test("the default is Control, Option and Space, and reads back as itself", () => {
    expect([OVERLAY_KEYS_DEFAULT, keysOf(OVERLAY_KEYS_DEFAULT), keysRefusal(OVERLAY_KEYS_DEFAULT)]).toEqual(["Control+Option+Space", { modifiers: ["Control", "Option"], key: "Space" }, null])
  })

  test("modifiers are spelled in one order whatever order they were pressed in", () => {
    expect(spelledKeys({ modifiers: ["Command", "Shift", "Control"], key: "KeyK" })).toBe("Control+Shift+Command+KeyK")
  })

  test("a combination needs a modifier, one key the shortcut reader knows, and each modifier once", () => {
    const refused = ["Space", "Control+Option", "Control+Option+Hyper", "Control+Control+Space", "Option+Space+KeyA", "Control+Option+Fn", "", 7, null].map((value) => keysRefusal(value))
    expect(refused.every((why) => why !== null)).toBe(true)
    expect(["Command+KeyA", "Shift+F5", "Option+Digit3", "Control+ArrowLeft", "Control+Shift+Slash"].map((value) => keysRefusal(value))).toEqual([null, null, null, null, null])
  })

  test("a key press reads as a combination only once a key that is not a modifier is down with at least one modifier", () => {
    const down = (code: string, held: { control?: boolean; option?: boolean; shift?: boolean; command?: boolean }) => pressedKeys({ code, ctrlKey: held.control === true, altKey: held.option === true, shiftKey: held.shift === true, metaKey: held.command === true })
    expect([
      down("Space", { control: true, option: true }),
      down("KeyK", { command: true, shift: true }),
      down("ShiftLeft", { shift: true }),
      down("KeyK", {}),
      down("IntlBackslash", { control: true }),
    ]).toEqual([{ modifiers: ["Control", "Option"], key: "Space" }, { modifiers: ["Shift", "Command"], key: "KeyK" }, null, null, null])
  })
})

describe("the overlay's switch", () => {
  test("it is on or off and nothing else", () => {
    expect([overlayOnRefusal("on"), overlayOnRefusal("off"), overlayOnRefusal("yes") !== null, overlayOnRefusal(true) !== null]).toEqual([null, null, true, true])
  })
})
