import "../../test-support/dom";

import { describe, expect, test } from "bun:test";

import {
  COMPOSER_KEYS,
  escapesOwnedSurface,
  heldBack,
  KEY_ROWS,
  ownsLetters,
  platformOf,
  printedFor,
  printedForBox,
  shellCommandOf,
  shortcutOf,
  SHORTCUTS,
  writesText,
  type KeyFacts,
  type ShellCommand,
  type Where,
} from "./keys";

const press = (key: string, mods: Partial<KeyFacts> = {}): KeyFacts => ({
  key,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  repeat: false,
  ...mods,
});
const cmd = (key: string, mods: Partial<KeyFacts> = {}) =>
  press(key, { metaKey: true, ...mods });

const PAGE: Where = {
  letters: "page",
  owner: "page",
  row: false,
  garden: false,
  opens: false,
};
const TEXT: Where = {
  letters: "field",
  owner: "page",
  row: false,
  garden: false,
  opens: false,
};
const ROW: Where = {
  letters: "page",
  owner: "page",
  row: true,
  garden: false,
  opens: false,
};
const DIALOG: Where = {
  letters: "field",
  owner: "dialog",
  row: false,
  garden: false,
  opens: false,
};
const PALETTE: Where = {
  letters: "field",
  owner: "palette",
  row: false,
  garden: false,
  opens: false,
};

describe("the shell's keys", () => {
  test("⌘ chords map to their verbs, and Ctrl stands for ⌘", () => {
    expect(shellCommandOf("other", cmd("k"), PAGE)).toEqual({
      kind: "palette",
    });
    expect([
      shellCommandOf("other", cmd("f"), PAGE),
      shellCommandOf("other", cmd("f"), TEXT),
      shellCommandOf("other", cmd("f"), DIALOG),
    ]).toEqual([{ kind: "find" }, { kind: "find" }, null]);
    expect(shellCommandOf("other", cmd("b"), PAGE)).toEqual({
      kind: "sidebar",
    });
    expect(shellCommandOf("other", cmd("\\"), PAGE)).toEqual({
      kind: "split",
      edge: "right",
    });
    expect(
      shellCommandOf("other", cmd("\\", { shiftKey: true }), PAGE),
    ).toEqual({ kind: "split", edge: "bottom" });
    expect(shellCommandOf("other", cmd("|", { shiftKey: true }), PAGE)).toEqual(
      { kind: "split", edge: "bottom" },
    );
    expect(shellCommandOf("other", cmd("w"), PAGE)).toEqual({
      kind: "close-tab",
    });
    expect(shellCommandOf("other", cmd("e"), PAGE)).toEqual({
      kind: "archive",
    });
    expect(shellCommandOf("other", cmd("3"), PAGE)).toEqual({
      kind: "focus-pane",
      index: 2,
    });
    expect(shellCommandOf("other", cmd("9"), PAGE)).toEqual({
      kind: "focus-pane",
      index: 8,
    });
    expect(shellCommandOf("other", cmd("]", { shiftKey: true }), PAGE)).toEqual(
      { kind: "tab", delta: 1 },
    );
    expect(shellCommandOf("other", cmd("}", { shiftKey: true }), PAGE)).toEqual(
      { kind: "tab", delta: 1 },
    );
    expect(shellCommandOf("other", cmd("[", { shiftKey: true }), PAGE)).toEqual(
      { kind: "tab", delta: -1 },
    );
    expect(shellCommandOf("other", cmd("["), PAGE)).toEqual({
      kind: "history",
      delta: -1,
    });
    expect(shellCommandOf("other", cmd("]"), PAGE)).toEqual({
      kind: "history",
      delta: 1,
    });
    expect(
      shellCommandOf("other", press("w", { ctrlKey: true }), PAGE),
    ).toEqual({ kind: "close-tab" });
  });

  test("⌘ chords work from a text box, but not from inside a dialog", () => {
    expect(shellCommandOf("other", cmd("w"), TEXT)).toEqual({
      kind: "close-tab",
    });
    expect(shellCommandOf("other", cmd("\\"), TEXT)).toEqual({
      kind: "split",
      edge: "right",
    });
    expect(shellCommandOf("other", cmd("w"), DIALOG)).toBeNull();
    expect(shellCommandOf("other", cmd("b"), DIALOG)).toBeNull();
    expect(shellCommandOf("other", cmd("w"), PALETTE)).toBeNull();
  });

  test("⌘N starts a Tendy, from a text box too, but not from inside a dialog; ⌥N is no chord", () => {
    expect([
      shellCommandOf("other", cmd("n"), PAGE),
      shellCommandOf("other", cmd("n"), TEXT),
      shellCommandOf("other", cmd("N"), TEXT),
    ]).toEqual([
      { kind: "start", noGarden: "home" },
      { kind: "start", noGarden: "home" },
      { kind: "start", noGarden: "home" },
    ]);
    expect([
      shellCommandOf("other", cmd("n"), DIALOG),
      shellCommandOf("other", press("n", { altKey: true }), PAGE),
    ]).toEqual([null, null]);
  });

  test("⌘T shows Home in a tab, from a text box too, but not from inside a dialog; ⌥T is no chord", () => {
    expect([
      shellCommandOf("other", cmd("t"), PAGE),
      shellCommandOf("other", cmd("t"), TEXT),
      KEY_ROWS.find((row) => row.keys.printed === "⌘T")?.words,
    ]).toEqual([
      { kind: "new-tab" },
      { kind: "new-tab" },
      "Show Home in a tab",
    ]);
    expect([
      shellCommandOf("other", cmd("t"), DIALOG),
      shellCommandOf("other", press("t", { altKey: true }), PAGE),
    ]).toEqual([null, null]);
  });

  test("⌘K answers from the palette, to close it, but not while another dialog owns the keys", () => {
    expect(shellCommandOf("other", cmd("k"), PALETTE)).toEqual({
      kind: "palette",
    });
    expect(shellCommandOf("other", cmd("k"), DIALOG)).toBeNull();
  });

  test("⌘, opens Settings and ⌘⇧R reloads, from anywhere, a dialog too; bare , and ⌘R do nothing", () => {
    expect(shellCommandOf("other", cmd(","), DIALOG)).toEqual({
      kind: "settings",
    });
    expect(
      shellCommandOf("other", cmd("r", { shiftKey: true }), DIALOG),
    ).toEqual({ kind: "reload" });
    expect(shellCommandOf("other", cmd("R", { shiftKey: true }), PAGE)).toEqual(
      { kind: "reload" },
    );
    expect(shellCommandOf("other", press(","), PAGE)).toBeNull();
    expect(shellCommandOf("other", cmd("r"), PAGE)).toBeNull();
    expect(
      shellCommandOf("other", cmd(",", { shiftKey: true }), PAGE),
    ).toBeNull();
  });

  test("only ⌘, and ⌘⇧R escape a surface that owns its keys", () => {
    const escaping = SHORTCUTS.filter(escapesOwnedSurface).map(
      (each) => each.keys.printed,
    );
    expect(escaping).toEqual(["⌘,", "⌘⇧R"]);
  });

  test("bare R renames, only outside a text box or an ask, and never shifted", () => {
    expect(shellCommandOf("other", press("r"), PAGE)).toEqual({
      kind: "rename",
    });
    expect(shellCommandOf("other", press("R"), PAGE)).toEqual({
      kind: "rename",
    });
    expect(shellCommandOf("other", press("r"), TEXT)).toBeNull();
    expect(
      shellCommandOf("other", press("R", { shiftKey: true }), PAGE),
    ).toBeNull();
    expect(shellCommandOf("other", press("r"), DIALOG)).toBeNull();
  });

  test("⌫ / ⌦ archive and ⌘↵ opens beside only while a row holds focus, never from a field; ⌘E stays ⌘E", () => {
    expect(shellCommandOf("other", press("Backspace"), ROW)).toEqual({
      kind: "archive",
    });
    expect(shellCommandOf("other", press("Delete"), ROW)).toEqual({
      kind: "archive",
    });
    expect(shellCommandOf("other", press("Backspace"), PAGE)).toBeNull();
    expect(
      shellCommandOf("other", press("Backspace"), { ...ROW, letters: "field" }),
    ).toBeNull();
    expect(
      shellCommandOf("other", press("Backspace", { shiftKey: true }), ROW),
    ).toBeNull();
    expect(
      shellCommandOf("other", press("Backspace", { metaKey: true }), ROW),
    ).toBeNull();
    expect(shellCommandOf("other", cmd("Enter"), ROW)).toEqual({
      kind: "beside",
    });
    expect(shellCommandOf("other", cmd("Enter"), PAGE)).toBeNull();
    expect(shellCommandOf("other", cmd("e"), ROW)).toEqual({ kind: "archive" });
  });

  test("a held key repeats only stepping tabs and history", () => {
    expect(
      shellCommandOf("other", cmd("k", { repeat: true }), PAGE),
    ).toBeNull();
    expect(
      shellCommandOf("other", cmd("w", { repeat: true }), PAGE),
    ).toBeNull();
    expect(
      shellCommandOf("other", cmd("]", { shiftKey: true, repeat: true }), PAGE),
    ).toEqual({ kind: "tab", delta: 1 });
    expect(shellCommandOf("other", cmd("[", { repeat: true }), PAGE)).toEqual({
      kind: "history",
      delta: -1,
    });
  });

  test("nothing else is a chord: ⌥ with anything, ⌘0, ⌘Z, a bare letter that is not R", () => {
    expect(shellCommandOf("other", cmd("z"), PAGE)).toBeNull();
    expect(
      shellCommandOf("other", cmd("k", { altKey: true }), PAGE),
    ).toBeNull();
    expect(
      shellCommandOf("other", cmd("k", { shiftKey: true }), PAGE),
    ).toBeNull();
    expect(
      shellCommandOf("other", press("ArrowLeft", { altKey: true }), PAGE),
    ).toBeNull();
    expect(shellCommandOf("other", press("x"), PAGE)).toBeNull();
    expect(shellCommandOf("other", press("b"), PAGE)).toBeNull();
    expect(shellCommandOf("other", cmd("0"), PAGE)).toBeNull();
  });

  test("every shell shortcut in the table is answered by the key it prints, and no two shell shortcuts share a key", () => {
    const shell = SHORTCUTS.filter((each) => !COMPOSER_KEYS.includes(each));
    const pressOf = (mods: string, key: string): KeyFacts =>
      press(key, { metaKey: mods !== "none", shiftKey: mods === "⌘⇧" });
    for (const shortcut of shell) {
      for (const key of shortcut.keys.keys)
        expect(shortcutOf("other", pressOf(shortcut.keys.mods, key))).toBe(
          shortcut,
        );
    }
    const chords = shell.flatMap((each) =>
      each.keys.keys.map((key) => `${each.keys.mods}+${key}`),
    );
    expect(new Set(chords).size).toBe(chords.length);
  });

  test("the composer's keys are in the one table but the shell never answers them: they belong to the box and the conversation", () => {
    expect(
      COMPOSER_KEYS.every(
        (each) => SHORTCUTS.includes(each) && each.group === "Composer",
      ),
    ).toBe(true);
    for (const where of [PAGE, TEXT, ROW]) {
      expect(
        [
          press("Enter"),
          cmd("s"),
          press("Tab"),
          press("ArrowUp"),
          press("ArrowUp", { altKey: true }),
          press("Escape"),
        ].map((key) => shellCommandOf("other", key, where)),
      ).toEqual([null, null, null, null, null, null]);
    }
    expect(shellCommandOf("other", cmd("Enter"), ROW)).toEqual({
      kind: "beside",
    });
  });

  test("in the garden's body the design's single keys act: talk on H, skip on S, start, the kit, the sidebar, the jump, along a tie, Tend on T, out, and the arrows; N does nothing", () => {
    const GARDEN: Where = {
      letters: "page",
      owner: "page",
      row: false,
      garden: true,
      opens: false,
    };
    expect(shellCommandOf("other", press("n"), GARDEN)).toBeNull();
    expect(
      ["h", "s", "c", "k", "[", "/", "l", "t", "Escape"].map((key) =>
        shellCommandOf("other", press(key), GARDEN),
      ),
    ).toEqual([
      { kind: "talk" },
      { kind: "skip" },
      { kind: "start", noGarden: "nothing" },
      { kind: "kit" },
      { kind: "sidebar" },
      { kind: "palette" },
      { kind: "along" },
      { kind: "next" },
      { kind: "out" },
    ]);
    expect(
      ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].map((key) =>
        shellCommandOf("other", press(key), GARDEN),
      ),
    ).toEqual([
      { kind: "move", direction: "left" },
      { kind: "move", direction: "up" },
      { kind: "move", direction: "right" },
      { kind: "move", direction: "down" },
    ]);
    expect(
      shellCommandOf("other", press("ArrowDown", { repeat: true }), GARDEN),
    ).toEqual({ kind: "move", direction: "down" });
    expect(shellCommandOf("other", press("Enter"), GARDEN)).toBeNull();
  });

  test("the single keys act only in the garden's body: never in a text box, a row of the tree, a dialog or anywhere else on the page", () => {
    const TYPING: Where = {
      letters: "field",
      owner: "page",
      row: false,
      garden: true,
      opens: false,
    };
    const HELD: Where = {
      letters: "page",
      owner: "dialog",
      row: false,
      garden: true,
      opens: false,
    };
    for (const where of [PAGE, TEXT, ROW, DIALOG, PALETTE, TYPING, HELD]) {
      expect(
        ["h", "c", "k", "[", "/", "l", "t", "Escape", "ArrowDown"].map((key) =>
          shellCommandOf("other", press(key), where),
        ),
      ).toEqual([null, null, null, null, null, null, null, null, null]);
    }
  });

  test("S skips wherever the focus is on the page but in a field, and never under a dialog", () => {
    const at = (letters: Where["letters"], owner: Where["owner"]): Where => ({
      letters,
      owner,
      row: false,
      garden: false,
      opens: false,
    });
    expect(
      [
        at("page", "page"),
        at("ask", "page"),
        at("field", "page"),
        at("page", "dialog"),
        at("page", "palette"),
      ].map((where) => shellCommandOf("other", press("s"), where)),
    ).toEqual([{ kind: "skip" }, { kind: "skip" }, null, null, null]);
  });

  test("from an ask T still goes on to what needs you, and no other single key of the garden acts", () => {
    const ASKED: Where = {
      letters: "ask",
      owner: "page",
      row: false,
      garden: true,
      opens: false,
    };
    expect(
      ["h", "c", "k", "[", "/", "l", "r", "Escape", "ArrowDown", "t"].map(
        (key) => shellCommandOf("other", press(key), ASKED),
      ),
    ).toEqual([...Array(9).fill(null), { kind: "next" }]);
    expect(
      shellCommandOf("other", press("t"), { ...ASKED, owner: "dialog" }),
    ).toBeNull();
  });

  test("Enter or Space opens a stop that is not a press itself, and Enter on a picked option answers", () => {
    const OPENS: Where = {
      letters: "page",
      owner: "page",
      row: false,
      garden: true,
      opens: true,
    };
    expect(shellCommandOf("other", press("Enter"), OPENS)).toEqual({
      kind: "open",
    });
    expect(shellCommandOf("other", press(" "), OPENS)).toEqual({
      kind: "open",
    });
    expect(
      shellCommandOf("other", press("Enter"), { ...OPENS, owner: "dialog" }),
    ).toBeNull();
  });

  test("Settings lists the garden's keys with the rest, commenting on what is selected among them under M", () => {
    const garden = KEY_ROWS.filter((row) => row.group === "Garden").map(
      (row) => `${row.keys.printed} ${row.words}`,
    );
    expect(garden).toEqual([
      "R Rename",
      "H Hey: say something to this garden's Tendy",
      "C New Tendy",
      "K The kit",
      "[ Hide or show the sidebar",
      "/ Jump to…",
      "L Along a tie",
      "T Tend",
      "S Skip for now: leave it waiting, and go to the next",
      "Esc Stop the run, put talk away, or step out",
      "← ↑ → ↓ Move between what is here",
      "↵ · Space Open what is focused",
      "M Comment on what is selected",
      "N Comment mode on or off",
      "⌘↵ Save a draft in the comment field or send checked comments from the board",
      "⌘-click Pick a card to send with your next message, or put it back",
      "⌘-drag Pick every card in the box you draw",
    ]);
  });

  test("an ask's cards own the bare letters like a field does; a text area writes text, a button does not", () => {
    const ask = document.createElement("div");
    ask.dataset.ask = "r1";
    const card = document.createElement("button");
    ask.append(card);
    const plain = document.createElement("button");
    const box = document.createElement("textarea");
    document.body.append(ask, plain, box);
    expect(ownsLetters(card)).toBe(true);
    expect(ownsLetters(plain)).toBe(false);
    expect(ownsLetters(box)).toBe(true);
    expect(ownsLetters(null)).toBe(false);
    expect(writesText(box)).toBe(true);
    expect(writesText(plain)).toBe(false);
    ask.remove();
    plain.remove();
    box.remove();
  });
});

test("a box command's key is found by the command's name in the keys table, whatever its row", () => {
  expect([
    printedForBox("send"),
    printedForBox("follow-up"),
    printedForBox("queue"),
    printedForBox("stash"),
    printedForBox("abort"),
  ]).toEqual(["↵", "⌘↵", "Tab", "⌘S", "Esc"]);
});

test("a press names its own chord, whatever the rows' order: New Tendy's press says ⌘N and the garden's says C; a chord two rows or none answer is no press's key", () => {
  expect([
    printedFor("start", "⌘"),
    printedFor("start", "none"),
    printedFor("palette", "⌘"),
    printedFor("palette", "none"),
  ]).toEqual(["⌘N", "C", "⌘K", "/"]);
  expect(() => printedFor("history", "⌘")).toThrow();
  expect(() => printedFor("start", "⌥")).toThrow();
});

test("a step names its own chord: Back says ⌘[ and Forward ⌘]", () => {
  expect([
    printedFor({ kind: "history", delta: -1 }, "⌘"),
    printedFor({ kind: "history", delta: 1 }, "⌘"),
  ]).toEqual(["⌘[", "⌘]"]);
});

describe("a chord printed ⌘ on each platform", () => {
  const FIELD_KEYS = ["n", "t", "b", "k", "w"];
  const ACTS: (ShellCommand | null)[] = [
    { kind: "start", noGarden: "home" },
    { kind: "new-tab" },
    { kind: "sidebar" },
    { kind: "palette" },
    { kind: "close-tab" },
  ];
  const ctrl = (key: string) => press(key, { ctrlKey: true });

  test("on a Mac ⌃N, ⌃T, ⌃B, ⌃K and ⌃W in a field are no chord and are not held back, in a dialog too, and ⌘ with each still acts", () => {
    expect([
      FIELD_KEYS.map((key) => shellCommandOf("mac", ctrl(key), TEXT)),
      FIELD_KEYS.map(
        (key) =>
          heldBack("mac", ctrl(key), TEXT) ||
          heldBack("mac", ctrl(key), DIALOG),
      ),
    ]).toEqual([FIELD_KEYS.map(() => null), FIELD_KEYS.map(() => false)]);
    expect(
      FIELD_KEYS.map((key) => shellCommandOf("mac", cmd(key), TEXT)),
    ).toEqual(ACTS);
  });

  test("where the platform has no ⌘, Ctrl with each acts as ⌘ does", () => {
    expect([
      FIELD_KEYS.map((key) => shellCommandOf("other", ctrl(key), TEXT)),
      FIELD_KEYS.map((key) => shellCommandOf("other", cmd(key), TEXT)),
    ]).toEqual([ACTS, ACTS]);
  });

  test("a Mac, an iPhone and an iPad are read as a Mac, and anything else as a platform with no ⌘", () => {
    expect(
      [
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
        "Mozilla/5.0 (iPad; CPU OS 18_0)",
        "Mozilla/5.0 (X11; Linux x86_64)",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
      ].map(platformOf),
    ).toEqual(["mac", "mac", "mac", "other", "other"]);
  });
});
