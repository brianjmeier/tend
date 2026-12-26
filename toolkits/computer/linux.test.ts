import { describe, expect, test } from "bun:test";
import type { Answer, Json } from "tend";
import { appNamed, calmMac, onLinux, text, type Answers } from "./fixtures";

/** A window with a field and a button. The Linux driver calls a name a label, and says of a thing without one that it has none. */
const ROWS = [
  { role: "text", label: "Town", frame: { x: 200, y: 100, w: 40, h: 20 } },
  {
    ...{ role: "text", description: "unlabelled; 2 of 3" },
    frame: { x: 200, y: 140, w: 40, h: 20 },
  },
  { role: "button", label: "Send", frame: { x: 200, y: 180, w: 40, h: 20 } },
  {
    ...{ role: "button", label: "Far" },
    description:
      "off-screen: scroll it into view before a pixel action; element actions still reach it",
    frame: { x: 200, y: 180, w: 40, h: 20 },
  },
  {
    ...{ role: "entry", label: "Search", in_web_content: true },
    frame: { x: 200, y: 220, w: 40, h: 20 },
  },
].map((row, at) => ({ ...row, element_token: `s00000001:${at}` })) as readonly {
  readonly [key: string]: Json;
}[];
const form: Answers = (asked) => {
  const answer = calmMac(asked);
  return asked.tool !== "get_window_state" ||
    asked.input.since !== undefined ||
    answer === "never"
    ? answer
    : {
        ...answer,
        structuredContent: {
          ...(answer.structuredContent as { [key: string]: Json }),
          elements: ROWS,
          tree_markdown: ROWS.map(({ role }, at) => `- [${at}] ${role}`).join(
            "\n",
          ),
        },
      };
};
const [TOWN, NAMELESS, SEND, FAR, PAGES] = [0, 1, 2, 3, 4].map(
  (at) => `s00000001:${at}`,
);
/** What a helper says of a window that says nothing of the keyboard. */
const WINDOW = {
  ...{ pid: 70, app: appNamed("Notes"), secure: "off", panel: "none" },
  field: "same",
};
const HELPERS = ["write", "submit", "set", "keys", "pointer"];

const desktop = async (isFront: boolean) => {
  const { mac, tend, look } = onLinux(form, () => undefined);
  await look();
  if (isFront) await tend.call("computer.takeOver", { why: "filling a form" });
  const asked = (): readonly { readonly [key: string]: Json }[] =>
    mac.questions as never;
  return {
    mac,
    act: (tool: string, input: { readonly [key: string]: Json }) =>
      tend.call(`computer.${tool}` as never, { window: 7, ...input } as never),
    /** What the helper was asked about a field before it was written into. */
    compared: () =>
      asked().flatMap(({ action, field }) =>
        action === "window" && field !== undefined ? [field] : [],
      ),
    /** What the helper was asked to do. */
    done: () =>
      asked().filter(({ action }) => HELPERS.includes(String(action))),
  };
};
const why = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";

/** Each way to write into a field by its row, from behind and in front. */
const WRITES = [
  ["type", { text: "oat" }, false],
  ["type", { text: "oat" }, true],
  ["set", { value: "oat" }, false],
  ["set", { value: "oat" }, true],
  ["key", { keys: ["return"] }, false],
  ["key", { keys: ["return"] }, true],
  ["key", { keys: ["control", "a"] }, true],
] as const;

describe("a field on Linux", () => {
  test("is held against the look by its kind, its label and its place before anything is written into it, in front as well", async () => {
    for (const [tool, input, isFront] of WRITES) {
      const { act, compared, done } = await desktop(isFront);
      await act(tool, { element: TOWN!, ...input });
      expect([tool, isFront, compared()[0]]).toEqual([
        tool,
        isFront,
        { role: "text", name: "Town", x: 120, y: 60 },
      ]);
      expect(done()).not.toEqual([]);
    }
  });

  test("that is something else by now, or a password field, gets nothing", async () => {
    for (const [now, words] of [
      ["changed", "changed or went away since your look"],
      ["secure", "That is a password field"],
    ] as const)
      for (const [tool, input, isFront] of WRITES) {
        const { mac, act, done } = await desktop(isFront);
        mac.fieldIs(() => now);
        const answer = await act(tool, { element: TOWN!, ...input });
        expect([tool, isFront, why(answer)]).toEqual([
          ...[tool, isFront],
          expect.stringContaining(words),
        ]);
        expect(done()).toEqual([]);
      }
  });

  test("without a label is not called by what the driver says about that", async () => {
    const { act, compared } = await desktop(false);
    await act("type", { element: NAMELESS!, text: "oat" });
    expect(compared()[0]).toMatchObject({ role: "text", name: "" });
  });
});

test("a row on Linux that is scrolled away is out of sight, though the driver gives it a place", async () => {
  const { act, done } = await desktop(false);
  expect(why(await act("click", { element: FAR! }))).toContain("out of sight");
  expect(done()).toEqual([]);
});

describe("the driver on Linux", () => {
  const driversOf = (world: ReturnType<typeof onLinux>["world"]) =>
    world.processes
      .ran()
      .filter(({ program }) => program === "/opt/tend/cua-driver")
      .map(({ env }) => Object.fromEntries(env));

  test("gets the desktop and the settings of the person's session, so that an app it opens looks and types as theirs do, and nothing else of Tend's environment", async () => {
    const { mac, tend, world } = onLinux(calmMac, () => undefined);
    // A daemon that started with the computer knows of no desktop.
    world.env.set("HOME", "/home/pat");
    world.env.set("LANG", "C");
    world.env.set("ANTHROPIC_API_KEY", "a secret");
    const session = {
      ...{ DISPLAY: ":3", XAUTHORITY: "/run/user/1000/pat" },
      ...{ GDK_SCALE: "2", GTK_IM_MODULE: "ibus", LANG: "de_DE.UTF-8" },
    };
    mac.on("x11", session);
    await tend.call("computer.windows", {});
    const [started] = driversOf(world);
    expect(started).toMatchObject({ HOME: "/home/pat", ...session });
    expect(started).not.toHaveProperty("ANTHROPIC_API_KEY");
  });

  test("starts anew once the person signed in again, and goes on when only the bar did", async () => {
    const { mac, tend, world } = onLinux(calmMac, () => undefined);
    const signsIn = async (id: string) => {
      mac.on("x11", { DISPLAY: ":0", XDG_SESSION_ID: id });
      if (mac.running().includes("bar")) mac.ends("bar");
      expect((await tend.call("computer.windows", {})).kind).toBe("done");
      return driversOf(world).map(({ XDG_SESSION_ID }) => XDG_SESSION_ID);
    };
    expect(await signsIn("1")).toEqual(["1"]);
    expect(await signsIn("1")).toEqual(["1"]);
    expect(await signsIn("2")).toEqual(["1", "2"]);
    expect(mac.running()).toEqual(["bar", "driver"]);
  });
});

describe("from behind on Linux", () => {
  test("keys are refused before asking for a cursor the helper reads only in front", async () => {
    const { mac, act, done } = await desktop(false);
    mac.now({ cursor: null });
    const answer = await act("key", { keys: ["a"] });
    expect(why(answer)).toContain("From behind Tend sends no keys on Linux");
    expect(done()).toEqual([]);
  });

  test("no key is made, whatever is done there, and a text goes to the field that was named and to no other", async () => {
    const { mac, act, done } = await desktop(false);
    const text = "Forty letters of a letter to the harbour.";
    await act("type", { element: TOWN!, text });
    await act("set", { element: TOWN!, value: "oat" });
    await act("key", { element: TOWN!, keys: ["return"] });
    await act("key", { keys: ["control", "a"] });
    await act("key", { element: TOWN!, keys: ["tab"] });
    await act("click", { element: SEND! });
    await act("scroll", { element: TOWN!, direction: "down", notches: 1 });
    await act("menu", { path: ["File", "Export"] });
    const wrote = done();
    expect(new Set(wrote.map(({ action }) => action))).toEqual(
      new Set(["write", "set", "submit"]),
    );
    for (const one of wrote)
      expect(one.row).toEqual({ role: "text", name: "Town", x: 120, y: 60 });
    // The first letter goes alone, since only then it is told how it went.
    expect(
      wrote.flatMap(({ action, text }) => (action === "write" ? [text] : [])),
    ).toEqual(["F", "orty letters of ", "a letter to the ", "harbour."]);
    const KEYS = ["type_text", "press_key", "hotkey", "set_value"];
    expect(
      mac.asked.map(({ tool }) => tool).filter((tool) => KEYS.includes(tool)),
    ).toEqual([]);
  });

  test("nothing is written while the person has the keyboard in a password field, and a click still goes", async () => {
    const { mac, act, done } = await desktop(false);
    mac.now({ secure: "on", waits: "password" });
    for (const [tool, input] of [
      ["type", { element: TOWN!, text: "oat" }],
      ["set", { element: TOWN!, value: "oat" }],
      ["key", { element: TOWN!, keys: ["return"] }],
    ] as const)
      expect([tool, why(await act(tool, input))]).toEqual([
        tool,
        expect.stringContaining("Let the person finish typing"),
      ]);
    expect(done()).toEqual([]);
    await act("click", { element: SEND! });
    expect(mac.asked.map(({ tool }) => tool)).toContain("click");
  });

  test.each([
    ["password", false, "The person's cursor is in a password field"],
    ["password", true, "A password field has the cursor"],
    ["keyboard", false, "Something else has the keyboard over an app"],
    ["keyboard", true, "Something else has the keyboard over an app"],
    ["untold", false, "does not say just now"],
    ["untold", true, "does not say what has its cursor"],
  ] as const)(
    "a Tendy hears why nothing may be written: %s, taken over: %s",
    async (waits, isFront, words) => {
      const { mac, act, done } = await desktop(isFront);
      mac.now({ secure: "on", waits });
      for (const [tool, input] of [
        ["type", { element: TOWN!, text: "oat" }],
        ["set", { element: TOWN!, value: "oat" }],
      ] as const) {
        const said = why(await act(tool, input));
        expect(said).toContain(words);
        // Only the Mac has an app that was left so, and only there quitting one helps.
        expect(said).not.toMatch(/\bquit\b|secure keyboard entry/);
        // Of a password they hear only where the helper found the cursor in such a field, or cannot tell.
        if (waits === "keyboard")
          expect(said).toContain("such as an open menu");
      }
      expect(done()).toEqual([]);
    },
  );

  test("a double click is left to a takeover, since a row is pressed once there, and in front the pointer makes both", async () => {
    const behind = await desktop(false);
    const places: readonly { readonly [key: string]: Json }[] = [
      { element: SEND! },
      { x: 240, y: 260 },
    ];
    for (const at of places)
      expect(why(await behind.act("click", { ...at, count: 2 }))).toContain(
        "Take over with computer.takeOver",
      );
    expect(behind.mac.asked.map(({ tool }) => tool)).not.toContain("click");
    const front = await desktop(true);
    await front.act("click", { element: SEND!, count: 2 });
    expect(front.done()).toMatchObject([
      { action: "pointer", does: "click", count: 2, row: { name: "Send" } },
    ]);
  });
});

test("a point clicked in front on Linux is checked against the row in the look without moving the pointer to its middle", async () => {
  const { act, done } = await desktop(true);
  for (const count of [1, 2]) {
    await act("click", { x: 105, y: 145, count });
    expect(done().at(-1)).toMatchObject({
      action: "pointer",
      does: "click",
      count,
      points: [{ x: 105, y: 145 }],
      row: null,
      was: { role: "button", name: "Send", x: 120, y: 140 },
    });
  }
});

describe("a text that goes by keys on Linux once the page moved its cursor", () => {
  const DIGIT = {
    ...{ is: "moved", role: "entry", name: "Digit 2" },
    isPassword: false,
  } as const;
  /** Types six digits into a page that moves its cursor once three were sent, and whose field shows so much of them. */
  const types = async (
    shows: (sent: string) => string | null,
    cursor: Json = DIGIT,
  ) => {
    let sent = "";
    const answers: Parameters<typeof onLinux>[1] = ({ action, text }) => {
      if (action === "window")
        return {
          ...{ ...WINDOW, persons: false, keys: "here" },
          pointer: { front: true, lands: true },
          cursor: sent.length < 3 ? { is: "there" } : cursor,
          holds: shows(sent),
        };
      if (action !== "keys") return undefined;
      sent += String(text);
      return { sent: true, verified: true, route: "keys", words: "Typed." };
    };
    const { world, tend, look } = onLinux(form, answers);
    await look();
    await tend.call("computer.takeOver", { why: "filling a form" });
    const field = { window: 7, element: TOWN! };
    let answer: Awaited<ReturnType<typeof tend.call>> | null = null;
    void tend
      .call("computer.type", { ...field, text: "123456" })
      .then((one) => (answer = one));
    // It waits a while for a letter that may still come.
    for (let turn = 0; turn < 200 && answer === null; turn += 1) {
      for (let one = 0; one < 100; one += 1) await Promise.resolve();
      world.clock.advance(50);
    }
    return { said: why(answer!), sent };
  };

  test("it ends, and the Tendy hears how many the field took and where the cursor is", async () => {
    const { said, sent } = await types((all) => all);
    expect(sent).toBe("123");
    expect(said).toContain("the field took the first 3 of 6 characters");
    expect(said).toContain('Still missing is "456"');
    expect(said).toContain('The cursor is now in "Digit 2" (entry).');
  });

  test("a digit that went astray with it is not counted", async () => {
    const { said } = await types((all) => all.slice(0, 2));
    expect(said).toContain("the field took the first 2 of 6 characters");
    expect(said).toContain('Still missing is "3456"');
  });

  test("a field that cannot be read proves no number", async () => {
    const { said } = await types(() => null);
    expect(said).toContain(
      "It is not known how many of the 6 characters the field took",
    );
    expect(said).toContain("no more than the first 3");
    expect(said).toContain('The cursor is now in "Digit 2" (entry).');
  });

  test("the page itself is no field, by the name a Linux browser has for it", async () => {
    const page = { ...DIGIT, role: "document web", name: "Trip" };
    const { said } = await types((all) => all, page);
    expect(said).toContain("The cursor is in no field any more");
    expect(said).not.toContain("Trip");
  });
});

describe("opening an app on Linux", () => {
  const opens = async (found: object | "cannot say") => {
    const { mac, tend } = onLinux(calmMac, ({ action }) =>
      action === "app" ? found : undefined,
    );
    const answer = await tend.call("computer.open", { app: "Notes" });
    const calls = mac.asked.filter(({ tool }) => tool === "launch_app");
    return { answer, calls: calls.map(({ input }) => input) };
  };

  test("hands the driver the program and its arguments as the helper found them, with no quotes around either", async () => {
    const { answer, calls } = await opens({
      ...{ app: appNamed("Notes"), persons: false, keys: "away" },
      command: ["LANG=C", "/usr/bin/harbour-notes", "--name=a b"],
    });
    expect(answer.kind).toBe("done");
    expect(calls).toEqual([
      expect.objectContaining({
        launch_path: "env XDG_SESSION_DESKTOP= LANG=C /usr/bin/harbour-notes",
        additional_arguments: ["--name=a b"],
      }),
    ]);
  });

  test("opens none again that the person may be typing in, unless the Tendy took over", async () => {
    const found = {
      ...{ app: appNamed("Notes"), persons: true, keys: "here" },
      command: ["/usr/bin/harbour-notes"],
    };
    const { answer, calls } = await opens(found);
    expect(why(answer)).toContain("so it was not opened again");
    expect(calls).toEqual([]);
  });

  test("says that nothing was opened when no program that can be run goes by that name", async () => {
    for (const found of [{ app: appNamed("Notes") }, "cannot say"] as const) {
      const { answer, calls } = await opens(found);
      expect(why(answer)).toContain("so nothing was opened");
      expect(calls).toEqual([]);
    }
  });
});

describe("an app on Linux that the person may be typing in", () => {
  const BEHIND = [
    ["click", { element: SEND! }],
    ["type", { element: TOWN!, text: "oat" }],
    ["set", { element: TOWN!, value: "oat" }],
    ["key", { element: TOWN!, keys: ["return"] }],
    ["menu", { path: ["File", "Export"] }],
  ] as const;

  test("is only looked at and scrolled in until a Tendy took over, also when the helper cannot say whose the keyboard is", async () => {
    for (const isSaid of [true, false]) {
      const { mac, tend, look } = onLinux(form, ({ action }) =>
        action === "window" && !isSaid ? WINDOW : undefined,
      );
      mac.now({ persons: true });
      await look();
      const act = (tool: string, input: { readonly [key: string]: Json }) =>
        tend.call(
          `computer.${tool}` as never,
          { window: 7, ...input } as never,
        );
      const did = () =>
        (mac.questions as readonly { readonly action?: Json }[]).flatMap(
          ({ action }) =>
            [...HELPERS, "act", "scroll"].includes(String(action))
              ? [action]
              : [],
        );
      for (const [tool, input] of BEHIND)
        expect([tool, isSaid, why(await act(tool, input))]).toEqual([
          ...[tool, isSaid],
          expect.stringContaining("only once you have taken over"),
        ]);
      expect(did()).toEqual([]);
      await act("scroll", { element: TOWN!, direction: "down", notches: 1 });
      expect(did()).toEqual(["scroll"]);
    }
  });

  test("is acted in once a Tendy took over", async () => {
    const { mac, act, done } = await desktop(true);
    mac.now({ persons: true });
    await act("type", { element: TOWN!, text: "oat" });
    await act("set", { element: TOWN!, value: "oat" });
    expect(new Set(done().map(({ action }) => action))).toEqual(
      new Set(["keys", "set"]),
    );
  });
});

test("a value for a field of a page on Linux is set without giving it the keyboard first, which the helper does not need", async () => {
  const { mac, act, done } = await desktop(false);
  await act("set", { element: PAGES!, value: "oat" });
  expect(done()).toMatchObject([{ action: "set", value: "oat" }]);
  expect(mac.questions).not.toContainEqual(
    expect.objectContaining({ gives: expect.anything() }),
  );
});

describe("what a field on Linux holds", () => {
  test("is read back once the helper set it", async () => {
    const { act } = await desktop(false);
    const said = await act("set", { element: TOWN!, value: "Porto" });
    expect(JSON.stringify(said)).toContain("the field holds it as you set it");
  });

  test("may change its name while a long text goes in, and the field itself counts from then on", async () => {
    const text = "Forty letters of a letter to the harbour.";
    for (const isFront of [false, true]) {
      const { mac, act, compared, done } = await desktop(isFront);
      mac.fieldIs((_looked, isBegun) => (isBegun ? "renamed" : "same"));
      const said = await act("type", { element: TOWN!, text });
      expect(said.kind).toBe("done");
      expect(
        done()
          .map((one) => one.text)
          .join(""),
      ).toBe(text);
      expect(compared().length).toBeGreaterThan(1);
    }
  });
});

/** Everything a Tendy that has taken over does in a window. */
const ACTS = [
  ["click", { element: SEND! }],
  ["scroll", { element: TOWN!, direction: "down", notches: 1 }],
  ["drag", { x: 200, y: 120, toX: 200, toY: 200 }],
  ["type", { element: TOWN!, text: "oat" }],
  ["key", { keys: ["control", "a"] }],
  ["set", { element: TOWN!, value: "oat" }],
  ["menu", { path: ["File", "Export"] }],
] as const;

describe("while something else has the person's keyboard on Linux, a Tendy that took over", () => {
  test("sends nothing and hears to wait, also when that keeps every key and the app still has the focus", async () => {
    // The X server tells of such a one only by refusing the keyboard to another program, so the helper tries that when it is told to.
    let isHeld = true;
    const { mac, tend, look } = onLinux(
      form,
      ({ action, takesOver, points }) =>
        action === "window"
          ? {
              ...{ ...WINDOW, persons: true },
              // What a value left there, once it is read back.
              ...(takesOver === true ? {} : { holds: "oat" }),
              keys: isHeld && takesOver === true ? "over" : "here",
              ...(points === undefined
                ? {}
                : { pointer: { front: true, lands: true } }),
            }
          : undefined,
    );
    await look();
    await tend.call("computer.takeOver", { why: "filling a form" });
    const act = (tool: string, input: object) =>
      tend.call(`computer.${tool}` as never, { window: 7, ...input } as never);
    const did = () =>
      (mac.questions as readonly { readonly action?: Json }[]).filter(
        ({ action }) => [...HELPERS, "act", "scroll"].includes(String(action)),
      ).length;
    for (const [tool, input] of ACTS)
      expect([tool, why(await act(tool, input))]).toEqual([
        tool,
        expect.stringContaining(
          "Something else has the keyboard over that app",
        ),
      ]);
    expect(did()).toBe(0);
    isHeld = false;
    for (const [tool, input] of ACTS) {
      const before = did();
      await act(tool, input);
      expect([tool, did() > before]).toEqual([tool, true]);
    }
  });

  test("brings its window back by a click alone once the person went to another app or the desktop", async () => {
    const { mac, act, done } = await desktop(true);
    mac.now({ persons: true, keys: "away" });
    const raises = () =>
      (mac.questions as readonly { readonly raise?: Json }[]).filter(
        ({ raise }) => raise === true,
      ).length;
    for (const [tool, input] of ACTS.slice(3))
      expect([tool, why(await act(tool, input))]).toEqual([
        tool,
        expect.stringContaining("Click its window with computer.click"),
      ]);
    expect([done(), raises()]).toEqual([[], 0]);
    await act("click", { element: SEND! });
    expect(done()).toMatchObject([{ action: "pointer", does: "click" }]);
    expect(raises()).toBe(1);
  });
});

describe("what a Tendy hears of an act on Linux that went through", () => {
  /** The driver gives the input first, and only then finds that it cannot give the keyboard back. */
  const lost: Answers = (asked) =>
    ["click", "invoke_menu"].includes(asked.tool)
      ? {
          ...text(
            "input may have been sent, but restoring focus failed: background target retained the focus",
            { effect: "none" },
          ),
          isError: true,
        }
      : form(asked);

  /** Everything from behind that can open a window. */
  const OPENING = [
    ["click", { element: SEND! }],
    ["key", { element: TOWN!, keys: ["return"] }],
    ["set", { element: TOWN!, value: "oat" }],
    ["menu", { path: ["File", "Export"] }],
    ["open", { app: "Notes" }],
  ] as const;
  /** A person who types elsewhere, and what became of their keyboard once a window took it. */
  const beside = async (kept: object | undefined, answers: Answers = form) => {
    const played = onLinux(answers, ({ action }) => {
      if (action === "app")
        return {
          ...{ app: appNamed("Notes"), persons: false, keys: "away" },
          command: ["/usr/bin/harbour-notes"],
        };
      return action === "kept" ? kept : undefined;
    });
    await played.look();
    return {
      ...played,
      act: (tool: string, input: object) =>
        played.tend.call(
          `computer.${tool}` as never,
          (tool === "open" ? input : { window: 7, ...input }) as never,
        ),
    };
  };

  test("is what became of the person's keyboard, by one step for everything that can open a window", async () => {
    for (const [kept, words, not] of [
      [
        { taken: true, keys: "away", covered: false },
        "gave it back to their window at once",
        "still lies over",
      ],
      [
        { taken: true, keys: "away", covered: true },
        "still lies over theirs",
        "could not",
      ],
      [
        { taken: true, keys: "here", covered: true },
        "has it now, since Tend could not give it back",
        "at once",
      ],
      [
        { taken: true, keys: "unknown", covered: false },
        "it is not known who has it now",
        "at once",
      ],
    ] as const)
      for (const [tool, input] of OPENING) {
        const { mac, act } = await beside(kept);
        const before = mac.questions.length;
        const answer = await act(tool, input);
        const said = JSON.stringify(answer);
        expect([tool, answer.kind]).toEqual([tool, "done"]);
        expect([tool, said]).toEqual([tool, expect.stringContaining(words)]);
        expect(said).not.toContain(not);
        const asked = (mac.questions as readonly { readonly action?: Json }[])
          .slice(before)
          .map(({ action }) => String(action));
        const [keeps, does] = [
          asked.indexOf("keeps"),
          asked.findIndex((one) => ["submit", "set", "act"].includes(one)),
        ];
        expect(asked.filter((one) => one === "keeps")).toHaveLength(1);
        expect(asked.filter((one) => one === "kept")).toHaveLength(1);
        // Nothing is done before the helper knows whose keyboard it is.
        if (does >= 0) expect(keeps).toBeLessThan(does);
        expect(asked.indexOf("kept")).toBeGreaterThan(keeps);
      }
  });

  test("is nothing of the keyboard when nothing took it, and nobody asks when the Tendy's own window is in front", async () => {
    const { act } = await beside({ taken: false });
    for (const [tool, input] of OPENING)
      expect(JSON.stringify(await act(tool, input))).not.toContain("keyboard");
    const front = await desktop(true);
    await front.act("click", { element: SEND! });
    expect(front.mac.questions).not.toContainEqual(
      expect.objectContaining({ action: "keeps" }),
    );
  });

  test("is that it was done, when the driver could not give the keyboard back and takes that for a refusal", async () => {
    for (const [tool, input] of [
      ["click", { element: SEND! }],
      ["menu", { path: ["File", "Export"] }],
    ] as const) {
      const { act } = await beside(
        { taken: true, keys: "here", covered: true },
        lost,
      );
      const answer = await act(tool, input);
      expect([tool, answer.kind]).toEqual([tool, "done"]);
      const said = JSON.stringify(answer);
      expect(said).toContain("It was done. Do not do it again");
      expect(said).toContain("has it now, since Tend could not give it back");
    }
  });

  test("is that a menu was chosen, though the driver says it in words only it has", async () => {
    const drivers: Answers = (asked) =>
      asked.tool === "invoke_menu"
        ? text(
            "Resolved the live native menu path and dispatched its final accessibility action (delivery_mode=background, focus untouched); verify the command's semantic effect from fresh state.",
            { verified: false },
          )
        : form(asked);
    const { tend, look } = onLinux(drivers, () => undefined);
    await look();
    const answer = await tend.call("computer.menu", {
      window: 7,
      path: ["File", "Export"],
    });
    const said = JSON.stringify(answer);
    expect(answer.kind).toBe("done");
    expect(said).toContain("It was sent.");
    expect(said).not.toContain("no reason");
  });
});

test("right after a takeover on Linux a text, a key, a value and a menu go without a click, as on the Mac, since the person has not left that window", async () => {
  for (const [tool, input] of ACTS.slice(3)) {
    const { mac, act, done } = await desktop(true);
    // They still type elsewhere, and that window was not in front since.
    mac.now({ persons: false, keys: "away" });
    expect([tool, (await act(tool, input)).kind]).toEqual([tool, "done"]);
    if (tool !== "menu") expect(done()).not.toEqual([]);
  }
});

test("a text does not bring a window to the front on Linux that the look saw nothing of, and a click does", async () => {
  const { mac, tend, look } = onLinux(form, ({ action }) =>
    action === "picture" ? { hidden: true, old: false, beside: [] } : undefined,
  );
  await look();
  await tend.call("computer.takeOver", { why: "filling a form" });
  mac.now({ persons: true, keys: "away" });
  const act = (tool: string, input: object) =>
    tend.call(`computer.${tool}` as never, { window: 7, ...input } as never);
  const raises = () =>
    (mac.questions as readonly { readonly raise?: Json }[]).filter(
      ({ raise }) => raise === true,
    ).length;
  for (const [tool, input] of [
    ["type", { element: TOWN!, text: "oat" }],
    ["key", { keys: ["control", "a"] }],
  ] as const)
    expect([tool, why(await act(tool, input))]).toEqual([
      tool,
      expect.stringContaining("Click its window with computer.click"),
    ]);
  expect(raises()).toBe(0);
  expect(why(await act("click", { element: SEND! }))).toContain("Look again");
  expect(raises()).toBe(1);
});

test("nobody's keyboard is tried on Linux for a look, or for what is done from behind", async () => {
  const { mac, act } = await desktop(false);
  await act("set", { element: TOWN!, value: "oat" });
  await act("click", { element: SEND! });
  await act("look", {});
  expect(mac.questions).not.toContainEqual(
    expect.objectContaining({ takesOver: true }),
  );
});

test("no background write when Linux cannot confirm the keyboard check", async () => {
  const { mac, tend, look } = onLinux(form, ({ action }) =>
    action === "keeps" ? "cannot say" : undefined,
  );
  await look();
  const answer = await tend.call("computer.key", {
    window: 7,
    element: TOWN!,
    keys: ["return"],
  });
  expect(mac.questions).not.toContainEqual(
    expect.objectContaining({ action: "submit" }),
  );
  expect(answer.kind).toBe("refused");
});

test("a Stop while Linux protects the person's keyboard keeps the next action out of the helper", async () => {
  const { mac, tend, look, stop } = onLinux(form, ({ action }) => {
    if (action === "keeps") {
      void stop();
      return { keeps: true };
    }
    return undefined;
  });
  await look();
  const answer = await tend.call("computer.set", {
    window: 7,
    element: TOWN!,
    value: "Lisbon",
  });
  expect(why(answer)).toContain("Stop");
  expect(mac.questions).not.toContainEqual(
    expect.objectContaining({ action: "set" }),
  );
});

test("a Stop on Linux while a click still waits ends it in the Stop's words, though the helper then answers nothing, and the next click goes once the person wrote again", async () => {
  const waits = { is: true };
  const { mac, tend, look, writes, stop } = onLinux(form, ({ action }) => {
    if (action !== "pointer") return undefined;
    if (!waits.is) return { sent: true, verified: false, words: "Done." };
    void stop();
    return "cannot say";
  });
  await look();
  await tend.call("computer.takeOver", { why: "filling a form" });
  const click = () =>
    tend.call("computer.click", { window: 7, element: SEND! });
  expect(why(await click())).toStartWith("The person pressed Stop on you");
  expect(mac.asked.map(({ tool }) => tool)).not.toContain("click");
  waits.is = false;
  expect(why(await click())).toStartWith("The person pressed Stop on you");
  writes("Go on.");
  await look();
  await tend.call("computer.takeOver", { why: "filling a form" });
  expect((await click()).kind).toBe("done");
});

describe("a click in front on Linux", () => {
  test("goes with the person's pointer at once, since most apps there take no other", async () => {
    const { mac, act, done } = await desktop(true);
    await act("click", { element: SEND! });
    expect(done()).toMatchObject([{ action: "pointer", does: "click" }]);
    expect(mac.asked.map(({ tool }) => tool)).not.toContain("click");
  });

  test("that is not seen to change anything is not told to go again with the pointer it went with", async () => {
    const { act } = await desktop(true);
    const said = JSON.stringify(await act("click", { element: SEND! }));
    expect(said).not.toContain("the same place again");
  });
});
