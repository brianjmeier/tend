import { describe, expect, test } from "bun:test";
import { FAKE_START, fakeWorld } from "../../packages/world/src/fake";
import { appNamed } from "./fixtures";
import { systemOf } from "./system";

const { world } = fakeWorld(FAKE_START);
const onDesktop = (session: { readonly [name: string]: string }) =>
  systemOf(world, { desktop: "x11", session });
const linux = onDesktop({});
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
    expect(context).toContain("On X11");
    expect(context).toContain("password field");
    expect(context).toContain("key already sent");
    expect(`${context} ${from}`).not.toContain("developer");
  });

  test("an app that can never be allowed says why, in the helper's words", () => {
    const flatpak = { ...notes, team: "", why: "It is a Flatpak." };
    expect(linux.unknown(flatpak, '"Notes"')).toContain("It is a Flatpak.");
  });

  test("the driver is told to add no keyboard of its own, and the apps it opens do not hear of that", () => {
    const signedIn = onDesktop({ XDG_SESSION_DESKTOP: "openbox" });
    expect(Object.fromEntries(signedIn.driver.env)).toMatchObject({
      XDG_SESSION_DESKTOP: "KDE",
    });
    expect(signedIn.opens({ command: ["/usr/bin/notes"] })).toEqual({
      launch_path: "env XDG_SESSION_DESKTOP=openbox /usr/bin/notes",
      additional_arguments: [],
    });
  });

  test("an app that ended without a window is not said to be unconfirmed for want of trying, but that none came up", async () => {
    const told = {
      kind: "refused",
      why: "'env' was handed off for D-Bus activation but no new window appeared within 8s; the launch could not be confirmed.",
      facts: { code: "launch_handoff_timeout" },
    } as const;
    const launch = { tool: "launch_app", input: {} };
    const heard = await linux.shown(launch, null, told, async () => null);
    if (heard.kind !== "refused") throw new Error("it was taken for opened");
    expect(heard.why).toContain("no window of it came up");
    expect(heard.why).toContain("ended at once");
    expect(heard.why).not.toMatch(/D-Bus|confirmed|env/);
  });

  test("an app is opened by the very words of its menu entry, also where one holds a space, and the driver finds its program among them", () => {
    // The driver splits the first at its spaces, and takes what follows env and its names for the program.
    expect(
      linux.opens({
        command: ["LANG=C", "/usr/bin/notes", "--name=a b", "it's"],
      }),
    ).toEqual({
      launch_path: "env XDG_SESSION_DESKTOP= LANG=C /usr/bin/notes",
      additional_arguments: ["--name=a b", "it's"],
    });
    expect(linux.opens({ command: ["/opt/My Notes/notes", "-n"] })).toEqual({
      launch_path: "env",
      additional_arguments: [
        ...["XDG_SESSION_DESKTOP=", "/opt/My Notes/notes", "-n"],
      ],
    });
    for (const said of [{}, { command: [] }, { command: "notes" }, null])
      expect(linux.opens(said)).toBeNull();
  });

  /** One call of every tool that acts, as the toolkit makes it. */
  const ACTS = {
    click: { button: "left", count: 1 },
    scroll: { direction: "down", amount: 3 },
    type_text: { text: "oat milk", literal: true },
    press_key: { key: "return" },
    hotkey: { keys: ["ctrl", "s"] },
    set_value: { value: "oat milk" },
    invoke_menu: { path: ["File", "Save"] },
  } as const;
  const at = { x: 10, y: 20 };
  const row = { role: "text", name: "Notes", ...at };
  const of = { window: 7, pid: 70 };
  const app = { bundle: "harbour-notes", team: "Debian" };
  const firstOf = (
    tool: keyof typeof ACTS,
    hasRow: boolean,
    isFront: boolean,
  ) =>
    linux.first(
      tool,
      {
        ...{ window_id: 7, pid: 70, ...ACTS[tool] },
        ...(hasRow ? { element_token: "s00000001:3" } : {}),
        ...(isFront ? { delivery_mode: "foreground" } : {}),
      },
      hasRow ? [at] : [],
      hasRow ? row : null,
      notes,
    );

  test("from behind, text and Return go to a named field by the app itself, and no other key goes anywhere", () => {
    const named = { ...of, ...app, row };
    expect(firstOf("type_text", true, false)).toEqual({
      kind: "asks",
      question: { action: "write", ...named, text: "oat milk" },
    });
    expect(firstOf("press_key", true, false)).toEqual({
      kind: "asks",
      question: { action: "submit", ...named },
    });
    for (const [tool, hasRow] of [
      ["type_text", false],
      ["press_key", false],
      ["hotkey", false],
      ["hotkey", true],
    ] as const)
      expect(firstOf(tool, hasRow, false)).toMatchObject({
        kind: "refused",
        why: expect.stringContaining("nothing was sent"),
      });
  });

  test("keys are asked for only in front, whatever the tool and with or without a row", () => {
    for (const tool of Object.keys(ACTS) as (keyof typeof ACTS)[])
      for (const hasRow of [false, true])
        for (const isFront of [false, true]) {
          const first = firstOf(tool, hasRow, isFront);
          const isAsked =
            first.kind === "asks" && first.question.action === "keys";
          const types = ["type_text", "press_key", "hotkey"].includes(tool);
          expect([tool, hasRow, isFront, isAsked]).toEqual([
            ...[tool, hasRow, isFront, types && isFront],
          ]);
        }
    expect(firstOf("hotkey", false, true)).toEqual({
      kind: "asks",
      question: {
        action: "keys",
        ...of,
        ...app,
        row: null,
        keys: ["ctrl", "s"],
      },
    });
    expect(firstOf("type_text", true, true)).toEqual({
      kind: "asks",
      question: {
        ...{ action: "keys", ...of, ...app },
        ...{ row, text: "oat milk" },
      },
    });
    expect(linux.typesInFront).toBe(true);
    expect(systemOf(world, null).typesInFront).toBe(false);
  });

  test("how many letters came before a text was stopped is told", () => {
    expect(
      linux.heard({ sent: false, arrived: 3, words: "Only the first 3." }),
    ).toEqual({
      ...{ kind: "refused", why: "Only the first 3." },
      facts: { delivered_chars: 3 },
    });
  });

  test("what acts from behind by a row or a menu is judged by the helper before the driver does it", () => {
    // Only a click goes to the very thing of the reading, also where another window of the app has the same place.
    for (const [tool, does] of [
      ["click", "click"],
      ["invoke_menu", "menu"],
    ] as const)
      expect(firstOf(tool, tool !== "invoke_menu", false)).toEqual({
        kind: "asks",
        question: { action: "act", ...of, does },
      });
  });

  test("a scroll by a row from behind is done by the helper, in the one thing that is that row still, and never by the driver, which would go by its number", () => {
    expect(firstOf("scroll", true, false)).toEqual({
      kind: "asks",
      question: {
        ...{ action: "scroll", ...of, ...app, row },
        ...{ direction: "down", notches: 3 },
      },
    });
  });

  test("a row that has no place in the window is not acted on by its name alone", () => {
    for (const tool of [
      "type_text",
      "press_key",
      "set_value",
      "scroll",
    ] as const)
      expect(
        linux.first(
          tool,
          { window_id: 7, pid: 70, element_token: "s1:3", ...ACTS[tool] },
          [],
          row,
          notes,
        ),
      ).toMatchObject({ kind: "refused" });
  });

  test("a value is set by the helper, in the one thing that is that row still, and never by the driver, which would go by its number", () => {
    for (const isFront of [false, true])
      expect(firstOf("set_value", true, isFront)).toEqual({
        kind: "asks",
        question: {
          ...{ action: "set", ...of, ...app },
          ...{ row, value: "oat milk" },
        },
      });
    expect(
      linux.heard({ sent: true, verified: true, words: "Set." }),
    ).toMatchObject({ kind: "told", facts: { verified: true } });
    expect(linux.judgesLines).toBe(true);
    expect(systemOf(world, null).judgesLines).toBe(false);
  });

  test("the driver is never asked for a picture, since it may copy the screen for one", () => {
    const look = { max_image_dimension: 1280, screenshot_format: "jpeg" };
    expect(linux.taken(look, null)).toEqual({ include_screenshot: false });
    expect(systemOf(world, null).taken(look, null)).toEqual(look);
  });

  test("a point goes to the driver as the place on the screen where the window has it now", () => {
    const drag = { from_x: 1, from_y: 2, to_x: 3, to_y: 4 };
    const inside = [
      { x: 10, y: 20 },
      { x: 30, y: 40 },
    ];
    const input = { pid: 70, window_id: 7, ...drag };
    expect(linux.first("drag", input, inside, null, notes)).toEqual({
      kind: "asks",
      question: { action: "places", ...of, points: inside },
    });
    const places = inside.map(({ x, y }) => ({ x: x + 100, y: y + 50 }));
    expect(linux.taken(drag, { goes: true, places })).toEqual({
      from_x: 110,
      from_y: 70,
      to_x: 130,
      to_y: 90,
      coordinate_frame: "desktop",
    });
  });

  test("in front, the helper checks and presses by itself, whatever the pointer is to do", () => {
    const to = { pid: 70, window_id: 7, delivery_mode: "foreground" };
    const pointer = {
      action: "pointer",
      window: 7,
      pid: 70,
      bundle: "harbour-notes",
      team: "Debian",
      points: [at],
    };
    for (const [tool, input, does] of [
      ["click", { count: 2 }, { does: "click", button: "left", count: 2 }],
      [
        "scroll",
        { direction: "down", amount: 3 },
        { does: "scroll", direction: "down", notches: 3 },
      ],
      ["drag", {}, { does: "drag" }],
    ] as const)
      // A row can be a choice in an open list, which lies over the window.
      for (const named of [null, row])
        expect(
          linux.first(tool, { ...to, ...input }, [at], named, notes),
        ).toEqual({
          kind: "asks",
          question: {
            ...{ ...pointer, ...does },
            row: named,
          },
        });
  });

  test("with one end of a drag outside the window, neither is aimed at", () => {
    const input = { window_id: 7, from_x: 1, from_y: 2, to_x: 3, to_y: 4 };
    expect(
      linux.first("drag", input, [{ x: 10, y: 20 }], null, notes),
    ).toMatchObject({ question: { points: [] } });
    expect(linux.taken(input, { goes: true, places: [] })).toEqual(input);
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
