import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import {
  keysOf,
  keysRefusal,
  lookAsked,
  OVERLAY_KEYS_DEFAULT,
  overlayOnRefusal,
  pressedKeys,
  spelledKeys,
} from "./overlay";

test("a look that names no app, as Home on an older linked machine sends it, reads as one at what it may see already", () => {
  expect([
    decodeWith(lookAsked, {}),
    decodeWith(lookAsked, { app: "Safari" }),
    (lookAsked.schema as { readonly required: readonly string[] }).required,
  ]).toEqual([
    { kind: "decoded", value: { app: null } },
    { kind: "decoded", value: { app: "Safari" } },
    ["app"],
  ]);
});

describe("the overlay's key combination", () => {
  test("the default is Control, Option and Space, and its spelling reads back as itself and is taken", () => {
    const spelled = spelledKeys(OVERLAY_KEYS_DEFAULT);
    expect([spelled, keysOf(spelled), keysRefusal(spelled)]).toEqual([
      "Control+Option+Space",
      OVERLAY_KEYS_DEFAULT,
      null,
    ]);
  });

  test("the Mac's own combinations are refused, each saying whole why, while others with the same keys are taken", () => {
    expect(
      [
        "Command+KeyQ",
        "Command+Tab",
        "Command+Space",
        "Command+KeyW",
        "Shift+Command+Digit4",
      ].map((value) => keysRefusal(value)),
    ).toEqual([
      "Command+KeyQ is the Mac's own, so Tend will not take it from every app: pick a combination with another modifier or key",
      "Command+Tab is the Mac's own, so Tend will not take it from every app: pick a combination with another modifier or key",
      "Command+Space is the Mac's own, so Tend will not take it from every app: pick a combination with another modifier or key",
      "Command+KeyW is the Mac's own, so Tend will not take it from every app: pick a combination with another modifier or key",
      "Shift+Command+Digit4 is the Mac's own, so Tend will not take it from every app: pick a combination with another modifier or key",
    ]);
    expect(
      ["Option+Command+KeyW", "Control+Shift+Space"].map((value) =>
        keysRefusal(value),
      ),
    ).toEqual([null, null]);
  });

  test("modifiers are spelled in one order whatever order they were pressed in", () => {
    expect(
      spelledKeys({ modifiers: ["Command", "Shift", "Control"], key: "KeyK" }),
    ).toBe("Control+Shift+Command+KeyK");
  });

  test("a combination needs a modifier, one key the shortcut reader knows, and each modifier once", () => {
    const refused = [
      "Space",
      "Control+Option",
      "Control+Option+Hyper",
      "Control+Control+Space",
      "Option+Space+KeyA",
      "Control+Option+Fn",
      "",
      7,
      null,
    ].map((value) => keysRefusal(value));
    expect(refused.every((why) => why !== null)).toBe(true);
    expect(
      [
        "Command+KeyA",
        "Shift+F5",
        "Option+Digit3",
        "Control+Option+ArrowLeft",
        "Control+Shift+Slash",
      ].map((value) => keysRefusal(value)),
    ).toEqual([null, null, null, null, null]);
  });

  test("a key press reads as a combination only once a key that is not a modifier is down with at least one modifier", () => {
    const down = (
      code: string,
      held: {
        control?: boolean;
        option?: boolean;
        shift?: boolean;
        command?: boolean;
      },
    ) =>
      pressedKeys({
        code,
        ctrlKey: held.control === true,
        altKey: held.option === true,
        shiftKey: held.shift === true,
        metaKey: held.command === true,
      });
    expect([
      down("Space", { control: true, option: true }),
      down("KeyK", { command: true, shift: true }),
      down("ShiftLeft", { shift: true }),
      down("KeyK", {}),
      down("IntlBackslash", { control: true }),
    ]).toEqual([
      { modifiers: ["Control", "Option"], key: "Space" },
      { modifiers: ["Shift", "Command"], key: "KeyK" },
      null,
      null,
      null,
    ]);
  });
});

describe("the overlay's switch", () => {
  test("it is on or off and nothing else", () => {
    expect([
      overlayOnRefusal("on"),
      overlayOnRefusal("off"),
      overlayOnRefusal("yes") !== null,
      overlayOnRefusal(true) !== null,
    ]).toEqual([null, null, true, true]);
  });
});
