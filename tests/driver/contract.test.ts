import { expect, test } from "bun:test";
import { MCP_PROXY_RESULT } from "tend";
import { garden } from "tend/testing";
import computer from "../../toolkits/computer/index";
import { openDriver, type Driver } from "../../toolkits/computer/driver";
import {
  allows,
  calmMac,
  inTime,
  personsSettings,
  playMac,
  role,
  text,
  TOOLS,
  type Answers,
} from "../../toolkits/computer/fixtures";
import { inOurWords } from "../../toolkits/computer/words";

const macWith = (answers: Answers) => {
  const g = garden({
    toolkits: [computer, personsSettings("", "not listed")],
    roles: [role("driver", ["computer"])],
  });
  playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    answers,
  );
  const tend = g.wear("driver");
  allows(g, tend, ["Notes"]);
  return { g, tend };
};

const connected = async (
  run: (
    call: (
      tool: string,
      input: Parameters<Driver["call"]>[1],
    ) => ReturnType<Driver["call"]>,
  ) => Promise<void>,
) => {
  const { tend } = macWith(calmMac);
  const driver = await openDriver(tend.world, "/opt/tend/cua-driver", () => {});
  if (typeof driver === "string") throw new Error(driver);
  const signal = new AbortController().signal;
  try {
    await run((tool, input) => driver.call(tool, input, signal, signal));
  } finally {
    await driver.close();
  }
};

test("the connection carries each supported action and reading with the driver's required arguments", () =>
  connected(async (call) => {
    const window = { pid: 70, window_id: 7 };
    const row = { ...window, element_token: "s00000001:1" };
    const actions = {
      list_windows: { pid: 70 },
      bring_to_front: window,
      launch_app: { name: "/Applications/Notes.app" },
      get_window_state: {
        ...window,
        tree_format: "both",
        include_screenshot: true,
      },
      click: { ...row, button: "left", count: 1 },
      type_text: { ...row, text: "jam", literal: true },
      press_key: { ...row, key: "Enter" },
      hotkey: { ...row, keys: ["command", "s"] },
      set_value: { ...row, value: "pears" },
      invoke_menu: { ...window, path: ["File", "Save"] },
      scroll: { ...window, direction: "down", amount: 2 },
      drag: { ...window, from_x: 2, from_y: 3, to_x: 10, to_y: 8 },
    };
    expect(Object.keys(actions).sort()).toEqual(Object.keys(TOOLS).sort());
    for (const [name, input] of Object.entries(actions))
      expect(await call(name, { ...input, session: "notes" })).toMatchObject({
        kind: "told",
      });
  }));

test("the window title, row and picture reach the Tendy, and the row can be used", async () => {
  const { tend } = macWith(calmMac);
  const shown = await tend.call("computer.look", { window: 7 });
  expect(shown).toMatchObject({
    kind: "done",
    done: {
      [MCP_PROXY_RESULT]: {
        content: [
          {
            type: "text",
            text: expect.stringMatching(
              /Notes: "Shopping".*s00000001:N.*AXButton "Add"/s,
            ),
          },
          { type: "image", mimeType: "image/jpeg", data: "/9j/2Q==" },
        ],
      },
    },
  });
  expect(
    (await tend.call("computer.click", { window: 7, element: "s00000001:1" }))
      .kind,
  ).toBe("done");
});

test("driver advice keeps the useful words but names only tools a Tendy can use", () => {
  for (const name of Object.keys(TOOLS).filter((name) => name.includes("_"))) {
    const words = inOurWords(`Check Notes. Then use ${name}.`);
    expect(words).toContain("Check Notes.");
    expect(words).not.toContain(name);
  }
  expect(inOurWords("Use get_window_state after list_windows.")).toBe(
    "Use computer.look after computer.windows.",
  );
});

test("an unchanged window tells the Tendy to look before repeating the action", async () => {
  const { g, tend } = macWith((asked) =>
    asked.input.since === undefined
      ? calmMac(asked)
      : text("read", { snapshot_id: "s00000002", since_status: "no_change" }),
  );
  await tend.call("computer.look", { window: 7 });
  const clicked = await inTime(
    g,
    tend.call("computer.click", { window: 7, element: "s00000001:1" }),
  );
  expect(clicked).toMatchObject({
    kind: "done",
    done: {
      said: expect.stringContaining(
        "No row of your latest look has changed after this yet. Look again before you repeat it.",
      ),
    },
  });
});

test("unknown and missing arguments and an unknown tool return distinct refusals without losing the connection", () =>
  connected(async (call) => {
    for (const [name, input, why] of [
      ["list_windows", { x: 1 }, "list_windows: unknown argument x"],
      ["get_window_state", {}, "Missing required integer field: pid"],
      [
        "no_such_tool",
        {},
        "Permission denied: tool 'no_such_tool' has no reviewed risk classification",
      ],
    ] as const)
      expect(await call(name, input)).toMatchObject({ kind: "refused", why });
    expect(await call("list_windows", { pid: 70 })).toMatchObject({
      kind: "told",
      facts: { windows: [{ title: "Shopping" }, { title: "Recipes" }] },
    });
  }));
