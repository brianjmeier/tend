import { describe, expect, test } from "bun:test";
import { tendJobListed } from "../../../../packages/protocol/src/index";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import type { Shell } from "../shell-bridge";
import {
  keptOverlay,
  keysPrinted,
  overlayKept,
  overlayShellOf,
  type OverlayChoice,
  type OverlayEdge,
  type OverlayRead,
} from "./switch";

const CONTROL_OPTION_SPACE = {
  modifiers: ["Control", "Option"],
  key: "Space",
} as const;
const COMMAND_K = { modifiers: ["Shift", "Command"], key: "KeyK" } as const;

type Edge = OverlayEdge & {
  readonly stored: () => OverlayChoice | null;
  readonly applied: () => readonly OverlayChoice[];
  readonly kept: () => readonly boolean[];
  readonly order: () => readonly string[];
  readonly elsewhere: (choice: OverlayChoice) => void;
  readonly shownAgain: () => void;
};

const edgeOf = (
  stored: OverlayChoice | null,
  shell: (choice: OverlayChoice) => string | null,
  outOfCaptures: boolean,
): Edge => {
  let kept = stored;
  const applied: OverlayChoice[] = [];
  const keptOut: boolean[] = [];
  const order: string[] = [];
  const shown: (() => void)[] = [];
  return {
    read: async () => (kept === null ? null : { ...kept, outOfCaptures }),
    write: async (choice) => {
      order.push("write");
      kept = choice;
      return null;
    },
    set: async (choice, out) => {
      order.push("set");
      applied.push(choice);
      keptOut.push(out);
      return shell(choice);
    },
    onShown: (again) => void shown.push(again),
    stored: () => kept,
    applied: () => applied,
    kept: () => keptOut,
    order: () => order,
    elsewhere: (choice) => {
      kept = choice;
    },
    shownAgain: () => shown.forEach((again) => again()),
  };
};

const TAKES_ALL = (): string | null => null;

const REFUSES_COMMAND_K = (choice: OverlayChoice): string | null =>
  choice.keys.key === "KeyK"
    ? "Tend could not take those keys: HotKey already registered"
    : null;

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
};

describe("the main window turns Home's Tendy over other windows on and off as this machine's settings say", () => {
  test("at start the kept choice is handed to the shell, so a restart brings the overlay back", async () => {
    const edge = edgeOf(
      { on: true, keys: CONTROL_OPTION_SPACE },
      TAKES_ALL,
      false,
    );
    const overlay = await keptOverlay(edge);
    expect([overlay.chosen(), edge.applied(), overlay.refused()]).toEqual([
      { on: true, keys: CONTROL_OPTION_SPACE },
      [{ on: true, keys: CONTROL_OPTION_SPACE }],
      null,
    ]);
  });

  test("at start, keys the shell will not take are kept as the switch's words for Settings to say, not dropped", async () => {
    const overlay = await keptOverlay(
      edgeOf({ on: true, keys: COMMAND_K }, REFUSES_COMMAND_K, false),
    );
    expect([overlay.chosen(), overlay.refused()]).toEqual([
      { on: true, keys: COMMAND_K },
      "Tend could not take those keys: HotKey already registered",
    ]);
  });

  test("with nothing heard from the daemon it stays off with the default keys and the shell is not asked", async () => {
    const edge = edgeOf(null, TAKES_ALL, false);
    const overlay = await keptOverlay(edge);
    expect([overlay.chosen(), edge.applied()]).toEqual([
      { on: false, keys: CONTROL_OPTION_SPACE },
      [],
    ]);
  });

  test("a choice is handed to the shell first and written to the daemon only once the shell took it, and those watching hear it", async () => {
    const edge = edgeOf(
      { on: false, keys: CONTROL_OPTION_SPACE },
      TAKES_ALL,
      false,
    );
    const overlay = await keptOverlay(edge);
    const heard: OverlayChoice[] = [];
    overlay.watch(() => heard.push(overlay.chosen()));
    const refused = await overlay.choose({ on: true, keys: COMMAND_K });
    expect([
      refused,
      edge.order(),
      edge.stored(),
      edge.applied().at(-1),
      heard,
    ]).toEqual([
      null,
      ["set", "set", "write"],
      { on: true, keys: COMMAND_K },
      { on: true, keys: COMMAND_K },
      [{ on: true, keys: COMMAND_K }],
    ]);
  });

  test("keys the shell will not take are not kept: the old keys go back to the shell, nothing is written, and the words come back whole", async () => {
    const edge = edgeOf(
      { on: true, keys: CONTROL_OPTION_SPACE },
      REFUSES_COMMAND_K,
      false,
    );
    const overlay = await keptOverlay(edge);
    const refused = await overlay.choose({ on: true, keys: COMMAND_K });
    expect([
      refused,
      overlay.refused(),
      overlay.chosen(),
      edge.stored(),
      edge.order(),
      edge.applied().at(-1),
    ]).toEqual([
      "Tend could not take those keys: HotKey already registered",
      "Tend could not take those keys: HotKey already registered",
      { on: true, keys: CONTROL_OPTION_SPACE },
      { on: true, keys: CONTROL_OPTION_SPACE },
      ["set", "set", "set"],
      { on: true, keys: CONTROL_OPTION_SPACE },
    ]);
  });

  test("a choice the daemon refuses is handed back out of the shell and the words come back", async () => {
    const edge = edgeOf(
      { on: false, keys: CONTROL_OPTION_SPACE },
      TAKES_ALL,
      false,
    );
    const overlay = await keptOverlay({
      ...edge,
      write: async () => "the daemon is not reachable",
    });
    const refused = await overlay.choose({
      on: true,
      keys: CONTROL_OPTION_SPACE,
    });
    expect([refused, overlay.chosen().on, edge.applied().at(-1)]).toEqual([
      "the daemon is not reachable",
      false,
      { on: false, keys: CONTROL_OPTION_SPACE },
    ]);
  });

  test("the Mac's own combinations are refused before the shell is asked to take them", async () => {
    const edge = edgeOf(
      { on: true, keys: CONTROL_OPTION_SPACE },
      TAKES_ALL,
      false,
    );
    const overlay = await keptOverlay(edge);
    const refused = await overlay.choose({
      on: true,
      keys: { modifiers: ["Command"], key: "KeyQ" },
    });
    expect([refused, edge.order()]).toEqual([
      "Command+KeyQ is the Mac's own, so Tend will not take it from every app: pick a combination with another modifier or key",
      ["set"],
    ]);
  });

  test("a choice that is taken clears the words of one refused before", async () => {
    const overlay = await keptOverlay(
      edgeOf({ on: true, keys: COMMAND_K }, REFUSES_COMMAND_K, false),
    );
    await overlay.choose({ on: true, keys: CONTROL_OPTION_SPACE });
    expect(overlay.refused()).toBeNull();
  });

  test("the shell makes the overlay's window kept out of screen recordings only when the setting was read as listed and on, and as shown in them when it was not, or nothing was read", async () => {
    const out = edgeOf(
      { on: true, keys: CONTROL_OPTION_SPACE },
      TAKES_ALL,
      true,
    );
    await keptOverlay(out);
    const shown = edgeOf(
      { on: true, keys: CONTROL_OPTION_SPACE },
      TAKES_ALL,
      false,
    );
    await keptOverlay(shown);
    const unread = edgeOf(null, TAKES_ALL, true);
    const turnedOn = await keptOverlay(unread);
    await turnedOn.choose({ on: true, keys: CONTROL_OPTION_SPACE });
    expect([out.kept(), shown.kept(), unread.kept()]).toEqual([
      [true],
      [false],
      [false],
    ]);
  });

  test("a slow focus refresh cannot put the old shortcut back after an edit", async () => {
    const before = { on: true, keys: CONTROL_OPTION_SPACE };
    const after = { on: true, keys: COMMAND_K };
    const edge = edgeOf(before, TAKES_ALL, false);
    const refresh = Promise.withResolvers<OverlayRead>();
    let reading = edge.read();
    const overlay = await keptOverlay({ ...edge, read: () => reading });
    reading = refresh.promise;
    edge.shownAgain();
    const saving = overlay.choose(after);
    await settled();
    refresh.resolve({ ...before, outOfCaptures: false });
    await saving;
    await settled();
    expect([edge.stored(), overlay.chosen(), edge.applied().at(-1)]).toEqual([
      after,
      after,
      after,
    ]);
  });

  test("a change made elsewhere is taken when the window is shown again", async () => {
    const edge = edgeOf(
      { on: false, keys: CONTROL_OPTION_SPACE },
      TAKES_ALL,
      false,
    );
    const overlay = await keptOverlay(edge);
    edge.elsewhere({ on: true, keys: CONTROL_OPTION_SPACE });
    edge.shownAgain();
    await settled();
    expect([overlay.chosen().on, edge.applied().at(-1)]).toEqual([
      true,
      { on: true, keys: CONTROL_OPTION_SPACE },
    ]);
  });
});

describe("the daemon keeps the switch and the keys as two settings of this machine", () => {
  const listedOf = (
    id: string,
    label: string,
    value: string | boolean,
    control: unknown,
  ) => ({
    setting: { id, path: [], label, control, value },
    heading: "Tend",
    job: tendJobListed("look"),
    chosen: true,
    from: { kind: "machine" },
    above: { kind: "default" },
    critical: null,
    passes: null,
    aboveValue: value,
    default: value,
    items: null,
  });

  test("they are read from settings.listHere and only the one that changed is written", async () => {
    const listed = [
      listedOf("overlay.on", "Home's Tendy over your other windows", "on", {
        kind: "select",
        options: [
          { value: "off", words: "Off" },
          { value: "on", words: "On" },
        ],
      }),
      listedOf(
        "overlay.keys",
        "The keys that open Home's Tendy",
        "Shift+Command+KeyK",
        { kind: "text", trims: true },
      ),
    ];
    const client = fakeClient({
      reachable: true,
      script: {
        "settings.listHere": () => answered(listed),
        "settings.writeHere": () =>
          answered({ kind: "done", done: { written: "overlay.on" } }),
      },
      stream: [],
      live: [],
    });
    const kept = overlayKept(client.call);
    const read = await kept.read();
    await kept.write(
      { on: false, keys: COMMAND_K },
      { on: true, keys: COMMAND_K },
    );
    expect([read, client.calls.map((call) => [call.name, call.input])]).toEqual(
      [
        { on: true, keys: COMMAND_K, outOfCaptures: false },
        [
          ["settings.listHere", {}],
          ["settings.writeHere", { id: "overlay.on", path: [], value: "off" }],
        ],
      ],
    );
  });

  test("the window is read as to be kept out of screen recordings only where that setting is listed and on", async () => {
    const readWith = async (
      out: boolean | "not listed",
    ): Promise<OverlayRead | null> => {
      const client = fakeClient({
        reachable: true,
        script: {
          "settings.listHere": () =>
            answered(
              out === "not listed"
                ? []
                : [
                    listedOf(
                      "overlay.outOfCaptures",
                      "Keep Tend over your other apps out of screen recordings and screens you share",
                      out,
                      { kind: "toggle" },
                    ),
                  ],
            ),
        },
        stream: [],
        live: [],
      });
      return overlayKept(client.call).read();
    };
    expect([
      (await readWith(true))?.outOfCaptures,
      (await readWith(false))?.outOfCaptures,
      (await readWith("not listed"))?.outOfCaptures,
    ]).toEqual([true, false, false]);
  });
});

describe("the main window hands the shell what Home's Tendy's window is to be", () => {
  test("on or off, its keys, and whether the window it makes is kept out of screen recordings", async () => {
    const asked: unknown[] = [];
    const shell: Shell = {
      invoke: async (command, args) => void asked.push([command, args]),
      lines: () => ({ id: 0, channel: null }),
    };
    await overlayShellOf(shell).set({ on: true, keys: COMMAND_K }, true);
    expect(asked).toEqual([
      [
        "overlay_set",
        { on: true, keys: "Shift+Command+KeyK", outOfCaptures: true },
      ],
    ]);
  });
});

describe("the keys are printed as the Mac prints them", () => {
  test("modifiers by their marks and the key by what is on it", () => {
    expect([
      keysPrinted(CONTROL_OPTION_SPACE),
      keysPrinted(COMMAND_K),
      keysPrinted({ modifiers: ["Option"], key: "ArrowLeft" }),
      keysPrinted({ modifiers: ["Control"], key: "Slash" }),
    ]).toEqual([
      ["⌃", "⌥", "Space"],
      ["⇧", "⌘", "K"],
      ["⌥", "←"],
      ["⌃", "/"],
    ]);
  });
});
