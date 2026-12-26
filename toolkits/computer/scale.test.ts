import { describe, expect, test } from "bun:test";
import type { Json } from "tend";
import { calmMac, onLinux, PICTURE, type Answers } from "./fixtures";

/** The window lies at 100, 50 on the screen. Its app draws at twice the size and tells its own parts in its own pixels, and its page in the screen's. */
const ROWS = [
  { role: "button", label: "File", frame: { x: 60, y: 30, w: 20, h: 10 } },
  { role: "document web", label: "", frame: { x: 100, y: 90, w: 640, h: 360 } },
  {
    ...{ role: "entry", label: "Name", in_web_content: true },
    frame: { x: 120, y: 100, w: 200, h: 20 },
  },
].map((row, at) => ({ ...row, element_token: `s00000001:${at}` }));
const app: Answers = (asked) => {
  const answer = calmMac(asked);
  return asked.tool !== "get_window_state" || answer === "never"
    ? answer
    : {
        ...answer,
        structuredContent: {
          ...(answer.structuredContent as { [key: string]: Json }),
          elements: ROWS,
          tree_markdown: ROWS.map(
            ({ role, label }, at) => `- [${at}] ${role} "${label}"`,
          ).join("\n"),
        },
      };
};

const SAME = { x: 0, y: 0, scale: 1 };
const TWICE = { x: 0, y: 0, scale: 2 };
/** The File button has the cursor, by its place on the screen. */
const ON_FILE = {
  ...{ called: 'the button "File"', role: "button", name: "File" },
  ...{ x: 120, y: 60, w: 40, h: 20 },
};
const desktop = (lenses: Json) =>
  onLinux(app, ({ action }) => {
    if (action === "tells")
      return { goes: true, among: null, guarded: false, lenses };
    return action === "picture" ? { ...PICTURE, cursor: ON_FILE } : undefined;
  });

/** Where in the window a click in front goes, or null when it is refused. */
const clickOn = async (lenses: Json, element: string) => {
  const { mac, tend, look } = desktop(lenses);
  await look();
  await tend.call("computer.takeOver", { why: "adding oat milk" });
  await tend.call("computer.click", { window: 7, element });
  const asked = mac.questions.find(
    (one) => (one as { action?: Json }).action === "pointer",
  ) as { points: Json } | undefined;
  return asked?.points ?? null;
};
const [FILE, NAME] = ["s00000001:0", "s00000001:2"] as const;

describe("a window on Linux that is drawn larger than its app says", () => {
  test("is clicked where a row is drawn, in the window and in its page", async () => {
    const lenses = { rest: TWICE, page: SAME };
    expect(await clickOn(lenses, FILE)).toEqual([{ x: 40, y: 20 }]);
    expect(await clickOn(lenses, NAME)).toEqual([{ x: 120, y: 60 }]);
    const both = { rest: TWICE, page: { x: -120, y: -90, scale: 2 } };
    expect(await clickOn(both, NAME)).toEqual([{ x: 220, y: 80 }]);
  });

  test("is clicked by no row whose place cannot be known", async () => {
    expect(await clickOn({ rest: TWICE, page: null }, FILE)).not.toBeNull();
    expect(await clickOn({ rest: TWICE, page: null }, NAME)).toBeNull();
    for (const element of [FILE, NAME])
      expect(await clickOn({ rest: null, page: null }, element)).toBeNull();
  });

  test("marks the row that has the cursor", async () => {
    const { text } = await desktop({ rest: TWICE, page: SAME }).look();
    expect(text).toContain('[0] button "File" (has the cursor)');
  });

  test("is taken at its word when its app draws at its own size", async () => {
    expect(await clickOn(null, NAME)).toEqual([{ x: 120, y: 60 }]);
  });
});
