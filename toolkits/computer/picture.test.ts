import { describe, expect, test } from "bun:test";
import type { Json } from "tend";
import { calmMac, onLinux, PICTURE, type Answers } from "./fixtures";

/** What the driver copied off the screen, with whatever lay on top. */
const SCREEN = "U0NSRUVO";

/** Every tool of the driver answers with a picture, as any may one day. */
const pictures: Answers = (asked) => {
  const answer = calmMac(asked);
  if (answer === "never") return answer;
  const content = Array.isArray(answer.content) ? answer.content : [];
  return {
    ...answer,
    content: [
      ...content.filter((one) => (one as { type?: Json }).type !== "image"),
      { type: "image", mimeType: "image/png", data: SCREEN },
    ],
  };
};

/** A Linux desktop whose helper answers that when it is asked for a picture. */
const linux = (picture: object | string) =>
  onLinux(pictures, ({ action }) =>
    action === "picture" ? picture : undefined,
  );

describe("the picture of a look on Linux", () => {
  test("is the one the helper took of the window alone, never one of the driver's", async () => {
    const { mac, look } = linux(PICTURE);
    expect((await look()).pictures).toEqual([PICTURE.data]);
    expect(mac.questions).toContainEqual(
      expect.objectContaining({ action: "picture", window: 7, pid: 70 }),
    );
    const reading = mac.asked.find((one) => one.tool === "get_window_state");
    expect(reading?.input.include_screenshot).toBe(false);
  });

  test("is missing, and the look says so, when the helper took none", async () => {
    const { tend, look } = linux("cannot say");
    const { text, pictures } = await look();
    expect(pictures).toEqual([]);
    expect(text).toContain("This look has no picture");
    // Nobody saw what is at that point.
    const click = await tend.call("computer.click", { window: 7, x: 4, y: 4 });
    expect(click.kind).toBe("refused");
  });

  test("names a dialog and a menu of the app that lie over the window, and what is grey", async () => {
    const { text } = await linux({
      ...PICTURE,
      plain: true,
      beside: [
        { kind: "dialog", window: 9, title: 'Moss\n"now"' },
        { kind: "menu", window: 10, title: "" },
      ],
    }).look();
    expect(text).toContain(
      `A dialog of this app, "Moss 'now'", lies over the window and is not in the picture. It is window 9: look at that one.`,
    );
    expect(text).toContain("A menu or a list of this app is open");
    expect(text).toContain("The grey parts of the picture");
    expect((await linux(PICTURE).look()).text).not.toMatch(/lies over|grey/);
  });
});

describe("where the cursor is in a look on Linux", () => {
  const FIELDS = [
    { role: "text", label: "Notes", y: 100 },
    { role: "password text", label: "Pin", y: 140 },
  ].map(({ y, ...one }, at) => ({
    ...one,
    element_token: `s00000001:${at}`,
    frame: { x: 200, y, w: 200, h: 20 },
  }));
  const ROWS = [
    '- frame = "Shopping"',
    '  - [0] text "Notes" [actions=[activate]]',
    '  - [1] password text "Pin" [actions=[activate]]',
  ];
  const fields: Answers = (asked) => {
    const answer = calmMac(asked);
    return asked.tool !== "get_window_state" || answer === "never"
      ? answer
      : {
          ...answer,
          structuredContent: {
            ...(answer.structuredContent as { [key: string]: Json }),
            elements: FIELDS,
            tree_markdown: ROWS.join("\n"),
          },
        };
  };
  const rowsWith = async (cursor: Json) => {
    const { look } = onLinux(fields, ({ action }) =>
      action === "picture" ? { ...PICTURE, cursor } : undefined,
    );
    return (await look()).text.split("\n");
  };
  const inNotes = {
    ...{ called: 'the text "Notes"', role: "text", name: "Notes" },
    ...{ x: 200, y: 100, w: 200, h: 20 },
  };

  test("is said in the row that has it, and in no other", async () => {
    const marked = (await rowsWith(inNotes)).filter((one) =>
      one.includes("has the cursor"),
    );
    expect(marked).toEqual([`${ROWS[1]} (has the cursor)`]);
  });

  test("is said of a password row as well", async () => {
    const rows = await rowsWith({
      ...{ called: 'the password text "Pin"', role: "password text" },
      ...{ name: "Pin", x: 200, y: 140, w: 200, h: 20 },
    });
    expect(rows).toContain(`${ROWS[2]} (has the cursor)`);
  });

  test("is said above the rows when it is in something that has none", async () => {
    for (const other of [
      { called: 'the list item "Fern"', role: "list item", name: "Fern" },
      { called: 'the text "Moss"', role: "text", name: "Moss" },
    ]) {
      const rows = await rowsWith({ ...inNotes, ...other });
      expect(rows).toContain(
        `The cursor is in ${other.called}, which has no row here.`,
      );
      expect(rows.join()).not.toContain("has the cursor");
    }
  });

  test("is not said when the app does not tell or the window is not in front", async () => {
    expect((await rowsWith(null)).join()).not.toMatch(/cursor/);
  });
});

describe("a window on Linux that nobody can see", () => {
  const hidden = (old: boolean) => ({ hidden: true, old, beside: [] });
  const element = "s00000001:1";
  const POINTERS = [
    ["click", { element }],
    ["scroll", { element, direction: "down", notches: 3 }],
    ["drag", { x: 4, y: 4, toX: 9, toY: 9 }],
  ] as const;

  test("has no picture, and the look says why at its top, once", async () => {
    for (const old of [false, true]) {
      const { text, pictures } = await linux(hidden(old)).look();
      expect(pictures).toEqual([]);
      expect(text.split("\n")[1]).toContain(
        "Nothing of this window is on the screen",
      );
      expect(text.match(/Nothing of this window/g)).toHaveLength(1);
      expect(text.includes("may be old")).toBe(old);
    }
  });

  test("is raised by the first click, scroll or drag in front, and nothing in it is pressed", async () => {
    for (const [tool, input] of POINTERS) {
      const { mac, tend, look } = linux(hidden(false));
      await look();
      await tend.call("computer.takeOver", { why: "adding oat milk" });
      const asked = mac.questions.length;
      const answer = await tend.call(
        `computer.${tool}` as never,
        { window: 7, ...input } as never,
      );
      expect(answer).toMatchObject({
        refusal: { why: expect.stringContaining("Look again") },
      });
      const since = mac.questions.slice(asked);
      expect(since).toContainEqual(expect.objectContaining({ raise: true }));
      expect(since).not.toContainEqual(
        expect.objectContaining({ action: "pointer" }),
      );
    }
  });

  test("is not acted in by rows that may be old, and is by those of an app that says what is so", async () => {
    for (const old of [false, true]) {
      const { tend, look } = linux(hidden(old));
      await look();
      for (const [tool, input] of [
        ["click", { element }],
        ["type", { element, text: "oat milk" }],
        ["set", { element, value: "oat milk" }],
      ] as const) {
        const answer = await tend.call(
          `computer.${tool}` as never,
          { window: 7, ...input } as never,
        );
        expect(answer.kind).toBe(old ? "refused" : "done");
      }
    }
  });
});

test("no answer of any tool holds a picture of the driver's on Linux", async () => {
  const { tend, look } = linux(PICTURE);
  const element = "s00000001:1";
  const said = [await tend.call("computer.windows", {}), await look()];
  for (const [tool, input] of [
    ["click", { element }],
    ["click", { x: 120, y: 60 }],
    ["type", { element, text: "oat milk" }],
    ["key", { element, keys: ["return"] }],
    ["set", { element, value: "oat milk" }],
    ["menu", { path: ["File", "Export"] }],
    ["scroll", { element, direction: "down", notches: 3 }],
  ] as const) {
    const answer = await tend.call(
      `computer.${tool}` as never,
      { window: 7, ...input } as never,
    );
    expect(answer).toMatchObject({ kind: "done" });
    said.push(answer);
  }
  said.push(await tend.call("computer.open", { app: "Notes" }));
  expect(JSON.stringify(said)).not.toContain(SCREEN);
});
