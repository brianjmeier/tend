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
  text,
  type Answers,
  type PlayedMac,
} from "./fixtures";
import { openDriver } from "./driver";
import computer from "./index";

const played: PlayedMac[] = [];
afterEach(() => {
  for (const mac of played.splice(0)) expect(mac.misfits).toEqual([]);
});

const SECRET = "hunter2";
type Element = { readonly [key: string]: Json };
type Read = {
  readonly rows: readonly string[];
  readonly elements?: readonly Element[];
  readonly facts?: { readonly [key: string]: Json };
  /** Holds a picture alone. */
  readonly isBare?: true;
};

/** A window as it is at a look, and after each act since. */
const ready = (look: Read, ...after: readonly Read[]) => {
  let taken = 0;
  const answers: Answers = (asked) => {
    if (asked.tool !== "get_window_state") return calmMac(asked);
    const isDiff = asked.input.since !== undefined;
    const {
      rows,
      elements = [],
      facts = {},
    } = isDiff ? after[Number(String(asked.input.since).slice(-1)) - 1]! : look;
    taken = isDiff ? taken + 1 : 1;
    const id = `s${String(taken).padStart(8, "0")}`;
    if (!isDiff && look.isBare === true)
      return text("Screenshot only.", { snapshot_id: id });
    return text([`window_id=7 pid=70`, ...rows].join("\n"), {
      snapshot_id: id,
      screenshot_width: 640,
      screenshot_height: 400,
      window_bounds: { x: 0, y: 0, width: 640, height: 400 },
      elements: elements.map(({ at, ...one }) => ({
        element_token: `${id}:${String(at)}`,
        frame: { x: 10, y: 10, w: 100, h: 20 },
        ...one,
      })),
      ...(isDiff
        ? { since_status: "diff", tree_diff: rows.join("\n") }
        : { tree_markdown: rows.join("\n") }),
      ...facts,
    });
  };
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
  const does = async (tool: string, more: Element = {}) =>
    wordsOf(
      await inTime(g, tend.call(`computer.${tool}`, { window: 7, ...more })),
    );
  /** The same driver, asked as Tend's own code asks it. */
  const driver = async () => {
    const opened = await openDriver(
      tend.world,
      "/opt/tend/cua-driver",
      () => {},
    );
    if (typeof opened === "string") throw new Error(opened);
    return opened;
  };
  return { mac, does, driver };
};

const wordsOf = (answer: Answer): string => {
  if (answer.kind !== "done") return JSON.stringify(answer);
  const told = answer.done[MCP_PROXY_RESULT] as
    { readonly content: readonly { readonly text?: string }[] } | undefined;
  return told === undefined
    ? String(answer.done.said)
    : told.content.map((one) => one.text ?? "").join("\n");
};

const LOGIN: Read = {
  rows: [
    '- [0] AXWindow "Sign in"',
    '  - [1] AXTextField "Name" = "Ana"',
    `  - [2] AXTextField "Password" = "${SECRET}"`,
    `    - [3] AXGroup "${SECRET}"`,
    `      - AXStaticText = "${SECRET}"`,
    '  - [4] AXButton "Sign in"',
  ],
  facts: {
    observations: [{ role: "AXStaticText", value: SECRET, parent_index: 3 }],
  },
  elements: [
    { at: 0, role: "AXWindow" },
    { at: 1, role: "AXTextField" },
    { at: 2, role: "AXTextField", is_password: true, value: SECRET },
    { at: 3, role: "AXGroup", parent_index: 2, title: SECRET },
    { at: 4, role: "AXButton" },
  ],
};
const KEY = { keys: ["tab"] };

describe("the text of a field the app marks as a password field is left out", () => {
  test.each([
    ["look", {}],
    ["look", { text: 1 }],
    ["look", { find: "Password" }],
    ["scroll", { x: 100, y: 100, direction: "down" }],
  ] as const)("by computer.%s %j", async (tool, more) => {
    const { does } = ready(LOGIN);
    await does("look");
    const said = await does(tool, more);
    expect(said).toContain("Sign in");
    expect(said).not.toContain(SECRET);
  });

  test.each<[string, Read]>([
    [
      "one way",
      {
        rows: [`~ [2] AXTextField "Password" = "${SECRET}`, `${SECRET}"`],
        elements: [{ at: 2, role: "AXTextField", is_password: true }],
      },
    ],
    [
      "another way",
      {
        rows: [
          `+ [4] AXGroup "${SECRET}"`,
          `+ AXStaticText = "${SECRET}"`,
          `~ [3] AXGroup "${SECRET}"`,
          `- [3] AXGroup "${SECRET}"`,
          `- AXStaticText "${SECRET}"`,
          `+ [8] AXGroup "${SECRET}"`,
        ],
        elements: [
          { at: 4, role: "AXGroup", parent_index: 2, title: SECRET },
          { at: 3, role: "AXGroup", parent_index: 2, title: SECRET },
        ],
      },
    ],
    ["a third way", { rows: [`+ ${SECRET}`, `~ ${SECRET} (${SECRET})`] }],
  ])("after an act that changed the window %s", async (_what, change) => {
    const { does } = ready(LOGIN, change);
    await does("look");
    const said = await does("key", KEY);
    expect(said).toContain("What changed");
    expect(said).not.toContain(SECRET);
  });

  test("after acts that moved it", async () => {
    const { does } = ready(
      LOGIN,
      {
        rows: ['+ [1] AXStaticText "Wrong name"', "reindexed: [1-4] -> [2-5]"],
        elements: [{ at: 1, role: "AXStaticText", parent_index: 0 }],
      },
      {
        rows: [
          `+ [5] AXGroup "${SECRET}"`,
          '~ [2] AXTextField "Name" = "Eva"',
          `- [4] AXGroup "${SECRET}"`,
        ],
        elements: [
          { at: 5, role: "AXGroup", parent_index: 3, title: SECRET },
          { at: 2, role: "AXTextField", parent_index: 0 },
        ],
      },
    );
    await does("look");
    expect(await does("key", KEY)).toContain("Wrong name");
    const said = await does("key", KEY);
    expect(said).toContain('AXTextField "Name" = "Eva"');
    expect(said).not.toContain(SECRET);
  });

  test("after acts that moved much", async () => {
    const inIt: Read = {
      rows: [`+ [9] AXGroup "${SECRET}"`],
      elements: [{ at: 9, role: "AXGroup", parent_index: 8, title: SECRET }],
    };
    const { does } = ready(
      LOGIN,
      {
        ...inIt,
        rows: [
          ...inIt.rows,
          "reindexed: more shifted ranges not listed; pass full_output or omit since for a fresh index.",
        ],
      },
      inIt,
    );
    await does("look");
    for (const _ of [1, 2]) {
      const said = await does("key", KEY);
      expect(said).toContain("What changed");
      expect(said).not.toContain(SECRET);
    }
  });

  test("after an act in another kind of window", async () => {
    const { does } = ready(
      { rows: ['- AXSecureTextField "Password"', '- AXStaticText "Sign in"'] },
      { rows: [`+ AXStaticText = "${SECRET}"`] },
    );
    await does("look");
    const said = await does("key", KEY);
    expect(said).toContain("+ AXStaticText (text not shown)");
    expect(said).not.toContain(SECRET);
  });

  test("after a value was set", async () => {
    const { mac, does } = ready(LOGIN, { rows: [] });
    await does("look");
    let isSet = false;
    mac.fieldIs(() => (isSet ? "secure" : "same"));
    mac.fieldHolds(() => {
      isSet = true;
      return SECRET;
    });
    const said = await does("set", { element: "s00000001:1", value: "Eva" });
    expect(said).not.toContain(SECRET);
  });

  test("to anything behind the driver", async () => {
    const { mac, does, driver } = ready(
      LOGIN,
      {
        rows: [`+ [5] AXGroup "${SECRET}"`, `+ AXStaticText = "${SECRET}"`],
        elements: [
          { at: 5, role: "AXGroup", parent_index: 2, title: SECRET },
          { at: 2, role: "AXTextField", is_password: true, label: SECRET },
        ],
        facts: { focused_element: `AXTextField "Password" = "${SECRET}"` },
      },
      {
        rows: [`+ [5] AXGroup "${SECRET}"`],
        elements: [{ at: 5, role: "AXGroup", parent_index: 2, title: SECRET }],
      },
    );
    await does("look");
    expect(mac.misfits).toEqual([]);
    const { call } = await driver();
    const never = new AbortController().signal;
    const read = async (more: Element) =>
      JSON.stringify(
        await call(
          "get_window_state",
          { pid: 70, window_id: 7, ...more },
          never,
          never,
        ),
      );
    const whole = await read({});
    expect(whole).toContain("Sign in");
    expect(whole).not.toContain(SECRET);
    expect(await read({ since: "s00000001" })).not.toContain(SECRET);
    expect(await read({ since: "sfffffff2" })).toContain("text not shown");
  });

  test("after a reading that held a picture alone", async () => {
    const { does, driver } = ready(
      { rows: [], isBare: true },
      {
        rows: [`+ [5] AXGroup "${SECRET}"`],
        elements: [{ at: 5, role: "AXGroup", parent_index: 2, title: SECRET }],
      },
    );
    await does("look");
    const { call } = await driver();
    const never = new AbortController().signal;
    const at = { pid: 70, window_id: 7 };
    await call("get_window_state", at, never, never);
    const { facts } = await call(
      "get_window_state",
      { ...at, since: "s00000001" },
      never,
      never,
    );
    expect(facts.tree_diff).toBe("+ [5] AXGroup (text not shown)");
  });

  test("after an act that brought it", async () => {
    const { does } = ready(
      { rows: ['- [0] AXButton "Sign in"'] },
      {
        rows: [
          `+ [1] AXSecureTextField "Password" = "${SECRET}"`,
          `+ AXStaticText = "${SECRET}"`,
        ],
        elements: [{ at: 1, role: "AXSecureTextField" }],
      },
      {
        rows: [`+ [2] AXGroup "${SECRET}"`, `+ AXStaticText = "${SECRET}"`],
        elements: [{ at: 2, role: "AXGroup", parent_index: 1, title: SECRET }],
      },
    );
    await does("look");
    for (const _ of [1, 2]) {
      const said = await does("key", KEY);
      expect(said).toContain("What changed");
      expect(said).not.toContain(SECRET);
    }
  });
});

describe("in a window with such a field", () => {
  test("what changed elsewhere is told in its words", async () => {
    const { does } = ready(LOGIN, {
      rows: [
        '+ [5] AXStaticText "Wrong password"',
        '+ AXStaticText = "Elsewhere"',
        '~ [1] AXTextField "Name" = "Eva"',
        '- [4] AXButton "Sign in"',
      ],
      elements: [
        { at: 5, role: "AXStaticText", parent_index: 0 },
        { at: 1, role: "AXTextField", parent_index: 0 },
      ],
    });
    await does("look");
    const said = await does("key", KEY);
    expect(said).toContain('+ AXStaticText "Wrong password"');
    expect(said).toContain('~ AXTextField "Name" = "Eva"');
    expect(said).toContain('- AXButton "Sign in"');
    expect(said).toContain("+ AXStaticText (text not shown)");
    expect(said).not.toContain("Elsewhere");
  });

  test("what came in its place is told in its words", async () => {
    const { does } = ready(LOGIN, {
      rows: [
        '+ [2] AXStaticText "Welcome, Ana"',
        '- [2] AXTextField "Password" = "x"',
      ],
      elements: [{ at: 2, role: "AXStaticText", parent_index: 0 }],
    });
    await does("look");
    const said = await does("key", KEY);
    expect(said).toContain('+ AXStaticText "Welcome, Ana"');
    expect(said).toContain("- a password field (value not shown)");
  });

  test("an Open or Save panel is still known", async () => {
    const { does } = ready(LOGIN, {
      rows: ['+ AXSheet "Open" [id=open-panel]', '+ [5] AXRow "plan.txt"'],
      elements: [{ at: 5, role: "AXRow" }],
    });
    await does("look");
    const said = await does("key", KEY);
    expect(said).toContain("Open or Save panel");
    expect(said).not.toContain("plan.txt");
  });
});
