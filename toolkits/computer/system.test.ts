import { describe, expect, test } from "bun:test";
import { FAKE_START, fakeWorld } from "../../packages/world/src/fake";
import { appNamed } from "./fixtures";
import { systemOf } from "./system";

const { world } = fakeWorld(FAKE_START);
const linux = systemOf(world, "x11");
const notes = {
  ...appNamed("Notes"),
  bundle: "harbour-notes",
  team: "Debian",
  developer: "harbour-notes",
};

describe("computer use on a Linux desktop", () => {
  test("the card names a package an administrator installed, never a developer, and says what that cannot rule out", () => {
    const { context, from } = linux.origin(notes, "harbour-notes");
    expect(from).toBe("Debian package harbour-notes");
    expect(context).toContain("an administrator installed on this computer");
    expect(context).toContain("could still have put its own code into it");
    expect(`${context} ${from}`).not.toContain("developer");
  });

  test("an app that can never be allowed says why, in the helper's words", () => {
    const flatpak = { ...notes, team: "", why: "It is a Flatpak." };
    expect(linux.unknown(flatpak, '"Notes"')).toContain("It is a Flatpak.");
  });

  test("the driver is told to add no keyboard of its own, and the apps it opens do not hear of that", () => {
    expect(linux.driver.env).toContainEqual(["XDG_SESSION_DESKTOP", "KDE"]);
    expect(linux.opens("'/usr/bin/notes'")).toEqual({
      launch_path: "env -u XDG_SESSION_DESKTOP '/usr/bin/notes'",
    });
  });

  test("no key goes through the driver", () => {
    const at = { x: 1, y: 2 };
    const input = { pid: 70, window_id: 7, text: "a", key: "a", keys: ["a"] };
    for (const tool of ["type_text", "press_key", "hotkey"])
      expect(linux.first(tool, input, at, notes)?.action).toBe("keys");
    expect(linux.first("click", input, at, notes)).toBeNull();
  });

  test("the helper hears of a value with several lines, since the driver calls a line and a text area alike", () => {
    const at = { x: 1, y: 2 };
    for (const [value, lines] of [
      ["oat milk", false],
      ["oat milk\nand rye", true],
    ] as const)
      expect(
        linux.first("set_value", { pid: 70, window_id: 7, value }, at, notes),
      ).toMatchObject({ action: "field", lines });
    expect(linux.judgesLines).toBe(true);
    expect(systemOf(world, null).judgesLines).toBe(false);
  });

  test("an answer that never came is not taken for one that was sent", () => {
    expect(linux.heard(null)).toMatchObject({ kind: "refused" });
    expect(linux.heard({ sent: true, words: "Typed." })).toMatchObject({
      kind: "told",
    });
    expect(linux.heard({ goes: true })).toBeNull();
  });

  test("text counts as taken only when the helper read it back from the field", () => {
    for (const verified of [true, false])
      expect(
        linux.heard({ sent: true, verified, words: "Typed." }),
      ).toMatchObject({ facts: { verified } });
    expect(linux.heard({ sent: true, words: "Typed." })).toMatchObject({
      facts: { verified: false },
    });
  });
});
