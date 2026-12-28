import { afterEach, describe, expect, test } from "bun:test";
import { MCP_PROXY_RESULT, type Answer, type Json, type Tend } from "tend";
import { garden, type Garden } from "tend/testing";
import {
  allows,
  calmMac,
  inTime,
  personsSettings,
  playMac,
  role,
  tableMac,
  TABLES_SECRET,
  text,
  type Answers,
  type PlayedMac,
} from "./fixtures";
import computer from "./index";

const played: PlayedMac[] = [];
afterEach(() => {
  for (const mac of played.splice(0)) expect(mac.misfits).toEqual([]);
});

const ready = (answers: Answers) => {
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
  return { g, mac, tend };
};

const wordsOf = (answer: Answer): string => {
  if (answer.kind !== "done")
    return answer.kind === "refused" ? answer.refusal.why : answer.kind;
  const told = answer.done[MCP_PROXY_RESULT] as
    { readonly content: readonly { readonly text?: string }[] } | undefined;
  return told === undefined
    ? String(answer.done.said)
    : told.content.map((one) => one.text ?? "").join("\n");
};

const DRIVERS = /timeout_ms|max_elements|max_depth|PARTIAL|query|node\(s\)/;
const look = (tend: Tend, more: { readonly [key: string]: Json } = {}) =>
  tend.call("computer.look", { window: 7, ...more });
const readings = (mac: PlayedMac) =>
  mac.asked.filter((one) => one.tool === "get_window_state");

describe("a look at a long page", () => {
  test("is read once more with more time when the time ran out, and says what else can be done", async () => {
    const { mac, tend } = ready(tableMac(450).answers);
    const said = wordsOf(await look(tend));
    // The time of the driver is out within the 16th row.
    expect(said).toContain('AXStaticText = "Item 25"');
    expect(said).toContain("Some rows are missing");
    expect(said).toContain("find");
    expect(said).toContain("text: 1");
    expect(said).not.toMatch(DRIVERS);
    expect(readings(mac)).toHaveLength(2);
  });

  test("finds a row far down in one call", async () => {
    const { tend } = ready(tableMac(120).answers);
    const said = wordsOf(await look(tend, { find: "Item 119" }));
    expect(said).toContain('AXStaticText = "Item 119"');
    expect(said).not.toContain("missing");
  });

  test("a page that is read in time is read once", async () => {
    const { mac, tend } = ready(tableMac(5).answers);
    const said = wordsOf(await look(tend));
    expect(said).toContain('AXStaticText = "Item 5"');
    expect(said).not.toContain("missing");
    expect(readings(mac)).toHaveLength(1);
  });

  test("an act on one of its rows does not say that rows went because the time ran out", async () => {
    const page = tableMac(120);
    let isLate = false;
    const { tend } = ready((asked) => {
      const read = page.answers(asked);
      if (asked.input.since === undefined || !isLate || read === "never")
        return read;
      return text("read", {
        snapshot_id: "s0000000f",
        since_status: "diff",
        tree_diff: '- [30] AXStaticText = "Item 3"',
        truncated: true,
        truncation_reason: "timeout",
      });
    });
    await look(tend);
    isLate = true;
    const answer = await tend.call("computer.key", {
      window: 7,
      keys: ["down"],
    });
    expect(wordsOf(answer)).not.toContain("Item 3");
    expect(wordsOf(answer)).toContain("was not read");
  });
});

test("what a key did on a long page is read against its look, with the time that takes", async () => {
  const { tend } = ready(tableMac(120).answers);
  await look(tend);
  const answer = await tend.call("computer.key", { window: 7, keys: ["down"] });
  expect(wordsOf(answer)).toContain("Key sent: down.");
  expect(wordsOf(answer)).not.toContain("not read");
});

test("a menu in a window nobody looked at waits for a long page to be searched for a panel", async () => {
  const { g, mac, tend } = ready(tableMac(120).answers);
  await tend.call("computer.windows", {});
  const answer = await inTime(
    g,
    tend.call("computer.menu", { window: 7, path: ["File", "Save"] }),
  );
  expect(answer.kind).toBe("done");
  expect(mac.asked.map((one) => one.tool)).toContain("invoke_menu");
});

test("a reading that ran out of time does not say that a row changes by itself", async () => {
  let reads = 0;
  const { mac, tend } = ready((asked) =>
    asked.input.since === undefined
      ? calmMac(asked)
      : text("read", {
          snapshot_id: "s00000002",
          since_status: "diff",
          tree_diff: '~ [1] AXButton "Add"',
          ...((reads += 1) === 1
            ? {}
            : { truncated: true, truncation_reason: "timeout" }),
        }),
  );
  await look(tend);
  await tend.call("computer.takeOver", { why: "sorting" });
  const click = () =>
    tend.call("computer.click", { window: 7, element: "s00000001:1" });
  await click();
  await click();
  expect(
    mac.asked
      .filter((one) => one.tool === "click")
      .map((one) => one.input.delivery_mode ?? "app"),
  ).toEqual(["app", "app"]);
});

describe("the text of a window", () => {
  test("a table of 450 rows is read to its end in at most three calls, a row on each line", async () => {
    const page = tableMac(450);
    const { g, mac, tend } = ready(page.answers);
    const lines: string[] = [];
    let calls = 0;
    for (let part = 1, more = true; more; part += 1) {
      const said = wordsOf(await inTime(g, look(tend, { text: part })));
      calls += 1;
      expect(said).not.toMatch(DRIVERS);
      lines.push(...said.split("\n").filter((one) => one.startsWith("Item ")));
      more = said.includes(`text: ${part + 1}`);
    }
    expect(lines).toHaveLength(450);
    expect(lines[0]).toBe("Item 1 | Porto | 0 | open");
    expect(lines.at(-1)).toBe("Item 450 | Porto | 1347 | open");
    expect(calls).toBeLessThanOrEqual(3);
    expect(page.ms()).toBeLessThan(40_000);
    expect(mac.asked.map((one) => one.tool)).not.toContain("scroll");
  });

  /** A window of an app that is no browser, with these rows. */
  const windowOf =
    (
      tree: string,
      elements: readonly Json[] = [],
      more: { readonly [key: string]: Json } = {},
    ): Answers =>
    (asked) =>
      asked.tool === "get_window_state"
        ? text("read", {
            snapshot_id: "s00000001",
            window_bounds: { x: 0, y: 0, width: 640, height: 400 },
            tree_markdown: tree,
            elements,
            ...more,
          })
        : calmMac(asked);

  test("holds what each row says once, a table's rows with all their cells, and no menu", async () => {
    const tree = [
      '- AXMenuBar "Notes"',
      '  - [1] AXMenuBarItem "File"',
      '- [2] AXWindow "Shopping" [id=main]',
      '  - [3] AXButton "Save" (Save) [help="Saves it" actions=[press]]',
      '    - AXStaticText = "Save"',
      '  - [4] AXTextField "Town" = "Porto" [actions=[confirm]]',
      '  - [5] AXTextArea = "one',
      'two"',
      "  - [6] AXTable",
      "    - [7] AXRow",
      "      - [8] AXCell",
      '        - AXStaticText = "Oats',
      'and rye"',
      '        - AXStaticText = "(rolled)"',
      "      - [9] AXCell",
      "      - [10] AXCell",
      '        - AXStaticText = "2"',
      "    - [11] AXColumn",
      '      - AXStaticText = "Oats"',
      '  - AXStaticText = "2 items"',
      '  - [12] AXScrollBar = "0.5"',
      '    - [13] AXRow "Total" [actions=[press]]',
      '  - [14] AXRow "Total: 2" [actions=[press]]',
    ].join("\n");
    const { tend } = ready(windowOf(tree));
    expect(wordsOf(await look(tend, { text: 1 })).split("\n\n")[1]).toBe(
      [
        "Shopping",
        "Save",
        "Town: Porto",
        "one",
        "two",
        "Oats and rye (rolled) |  | 2",
        "2 items",
        "Total: 2",
      ].join("\n"),
    );
  });

  test("leaves out the text of a field the app marks as a password field", async () => {
    const page = tableMac(3);
    const { tend } = ready(page.answers);
    const said = wordsOf(await look(tend, { text: 1 }));
    expect(said).toContain("Item 3 | Porto | 6 | open");
    expect(said).not.toContain("Address");
    expect(said).toContain("Password");
    expect(said).not.toContain(TABLES_SECRET);
  });

  /** Three parts, each about as long as one can be. */
  const LONG = ["a", "b", "c"]
    .flatMap((letter) => Array.from({ length: 8 }, () => letter.repeat(3_500)))
    .map((words) => `- AXStaticText = "${words}"`)
    .join("\n");

  test("is given part by part, from one reading, and anew from its start", async () => {
    const { mac, tend } = ready(windowOf(LONG, [], { truncated: true }));
    const first = wordsOf(await look(tend, { text: 1 }));
    expect(first).toContain("could not be read to its end");
    expect(first).not.toContain("the window goes on");
    expect(first).toContain("part 1 of 3");
    expect(first).toContain("text: 2");
    expect(wordsOf(await look(tend, { text: 2 }))).toContain("bbb");
    const last = wordsOf(await look(tend, { text: 3 }));
    expect(last).toContain("ccc");
    expect(last).not.toContain("text: 4");
    expect(last).toContain("the window goes on");
    for (const text of [0, 1.5, 4])
      expect(wordsOf(await look(tend, { text }))).toContain("has 3 parts");
    expect(readings(mac)).toHaveLength(1);
    await look(tend, { text: 1 });
    expect(readings(mac)).toHaveLength(2);
  });

  test("is kept while the Tendy thinks about a part of it", async () => {
    const { g, mac, tend } = ready(windowOf(LONG));
    await look(tend, { text: 1 });
    g.clock.advance(120_000);
    await g.settle();
    expect(mac.rows.at(-1)).toEqual([]);
    expect(wordsOf(await look(tend, { text: 2 }))).toContain("bbb");
    expect(readings(mac)).toHaveLength(1);
  });

  test.each<[string, (all: ReturnType<typeof ready>) => unknown]>([
    ["gave the Mac back", ({ tend }) => tend.call("computer.giveBack", {})],
    [
      "left the Mac alone for five minutes",
      async ({ g, mac }) => {
        g.clock.advance(5 * 60_000);
        for (let turn = 0; turn < 200 && mac.running().length > 0; turn += 1)
          await Promise.resolve();
      },
    ],
  ])(
    "never goes on with another reading: once the Tendy %s, it starts again at the first part",
    async (_when, change) => {
      const all = ready(windowOf(LONG));
      await look(all.tend, { text: 1 });
      await change(all);
      const answer = await look(all.tend, { text: 2 });
      expect(answer).toMatchObject({ refusal: { kind: { kind: "gone" } } });
      expect(wordsOf(answer)).toContain("Start again with text: 1");
      expect(readings(all.mac)).toHaveLength(1);
      expect(wordsOf(await look(all.tend, { text: 1 }))).toContain("aaa");
    },
  );

  test("is not kept past a Stop, also once the person has written again", async () => {
    const { g, mac, tend } = ready(windowOf(LONG));
    if (tend.caller.kind !== "tendy") throw new Error("no Tendy");
    const { tendy } = tend.caller.who;
    await look(tend, { text: 1 });
    await mac.press(tendy);
    await g.settle();
    g.clock.advance(1_000);
    g.words.say(tendy, {
      line: "go on",
      answered: null,
      at: new Date(g.clock.now()).toISOString(),
      how: { kind: "typed", from: "here" },
    } as Parameters<typeof g.words.say>[1]);
    expect(wordsOf(await look(tend, { text: 2 }))).toContain(
      "Start again with text: 1",
    );
  });

  test("holds a text of many lines, and one line longer than a part, to the last word", async () => {
    const wanted = [
      ...Array.from(
        { length: 900 },
        (_, at) => `${at + 1}  a line of a letter, and what it says of oats`,
      ),
      Array.from({ length: 12_000 }, (_, at) => `word${at}`).join(" "),
      "",
      "the end",
    ].join("\n");
    const { tend } = ready(windowOf(`- [1] AXTextArea = "${wanted}"`));
    const parts: string[] = [];
    for (let part = 1, more = true; more; part += 1) {
      const said = wordsOf(await look(tend, { text: part }));
      parts.push(said.slice(said.indexOf("\n\n") + 2).replace(/\n\n$/, ""));
      more = said.includes(`text: ${part + 1}`);
    }
    expect(parts.length).toBeGreaterThan(3);
    for (const part of parts) expect(part.length).toBeLessThan(30_100);
    expect(parts.join("").replaceAll("\n", "")).toBe(
      wanted.replaceAll("\n", ""),
    );
    expect(parts[0]!.split("\n")[455]).toBe(wanted.split("\n")[455]);
  });

  test("of a page says that one which builds only the rows in view gives only those", async () => {
    const page = ready(tableMac(5).answers);
    expect(wordsOf(await look(page.tend, { text: 1 }))).toContain(
      "builds only the rows in view",
    );
    for (const answers of [
      windowOf('- AXStaticText = "Oats"'),
      tableMac(900).answers,
    ])
      expect(
        wordsOf(await look(ready(answers).tend, { text: 1 })),
      ).not.toContain("builds only");
  });

  test("leaves it out as a look does", async () => {
    const tree = [
      '- [1] AXSecureTextField "Password" = "hunter2',
      'hunter2"',
      '  - AXStaticText "hunter2"',
      '  - [2] AXGroup "hunter2"',
      '- [3] AXTextField "Code" = "hunter2"',
      '    - AXStaticText = "hunter2"',
      '- AXStaticText = "Oats"',
    ].join("\n");
    const { tend } = ready(
      windowOf(tree, [
        {
          element_token: "s00000001:3",
          role: "AXTextField",
          is_password: true,
        },
      ]),
    );
    for (const answer of [await look(tend), await look(tend, { text: 1 })]) {
      const said = wordsOf(answer);
      expect(said).not.toContain("hunter2");
      expect(said).toContain("Password");
      expect(said).toContain("Oats");
    }
  });

  test.each<[string, (all: ReturnType<typeof ready>) => unknown, string]>([
    [
      "the person leaves the app out",
      ({ g }) => g.choose("overlay.excluded", "Notes"),
      "leaves that app out",
    ],
    [
      "the person no longer allows the app",
      ({ g }) => g.choose("overlay.allowed", []),
      'has not allowed "Notes" yet',
    ],
    [
      "an Open or Save panel is up",
      ({ mac }) => mac.now({ panel: "up" }),
      "Open or Save panel",
    ],
    [
      "the person pressed Stop",
      async ({ g, mac, tend }) => {
        if (tend.caller.kind === "tendy")
          await mac.press(tend.caller.who.tendy);
        await g.settle();
      },
      "pressed Stop",
    ],
  ])(
    "is refused once %s, also a part that was read before",
    async (_when, change, says) => {
      const all = ready(windowOf(LONG));
      await look(all.tend, { text: 1 });
      await change(all);
      for (const text of [2, 1])
        expect(wordsOf(await look(all.tend, { text }))).toContain(says);
      expect(readings(all.mac)).toHaveLength(1);
    },
  );

  test("leaves the elements of the latest look as they are", async () => {
    const { mac, tend } = ready(tableMac(5).answers);
    await look(tend);
    await look(tend, { text: 1 });
    const [first, second] = readings(mac);
    expect(second!.input.session).not.toBe(first!.input.session);
    expect(
      (
        await tend.call("computer.click", {
          window: 7,
          element: "s00000001:6",
        })
      ).kind,
    ).toBe("done");
  });

  test("ends where the reading ended when the window is longer than one reading, and says what helps", async () => {
    const { tend } = ready(tableMac(900).answers);
    const said = wordsOf(await look(tend, { text: 1 }));
    expect(said).toContain("Item 450 | Porto | 1347 | open");
    expect(said).not.toContain("Item 900 |");
    expect(said).toContain("the window goes on");
    expect(said).toContain("its own search, filter or pages");
    expect(said).not.toMatch(DRIVERS);
  });

  test("is kept up to twenty parts, and says that it is no more than that", async () => {
    const rows = Array.from(
      { length: 700 },
      (_, at) => `- AXStaticText = "${at + 1} ${"x".repeat(1_000)}"`,
    ).join("\n");
    const { tend } = ready(windowOf(rows, [], { truncated: true }));
    expect(wordsOf(await look(tend, { text: 1 }))).toContain(
      "part 1 of 20 of its text, which could not be read to its end",
    );
    const last = wordsOf(await look(tend, { text: 20 }));
    expect(last).toContain("One reading keeps no more text than this");
    expect(last).toContain("the window goes on");
    expect(last).not.toContain("The time for");
    expect(wordsOf(await look(tend, { text: 21 }))).toContain("has 20 parts");
  });

  test("that ended at the most rows of one reading does not speak of time", async () => {
    const { tend } = ready(
      windowOf('- AXStaticText = "Oats"', [], {
        truncated: true,
        truncation_reason: "node_budget",
      }),
    );
    const said = wordsOf(await look(tend, { text: 1 }));
    expect(said).toContain("One reading takes no more rows than this");
    expect(said).toContain("the window goes on");
    expect(said).not.toContain("time");
  });

  test("keeps its last row whole where the driver stopped, and says why it did", async () => {
    const tree = [
      '- AXStaticText = "Oats"',
      '- AXStaticText = "Milk"',
      "",
      "⚠️ PARTIAL TREE: the application stopped answering its accessibility API after 2 node(s).",
    ].join("\n");
    const { tend } = ready(
      windowOf(tree, [], {
        truncated: true,
        truncation_reason: "app_unresponsive",
      }),
    );
    const said = wordsOf(await look(tend, { text: 1 }));
    expect(said).toContain("\n\nOats\nMilk\n\nThe app stopped answering here");
    expect(said).not.toMatch(DRIVERS);
  });

  test("says so when there is none, and why where that is known", async () => {
    const none = ready(windowOf("- [1] AXWindow"));
    expect(wordsOf(await look(none.tend, { text: 1 }))).toContain(
      "No text could be read",
    );
    const locked = ready(
      windowOf("", [], { degraded: true, degraded_reason: "screen_locked: x" }),
    );
    expect(wordsOf(await look(locked.tend, { text: 1 }))).toContain(
      "screen is locked",
    );
  });

  test("is not asked for together with find", async () => {
    const { mac, tend } = ready(tableMac(5).answers);
    expect((await look(tend, { text: 1, find: "Porto" })).kind).toBe("refused");
    expect(readings(mac)).toEqual([]);
  });
});

describe("the time of a look, with all its waiting and reading", () => {
  /** A machine that asks from afar has given up by then. */
  const FAR_MS = 45_000;
  /** The driver takes the time it says, and its page is late for so long. */
  const slowly = (rows: number, lateFor = 0) => {
    const page = tableMac(rows);
    const all: ReturnType<typeof ready> = ready((asked) => {
      const { clock } = all.g;
      const before = page.ms();
      const isLate = clock.now() < began + lateFor;
      const read = page.answers(asked);
      clock.advance(page.ms() - before);
      if (!isLate || asked.tool !== "get_window_state" || read === "never")
        return read;
      return {
        ...read,
        structuredContent: {
          ...(read.structuredContent as object),
          web_content_pending: "late",
        },
      };
    });
    const began = all.g.clock.now();
    const took = async (more: { readonly [key: string]: Json }) => {
      const from = all.g.clock.now();
      const said = wordsOf(await inTime(all.g, look(all.tend, more)));
      return { said, ms: all.g.clock.now() - from };
    };
    return { ...all, took };
  };

  test.each([
    ["a text", 900, 0, { text: 1 }],
    ["a text of a page that is late", 900, 1_000, { text: 1 }],
    ["a look for a word", 900, 0, { find: "Item 900" }],
    ["a look for a word in a page that is late", 900, 1_000, { find: "Oats" }],
    ["a look", 900, 1_000, {}],
  ] as const)("%s is answered in time", async (_what, rows, lateFor, more) => {
    const { took } = slowly(rows, lateFor);
    const { said, ms } = await took(more);
    expect(ms).toBeLessThan(FAR_MS - 10_000);
    expect(said).not.toContain("Try again in a moment");
  });

  test("a word that is not found in that time was not searched for further down, and that is said", async () => {
    const { took } = slowly(900);
    const { said } = await took({ find: "Item 900" });
    expect(said).toContain("was not searched");
    expect(said).toContain("its own search, filter or pages");
    expect(said).not.toContain("text: 1");
    const { said: found } = await took({ find: "Item 300" });
    expect(found).toContain('AXStaticText = "Item 300"');
  });

  const turns = async () => {
    for (let turn = 0; turn < 400; turn += 1) await Promise.resolve();
  };

  test("the wait for the driver's turn counts, and the reading gets what is left", async () => {
    const page = tableMac(900);
    let isHung = true;
    const { g, mac, tend } = ready((asked) =>
      asked.tool === "get_window_state" && isHung
        ? "never"
        : page.answers(asked),
    );
    const other = g.wear("driver");
    allows(g, other, ["Notes"]);
    void look(other);
    await turns();
    expect(readings(mac)).toHaveLength(1);
    const reading = look(tend, { text: 1 });
    await turns();
    isHung = false;
    g.clock.advance(20_000);
    expect(wordsOf(await reading)).toContain("Item 100 |");
    expect(readings(mac).at(-1)!.input.timeout_ms).toBe(9_000);
  });

  /** Another Tendy's look comes first and takes the driver so long. */
  const behind = async (ms: number, answers: Answers = calmMac) => {
    let isFirst = true;
    const all: ReturnType<typeof ready> = ready((asked) => {
      if (asked.tool === "get_window_state" && isFirst) {
        isFirst = false;
        all.g.clock.advance(ms);
      }
      return answers(asked);
    });
    const other = all.g.wear("driver");
    allows(all.g, other, ["Notes"]);
    void look(other);
    return all;
  };

  test("too little time for any rows is told of as none", async () => {
    const { mac, tend } = await behind(28_500);
    expect(wordsOf(await look(tend, { text: 1 }))).toContain(
      "so nothing was read. Try again",
    );
    expect(readings(mac)).toHaveLength(1);
  });

  test("what an act did is read however long the act took", async () => {
    let g: Garden | null = null;
    const all = ready((asked) => {
      if (asked.tool === "press_key") g!.clock.advance(19_000);
      return asked.input.since === undefined
        ? calmMac(asked)
        : text("read", {
            snapshot_id: "s00000002",
            since_status: "diff",
            tree_diff: '+ [2] AXButton "Undo"',
          });
    });
    g = all.g;
    await look(all.tend);
    let isSlow = true;
    all.mac.helpedBy(({ action }) => {
      if (action === "window" && isSlow) {
        isSlow = false;
        all.g.clock.advance(9_900);
      }
      return undefined;
    });
    const pressing = all.tend.call("computer.key", {
      window: 7,
      keys: ["down"],
    });
    await turns();
    expect(wordsOf(await pressing)).toContain("Undo");
  });

  test("a driver that is busy for longer is told of, and nothing is read later", async () => {
    const { g, mac, tend } = ready((asked) =>
      asked.tool === "get_window_state" ? "never" : calmMac(asked),
    );
    let answer: Answer | null = null;
    void look(tend, { text: 1 }).then((said) => (answer = said));
    await turns();
    g.clock.advance(31_900);
    await turns();
    expect(answer).toBeNull();
    g.clock.advance(200);
    await turns();
    expect(wordsOf(answer!)).toContain("so nothing was read. Try again");
    expect(readings(mac)).toHaveLength(1);
  });

  test("what a look read first is shown when reading it once more does not end", async () => {
    const page = tableMac(450);
    const { g, mac, tend } = ready((asked) =>
      asked.tool === "get_window_state" && asked.input.timeout_ms !== undefined
        ? "never"
        : page.answers(asked),
    );
    const looking = look(tend);
    await turns();
    g.clock.advance(32_000);
    const said = wordsOf(await looking);
    expect(said).toContain('AXStaticText = "Item 10"');
    expect(said).toContain("Some rows are missing");
    expect(readings(mac)).toHaveLength(2);
  });
});
