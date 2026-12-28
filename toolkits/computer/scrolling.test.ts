import { afterEach, describe, expect, test } from "bun:test";
import { MCP_PROXY_RESULT, type Answer, type Json } from "tend";
import { garden } from "tend/testing";
import {
  allows,
  calmMac,
  inTime,
  personsSettings,
  playMac,
  role,
  tableMac,
  text,
  type Answers,
  type PlayedMac,
} from "./fixtures";
import computer from "./index";

const played: PlayedMac[] = [];
afterEach(() => {
  for (const mac of played.splice(0)) expect(mac.misfits).toEqual([]);
});

const ready = async (answers: Answers) => {
  const g = garden({
    toolkits: [computer, personsSettings("", "not listed")],
    roles: [role("driver", ["computer"])],
  });
  const mac = playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    answers,
  );
  played.push(mac);
  const tend = g.wear("driver");
  allows(g, tend, ["Notes"]);
  await tend.call("computer.look", { window: 7 });
  const scroll = (more: { readonly [key: string]: Json } = {}) =>
    inTime(
      g,
      tend.call("computer.scroll", {
        window: 7,
        x: 600,
        y: 600,
        direction: "down",
        ...more,
      }),
    );
  return { g, mac, tend, scroll };
};

type Content = readonly { readonly type: string; readonly text?: string }[];
const contentOf = (answer: Answer): Content =>
  answer.kind === "done" && answer.done[MCP_PROXY_RESULT] !== undefined
    ? (answer.done[MCP_PROXY_RESULT] as { readonly content: Content }).content
    : [];
const wordsOf = (answer: Answer): string =>
  answer.kind === "refused"
    ? answer.refusal.why
    : contentOf(answer)
        .map((one) => one.text ?? "")
        .join("\n");

describe("a scroll of a page in Chrome, from behind", () => {
  test("moves by about a screen when no notches are given, says how far, and brings the look with it", async () => {
    const page = tableMac(450);
    const { mac, tend, scroll } = await ready(page.answers);
    const answer = await scroll();
    const said = wordsOf(answer);
    expect(said).toStartWith("Scrolled down by about 0.8 of the window");
    expect(contentOf(answer).some((one) => one.type === "image")).toBe(true);
    // Nothing the last picture showed is skipped.
    expect(page.shows().first).toBeGreaterThan(10);
    expect(page.shows().first).toBeLessThanOrEqual(18);
    const element = /element (s\d+):N/.exec(said)![1]!;
    expect(
      (
        await tend.call("computer.click", {
          window: 7,
          element: `${element}:1`,
        })
      ).kind,
    ).toBe("done");
    expect(
      mac.asked.filter((one) => one.tool === "scroll").map((one) => one.input),
    ).toMatchObject([{ amount: 5 }]);
  });

  test("says how far it went also where none of the rows that were read is in view", async () => {
    const page = tableMac(450);
    const { scroll } = await ready(page.answers);
    for (const _ of [1, 2, 3, 4]) await scroll();
    expect(page.shows().first).toBeGreaterThan(50);
    expect(wordsOf(await scroll())).toStartWith(
      "Scrolled down by about 0.8 of the window",
    );
  });

  test("lists the rows that show, and says where some can be missing", async () => {
    const short = await ready(tableMac(24).answers);
    const said = wordsOf(await short.scroll({ notches: 1 }));
    expect(said).toContain('AXStaticText = "Item 4"');
    expect(said).not.toContain('AXStaticText = "Item 3"');
    expect(said).toContain('AXStaticText = "Item 21"');
    expect(said).not.toContain('AXStaticText = "Item 22"');
    expect(said).toContain("Rows known to be out of view are left out");
    expect(said).not.toContain("can be missing");
    const long = await ready(tableMac(450).answers);
    for (const _ of [1, 2]) await long.scroll();
    const further = wordsOf(await long.scroll());
    expect(further).not.toContain('AXStaticText = "Item ');
    expect(further).toContain("some that show can be missing");
    expect(further).not.toContain("Some rows are missing");
  });

  test("past the end is refused as that, and not as an app that takes no scroll", async () => {
    const { scroll } = await ready(tableMac(24).answers);
    await scroll({ notches: 50 });
    const why = wordsOf(await scroll());
    expect(why).toStartWith("Nothing moved");
    expect(why).toContain("the end in that direction");
    expect(why).toContain("computer.takeOver");
    expect(why).toContain("text: 1");
  });
});

describe("a scroll of which the driver knows only that it was sent", () => {
  type Row = readonly [
    name: string,
    at: { readonly x?: number; readonly y?: number },
    more?: { readonly [key: string]: Json },
  ];
  type View = {
    readonly picture?: string | null;
    readonly rows?: readonly Row[];
    readonly facts?: { readonly [key: string]: Json };
  };
  /** A window that is one way before the scroll and another after it. */
  const views = (before: View, after: View): Answers => {
    let view = before;
    let taken = 0;
    return (asked) => {
      if (asked.tool === "scroll") {
        view = after;
        return text(
          "✅ Sent down scroll by line × 3 via pixel wheel at (300, 300) (background CGEvent; not driver-verified — confirm via screenshot).",
          { path: "cgevent", verified: false, effect: "unverifiable" },
        );
      }
      if (asked.tool !== "get_window_state") return calmMac(asked);
      const { picture = "same", rows = [], facts = {} } = view;
      taken += 1;
      const shown: Json[] =
        picture === null
          ? []
          : [{ type: "image", mimeType: "image/jpeg", data: picture }];
      return {
        content: [{ type: "text", text: "unread" }, ...shown],
        structuredContent: {
          snapshot_id: `s0000000${taken}`,
          tree_markdown: "- [1] AXButton",
          screenshot_width: 1280,
          screenshot_height: 800,
          window_bounds: { x: 100, y: 50, width: 640, height: 400 },
          elements: rows.map(([title, { x = 10, y = 10 }, more = {}], at) => ({
            element_token: `s0000000${taken}:${at}`,
            role: "AXStaticText",
            title,
            frame: { x: 100 + x, y: 50 + y, w: 100, h: 20 },
            ...more,
          })),
          ...facts,
        },
      };
    };
  };
  const said = async (
    before: View,
    after: View,
    more: { readonly [key: string]: Json } = {},
  ) => {
    const { scroll } = await ready(views(before, after));
    return wordsOf(await scroll({ notches: 3, ...more }));
  };
  const UNSURE = "Tend cannot tell how far it went";

  test.each<[string, View, View]>([
    ["nothing changed", {}, {}],
    ["only a clock did", {}, { picture: "other" }],
    [
      "rows moved, which they can do by themselves",
      { rows: [["Oats", { y: 300 }]] },
      { rows: [["Oats", { y: 100 }]], picture: "other" },
    ],
    [
      "the list ends above the edge of its window",
      { rows: [["Oats", { y: 100 }]] },
      {
        rows: [
          ["Oats", { y: 60 }],
          ["Milk", { y: 180 }],
        ],
        picture: "other",
      },
    ],
  ])(
    "is told as sent, with the look and without how far or whether that is the end, when %s",
    async (_when, before, after) => {
      const words = await said(before, after);
      expect(words).toStartWith("Scroll sent.");
      expect(words).toContain(UNSURE);
      expect(words).not.toMatch(/Scrolled|the end|nothing moved|more/);
    },
  );

  test("leaves out what is above, below, beside or at the edge of the window, with what is in it, and keeps what has no place", async () => {
    const at = (x: number, y: number, h = 20, w = 100): Row => [
      "",
      {},
      { frame: { x: 100 + x, y: 50 + y, w, h } },
    ];
    const rows = [
      at(10, 10),
      at(10, -40),
      at(10, 420),
      at(700, 10),
      at(-200, 10),
      at(10, 399, 1),
      ["", {}, { frame: null }],
      at(10, 390),
      at(639, 10, 20, 1),
    ] as const satisfies readonly Row[];
    const tree = [
      '- [0] AXRow "shows',
      'on two lines"',
      '  - AXStaticText "in what shows"',
      '- [1] AXRow "above',
      'on two lines too"',
      '  - AXStaticText "in what is above"',
      '- AXStaticText "after it"',
      '- [2] AXRow "below"',
      '- [3] AXRow "right"',
      '- [4] AXRow "left"',
      '- [5] AXRow "edge"',
      '- [6] AXRow "nowhere"',
      '- [7] AXRow "half"',
      '- [8] AXRow "side"',
    ].join("\n");
    const words = await said({}, { rows, facts: { tree_markdown: tree } });
    expect(words.slice(words.indexOf("- [0]")).trimEnd()).toBe(
      [
        '- [0] AXRow "shows',
        'on two lines"',
        '  - AXStaticText "in what shows"',
        '- AXStaticText "after it"',
        '- [6] AXRow "nowhere"',
        '- [7] AXRow "half"',
      ].join("\n"),
    );
  });

  test("lists every row, and says nothing else, when the place of the window is not known", async () => {
    const words = await said(
      {},
      {
        facts: { window_bounds: null, tree_markdown: '- [1] AXRow "above"' },
      },
    );
    expect(words).toContain("above");
    expect(words).not.toContain("out of view");
  });

  test("is looked at once the window had the time to come to rest", async () => {
    const at = new Map<string, number>();
    let now = () => 0;
    const plays = views({}, {});
    const { g, scroll } = await ready((asked) => {
      at.set(asked.tool, now());
      return plays(asked);
    });
    now = g.clock.now;
    await scroll();
    expect(
      at.get("get_window_state")! - at.get("scroll")!,
    ).toBeGreaterThanOrEqual(300);
  });

  test("goes as many notches as are given, and by a screen of the window it is in when none are", async () => {
    for (const [more, amount] of [
      [{ notches: 7 }, 7],
      [{}, 3],
      [{ direction: "right" }, 4],
    ] as const) {
      const { mac, scroll } = await ready(views({}, {}));
      await scroll(more);
      expect(mac.asked.find((one) => one.tool === "scroll")!.input.amount).toBe(
        amount,
      );
    }
  });

  type All = Awaited<ReturnType<typeof ready>>;
  const leavesOut = ({ g }: All) => g.choose("overlay.excluded", "Notes");
  test.each<
    [string, "scroll" | "get_window_state", (all: All) => void, string]
  >([
    [
      "the person closed the app during it",
      "scroll",
      leavesOut,
      "leaves that app out",
    ],
    [
      "a panel came up after it",
      "get_window_state",
      ({ mac }) => mac.now({ panel: "up" }),
      "Open or Save panel",
    ],
    [
      "the person closed the app after it",
      "get_window_state",
      leavesOut,
      "changed which apps",
    ],
    [
      "the person pressed Stop after it",
      "get_window_state",
      ({ mac, tend }) => {
        if (tend.caller.kind === "tendy") void mac.press(tend.caller.who.tendy);
      },
      "pressed Stop",
    ],
  ])(
    "is still told as sent when %s, and nothing is seen",
    async (_when, tool, change, says) => {
      let comes = () => {};
      const plays = views({}, { picture: "other" });
      const all = await ready((asked) => {
        if (asked.tool === tool) comes();
        return plays(asked);
      });
      comes = () => change(all);
      const answer = await all.scroll({ notches: 3 });
      expect(answer.kind).toBe("done");
      expect(contentOf(answer)).toEqual([]);
      const words = answer.kind === "done" ? String(answer.done.said) : "";
      expect(words).toMatch(/^(Scroll|It was) sent\. /);
      expect(words).toContain(says);
    },
  );
});

describe("what the driver says of a scroll", () => {
  const says = async (
    words: string,
    more: { readonly [key: string]: Json } = {},
  ) => {
    const { scroll } = await ready((asked) =>
      asked.tool === "scroll" ? text(words) : calmMac(asked),
    );
    return wordsOf(await scroll(more)).split("\n")[0];
  };
  const BY_ROWS =
    "in the background through accessibility (revealed the content just past the AXWebArea's edge; this Electron/Chromium window drops background wheel events).";
  const UNSURE =
    "Scroll sent. Tend cannot tell how far it went, or whether it did: compare the picture with the one before.";

  test("is how far it went, where it measured that, by the side of the window it went along", async () => {
    expect(await says(`✅ Scrolled down about 200 pt ${BY_ROWS}`)).toBe(
      "Scrolled down by about 0.5 of the window.",
    );
    expect(
      await says(`✅ Scrolled right about 320 pt ${BY_ROWS}`, {
        direction: "right",
      }),
    ).toBe("Scrolled right by about 0.5 of the window.");
    expect(
      await says(`✅ Scrolled up about 9 pt ${BY_ROWS}`, { direction: "up" }),
    ).toBe("Scrolled up by a little.");
  });

  test.each([
    `✅ Scrolled down ${BY_ROWS}`,
    "✅ Scrolled native macOS control down by line × 3 through AX.",
    "✅ Sent down scroll by line × 3 via pixel wheel at (300, 300) (delivery_mode:foreground) (background CGEvent; not driver-verified — confirm via screenshot).",
    "✅ Sent down scroll by line × 3 via pixel wheel at (300, 300) (background CGEvent; not driver-verified — confirm via screenshot).",
    "Sent a down scroll in the background through accessibility (the AXScrollArea's content changed), but could not confirm movement in that direction; read the window again.",
  ])(
    "is not passed on where it only says that it was sent (%#)",
    async (words) => {
      expect(await says(words)).toBe(UNSURE);
    },
  );

  test("is passed on where it is anything else", async () => {
    expect(
      await says(
        `✅ Scrolled down about 200 pt ${BY_ROWS} A sheet came up over the window.`,
      ),
    ).toBe(
      "Scrolled down by about 0.5 of the window. A sheet came up over the window.",
    );
  });
});
