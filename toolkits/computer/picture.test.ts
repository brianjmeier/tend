import { describe, expect, test } from "bun:test";
import { MCP_PROXY_RESULT, type Json } from "tend";
import { garden } from "tend/testing";
import {
  allows,
  calmMac,
  personsSettings,
  PICTURE,
  playMac,
  role,
  type Answers,
} from "./fixtures";
import computer from "./index";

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
const linux = (picture: Json) => {
  const g = garden({
    toolkits: [computer, personsSettings("")],
    roles: [role("driver", ["computer"])],
  });
  const mac = playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    pictures,
  );
  mac.on("x11");
  mac.helpedBy(
    ({ action }) => (action === "picture" ? picture : undefined) as object,
  );
  const tend = g.wear("driver");
  allows(g, tend, ["Notes"]);
  const look = async () => {
    const answer = await tend.call("computer.look", { window: 7 });
    if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
    const { content } = answer.done[MCP_PROXY_RESULT] as unknown as {
      readonly content: readonly {
        readonly type: string;
        readonly text?: string;
        readonly data?: string;
      }[];
    };
    return {
      text: content.flatMap((one) => one.text ?? []).join("\n"),
      pictures: content.flatMap((one) => one.data ?? []),
    };
  };
  return { mac, tend, look };
};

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

test("no answer of any tool holds a picture of the driver's on Linux", async () => {
  const { tend, look } = linux(PICTURE);
  const element = "s00000001:1";
  const said = [await tend.call("computer.windows", {}), await look()];
  for (const [tool, input] of [
    ["click", { element }],
    ["click", { x: 4, y: 4 }],
    ["type", { element, text: "oat milk" }],
    ["key", { keys: ["return"] }],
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
