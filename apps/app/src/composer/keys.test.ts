import { describe, expect, test } from "bun:test";

import { COMPOSER_KEYS } from "../shell/keys";
import {
  composerCommandOf,
  composerShortcutOf,
  type ComposerFacts,
  type ComposerKeyFacts,
  returnKeyOn,
  sendNowKey,
} from "./keys";

const key = (
  key: string,
  mods: Partial<{
    meta: boolean;
    shift: boolean;
    alt: boolean;
    ctrl: boolean;
  }> = {},
): ComposerKeyFacts => ({
  key,
  metaKey: mods.meta ?? false,
  ctrlKey: mods.ctrl ?? false,
  shiftKey: mods.shift ?? false,
  altKey: mods.alt ?? false,
  composing: false,
});

const facts = (
  running: boolean,
  draft: string,
  more: Partial<ComposerFacts> = {},
): ComposerFacts => ({
  returnKey: "send",
  running,
  draft,
  caretAtStart: false,
  caretAtEnd: false,
  selected: false,
  menuOpen: false,
  ...more,
});

describe("the composer's keys", () => {
  test("Enter sends, ⇧Enter is the line break, ⌘Enter is a follow-up only while a run is live", () => {
    expect(
      composerCommandOf("other", key("Enter"), facts(false, "hi")),
    ).toEqual({ kind: "send" });
    expect(composerCommandOf("other", key("Enter"), facts(true, "hi"))).toEqual(
      { kind: "send" },
    );
    expect(
      composerCommandOf(
        "other",
        key("Enter", { shift: true }),
        facts(true, "hi"),
      ),
    ).toBeNull();
    expect(
      composerCommandOf(
        "other",
        key("Enter", { meta: true }),
        facts(true, "hi"),
      ),
    ).toEqual({ kind: "follow-up" });
    expect(
      composerCommandOf(
        "other",
        key("Enter", { ctrl: true }),
        facts(true, "hi"),
      ),
    ).toEqual({ kind: "follow-up" });
    expect(
      composerCommandOf(
        "other",
        key("Enter", { meta: true }),
        facts(false, "hi"),
      ),
    ).toEqual({ kind: "send" });
  });

  test("under a finger the return key starts a new line and sends nothing, while ⌘Enter from a keyboard still sends", () => {
    const touch = (running: boolean) =>
      facts(running, "hi", { returnKey: returnKeyOn(true) });
    expect([
      returnKeyOn(true),
      returnKeyOn(false),
      composerCommandOf("other", key("Enter"), touch(false)),
      composerCommandOf("other", key("Enter"), touch(true)),
      composerCommandOf("other", key("Enter", { ctrl: true }), touch(false)),
      composerCommandOf("other", key("Enter", { ctrl: true }), touch(true)),
    ]).toEqual([
      "enter",
      "send",
      null,
      null,
      { kind: "send" },
      { kind: "follow-up" },
    ]);
  });

  test("the key that sends now is the one the table answers with send, and none under a finger while a run is live", () => {
    expect([
      sendNowKey({ returnKey: "send", running: false }),
      sendNowKey({ returnKey: "send", running: true }),
      sendNowKey({ returnKey: "enter", running: false }),
      sendNowKey({ returnKey: "enter", running: true }),
    ]).toEqual(["send", "send", "follow-up", null]);
  });

  test("Tab queues the draft only while a run is live and no menu is open; idle it is ordinary traversal", () => {
    expect(
      composerCommandOf("other", key("Tab"), facts(true, "later")),
    ).toEqual({ kind: "queue" });
    expect(
      composerCommandOf("other", key("Tab"), facts(true, "  ")),
    ).toBeNull();
    expect(
      composerCommandOf("other", key("Tab"), facts(false, "later")),
    ).toBeNull();
    expect(
      composerCommandOf(
        "other",
        key("Tab"),
        facts(true, "later", { menuOpen: true }),
      ),
    ).toBeNull();
    expect(
      composerCommandOf(
        "other",
        key("Tab", { shift: true }),
        facts(true, "later"),
      ),
    ).toBeNull();
  });

  test("⌥↑ / ⌥↓ step the effort level; ⌘S stashes; Esc aborts a live run and nothing else", () => {
    expect(
      composerCommandOf(
        "other",
        key("ArrowUp", { alt: true }),
        facts(false, ""),
      ),
    ).toEqual({ kind: "effort", delta: 1 });
    expect(
      composerCommandOf(
        "other",
        key("ArrowDown", { alt: true }),
        facts(false, ""),
      ),
    ).toEqual({ kind: "effort", delta: -1 });
    expect(
      composerCommandOf(
        "other",
        key("ArrowUp", { alt: true, shift: true }),
        facts(false, ""),
      ),
    ).toBeNull();
    expect(
      composerCommandOf(
        "other",
        key("s", { meta: true }),
        facts(false, "park"),
      ),
    ).toEqual({ kind: "stash" });
    expect(
      composerCommandOf(
        "other",
        key("s", { meta: true, shift: true }),
        facts(false, "park"),
      ),
    ).toBeNull();
    expect(composerCommandOf("other", key("Escape"), facts(true, ""))).toEqual({
      kind: "abort",
    });
    expect(
      composerCommandOf("other", key("Escape"), facts(false, "")),
    ).toBeNull();
  });

  test("↑ / ↓ walk the history only from the draft's very start / end", () => {
    expect(
      composerCommandOf(
        "other",
        key("ArrowUp"),
        facts(false, "", { caretAtStart: true }),
      ),
    ).toEqual({ kind: "history", delta: -1 });
    expect(
      composerCommandOf(
        "other",
        key("ArrowDown"),
        facts(true, "", { caretAtEnd: true }),
      ),
    ).toEqual({ kind: "history", delta: 1 });
    expect(
      composerCommandOf(
        "other",
        key("ArrowUp"),
        facts(false, "a\nb", { caretAtStart: false }),
      ),
    ).toBeNull();
    expect(
      composerCommandOf(
        "other",
        key("ArrowDown"),
        facts(false, "a\nb", { caretAtEnd: false }),
      ),
    ).toBeNull();
    expect(
      composerCommandOf(
        "other",
        key("ArrowUp"),
        facts(false, "a", { caretAtEnd: true }),
      ),
    ).toBeNull();
    expect(
      composerCommandOf(
        "other",
        key("ArrowUp", { shift: true }),
        facts(false, "", { caretAtStart: true }),
      ),
    ).toBeNull();
    expect(
      composerCommandOf(
        "other",
        key("ArrowUp", { meta: true }),
        facts(false, "", { caretAtStart: true }),
      ),
    ).toBeNull();
  });

  test("⌘B, ⌘I, ⌘E and ⌘K mark only a selection, and with none they are left to the shell's own keys", () => {
    const marks = (selected: boolean) =>
      ["b", "i", "e", "k"].map((pressed) =>
        composerCommandOf(
          "other",
          key(pressed, { meta: true }),
          facts(false, "jam", { selected }),
        ),
      );
    expect([marks(true), marks(false)]).toEqual([
      [
        { kind: "mark", mark: "bold" },
        { kind: "mark", mark: "italic" },
        { kind: "mark", mark: "code" },
        { kind: "mark", mark: "link" },
      ],
      [null, null, null, null],
    ]);
  });

  test("a key mid-composition is never a verb", () => {
    expect(
      composerCommandOf(
        "other",
        { ...key("Enter"), composing: true },
        facts(false, "日本"),
      ),
    ).toBeNull();
  });

  test("every composer key in the one table is answered by the key it prints, and no two of them share a key", () => {
    const pressOf = (mods: string, pressed: string) =>
      key(pressed, {
        meta: mods === "⌘" || mods === "⌘⇧",
        shift: mods === "⌘⇧",
        alt: mods === "⌥",
      });
    for (const shortcut of COMPOSER_KEYS) {
      for (const pressed of shortcut.keys.keys)
        expect(
          composerShortcutOf("other", pressOf(shortcut.keys.mods, pressed)),
        ).toBe(shortcut);
    }
    const chords = COMPOSER_KEYS.flatMap((each) =>
      each.keys.keys.map((pressed) => `${each.keys.mods}+${pressed}`),
    );
    expect(new Set(chords).size).toBe(chords.length);
  });
});

describe("the composer's ⌘ keys on each platform", () => {
  test("on a Mac ⌃↵ and ⌃S are left to the box, and ⌘↵ and ⌘S still act; where the platform has no ⌘, Ctrl acts as ⌘ does", () => {
    const named = (
      platform: "mac" | "other",
      mods: Partial<{ meta: boolean; ctrl: boolean }>,
    ) =>
      ["Enter", "s"].map(
        (pressed) =>
          composerShortcutOf(platform, key(pressed, mods))?.words ?? null,
      );
    expect([
      named("mac", { ctrl: true }),
      named("mac", { meta: true }),
      named("other", { ctrl: true }),
    ]).toEqual([
      [null, null],
      ["Send after the run", "Stash the draft, or bring the latest back"],
      ["Send after the run", "Stash the draft, or bring the latest back"],
    ]);
  });
});
