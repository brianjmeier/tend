import { describe, expect, test } from "bun:test";
import { calmMac, onLinux, PICTURE, type Answers } from "./fixtures";

const NOT_TOLD = "Its app tells nothing of this window, so nothing was done.";
const UNTOLD = {
  untold: {
    window_title: "Shopping",
    window_bounds: { x: 100, y: 50, width: 640, height: 400 },
  },
};
/** Whatever is done from behind is asked for in one of these. */
const BEFORE = ["tells", "act", "set", "scroll", "places"];

/** A desktop where the app's own process tells of its window for so many questions, and of nothing after that. The driver goes on answering with the rows of another program all the same. */
const tellsFor = (questions: number, answers: Answers = calmMac) => {
  let left = questions;
  const desktop = onLinux(answers, ({ action }) => {
    if (!BEFORE.includes(String(action))) return undefined;
    left -= 1;
    if (left >= 0) return undefined;
    return action === "tells" ? UNTOLD : { sent: false, words: NOT_TOLD };
  });
  /** What the driver was asked to do or to read in a window. */
  const driven = () =>
    [...desktop.mac.asked, ...desktop.mac.after]
      .map(({ tool }) => tool)
      .filter((tool) => tool !== "list_windows");
  return { ...desktop, driven };
};
const element = "s00000001:1";
/** Where the look shows Add. */
const ON_ADD = { x: 120, y: 60 };
const BESIDE = { x: 400, y: 300 };

describe("a window on Linux that its own process tells nothing of", () => {
  test("is seen without rows, with its picture and the reason, and the driver is not asked", async () => {
    const { look, driven } = tellsFor(0);
    const { text, pictures } = await look();
    expect(pictures).toEqual([PICTURE.data]);
    expect(text).toContain('Notes: "Shopping"');
    expect(text).toContain(
      "tells nothing of this window, or not which of its windows it is",
    );
    expect(text).not.toMatch(/Add|Row \[N\]|s0000/);
    expect(driven()).toEqual([]);
  });

  test("shows no rows either when it stopped telling while they were read", async () => {
    const { look, driven } = tellsFor(1);
    const { text, pictures } = await look();
    expect(driven()).toEqual(["get_window_state"]);
    expect(pictures).toEqual([PICTURE.data]);
    expect(text).toContain("tells nothing of this window");
    expect(text).not.toMatch(/Add|Row \[N\]|s0000/);
  });

  test("is not acted in from behind, by a point, a row or a menu, and the driver hears of none", async () => {
    for (const [tool, input] of [
      ["click", ON_ADD],
      ["click", { element }],
      ["scroll", { ...ON_ADD, direction: "down", notches: 2 }],
      ["scroll", { element, direction: "down", notches: 2 }],
      ["set", { element, value: "3" }],
      ["menu", { path: ["File", "Export"] }],
    ] as const) {
      const { tend, look, driven } = tellsFor(2);
      await look();
      const answer = await tend.call(
        `computer.${tool}` as never,
        { window: 7, ...input } as never,
      );
      expect([tool, answer]).toMatchObject([
        tool,
        { kind: "refused", refusal: { why: NOT_TOLD } },
      ]);
      expect(driven()).toEqual(["get_window_state"]);
    }
  });

  test("is clicked by a point of its picture once a Tendy took over, by the helper alone", async () => {
    const { mac, tend, look, driven } = tellsFor(0);
    await look();
    const behind = await tend.call("computer.click", { window: 7, ...ON_ADD });
    expect(behind).toMatchObject({
      refusal: { why: expect.stringContaining("computer.takeOver") },
    });
    await tend.call("computer.takeOver", { why: "adding oat milk" });
    await tend.call("computer.click", { window: 7, ...ON_ADD });
    expect(mac.questions).toContainEqual(
      expect.objectContaining({ action: "pointer", does: "click" }),
    );
    expect(driven()).toEqual([]);
  });

  test("tells nothing of what an action changed once it stopped telling", async () => {
    const { tend, look } = tellsFor(3, (asked) => {
      const answer = calmMac(asked);
      return asked.input.since === undefined || answer === "never"
        ? answer
        : {
            ...answer,
            structuredContent: {
              snapshot_id: "s00000002",
              since_status: "diff",
              tree_diff: '+ [9] button "Hidden plan"',
            },
          };
    });
    await look();
    const said = JSON.stringify(
      await tend.call("computer.click", { window: 7, element }),
    );
    expect(said).toContain("tells nothing of this window");
    expect(said).not.toContain("Hidden plan");
  });
});

describe("a click at a point from behind on Linux", () => {
  test("goes to the row the look showed there, since the driver would look for the point in the app's other windows too", async () => {
    const { mac, tend, look } = tellsFor(99);
    await look();
    const answer = await tend.call("computer.click", { window: 7, ...ON_ADD });
    expect(answer.kind).toBe("done");
    const click = mac.asked.find(({ tool }) => tool === "click")!;
    expect(click.input).toMatchObject({ window_id: 7, element_token: element });
    expect(click.input).not.toHaveProperty("x");
    expect(click.input).not.toHaveProperty("coordinate_frame");
  });

  test("does nothing where the look showed no row, and says what to do", async () => {
    const { tend, look, driven } = tellsFor(99);
    await look();
    const answer = await tend.call("computer.click", { window: 7, ...BESIDE });
    expect(answer).toMatchObject({
      kind: "refused",
      refusal: { why: expect.stringContaining("computer.takeOver") },
    });
    expect(driven()).toEqual(["get_window_state"]);
  });
});

describe("two windows of an app at one place on Linux", () => {
  const ELEMENTS = ["Add", "Name", "Remove", "Other"].map((label, at) => ({
    ...{ element_token: `s00000001:${at}`, role: "button", label },
    frame: { x: 200, y: 100 + 40 * (at % 2), w: 40, h: 20 },
  }));
  /** The driver tells both together, each under a row of its own. */
  const mixed =
    (rows: readonly string[]): Answers =>
    (asked) => {
      const answer = calmMac(asked);
      return asked.tool !== "get_window_state" || answer === "never"
        ? answer
        : {
            ...answer,
            structuredContent: {
              ...(answer.structuredContent as { [key: string]: never }),
              elements: ELEMENTS,
              tree_markdown: rows.join("\n"),
            },
          };
    };
  const SHOPPING = ['  - [0] button "Add"', '  - [1] button "Name"'];
  const RECIPES = ['  - [2] button "Remove"', '  - [3] button "Other"'];
  const both = (first: string, second: string) => [
    first,
    ...SHOPPING,
    second,
    ...RECIPES,
  ];
  const lookAt = async (rows: readonly string[], among: object) => {
    const desktop = onLinux(mixed(rows), ({ action }) =>
      action === "tells" ? { goes: true, guarded: false, among } : undefined,
    );
    return { ...desktop, ...(await desktop.look()) };
  };

  test("the one in front shows its own rows and none of the other, however the driver writes a window", async () => {
    for (const [first, second] of [
      ['- frame = "Shopping" @(1,2) 3x4', '- frame = "Recipes" @(1,2) 3x4'],
      ['- [7] frame "Shopping" [x]', '- [8] frame "Recipes" [x]'],
    ] as const) {
      const rows = both(first, second);
      const front = await lookAt(rows, {
        name: "Shopping",
        alike: 1,
        at: 0,
        of: 2,
      });
      expect(front.text).toContain(SHOPPING.join("\n"));
      expect(front.text).not.toMatch(/Recipes|Remove|Other/);
      const other = await lookAt(rows, {
        name: "Recipes",
        alike: 1,
        at: 1,
        of: 2,
      });
      expect(other.text).toContain(RECIPES.join("\n"));
      expect(other.text).not.toMatch(/Add|Name/);
    }
  });

  test("a row of the other one is none to act on", async () => {
    const rows = both('- frame = "Shopping"', '- frame = "Recipes"');
    const { tend } = await lookAt(rows, {
      name: "Shopping",
      alike: 1,
      at: 0,
      of: 2,
    });
    for (const [element, kind] of [
      ["s00000001:0", "done"],
      ["s00000001:2", "refused"],
    ] as const)
      expect(
        (await tend.call("computer.click", { window: 7, element })).kind,
      ).toBe(kind);
  });

  test("two of one name are told apart by their order, and only when all are there", async () => {
    const rows = both('- frame = "Shopping"', '- frame = "Shopping"');
    const second = { name: "Shopping", alike: 2, at: 1, of: 2 };
    const { text } = await lookAt(rows, second);
    expect(text).toContain(RECIPES.join("\n"));
    expect(text).not.toMatch(/"(Add|Name)"/);
    for (const some of [rows.slice(0, 3), rows.slice(1), [...rows, rows[0]!]]) {
      const { text } = await lookAt(some, second);
      expect(text).toContain("could not be told from those");
      expect(text).not.toMatch(/"(Add|Name|Remove|Other)"/);
    }
  });

  test("the one whose rows cannot be told from the other's has none, and says no more than that", async () => {
    const { look } = onLinux(calmMac, ({ action }) =>
      action === "tells"
        ? { untold: { ...UNTOLD.untold, is_covered: true } }
        : undefined,
    );
    const { text } = await look();
    expect(text).toContain("stands at about the same place");
    // It can be on another workspace, where nothing covers it.
    expect(text).not.toMatch(/Add|tells nothing|cover/);
  });
});
