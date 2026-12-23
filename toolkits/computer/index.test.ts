import { afterEach, describe, expect, test } from "bun:test";
import {
  defineRole,
  defineToolkit,
  done,
  getTendy,
  MCP_PROXY_RESULT,
  type Answer,
  type Json,
  type Tend,
} from "tend";
import { garden, type Garden } from "tend/testing";
import {
  calmMac,
  playMac,
  text,
  type Answers,
  type PlayedMac,
} from "./fixtures";
import computer from "./index";

const YES = { screen: true, accessibility: true };

const role = (id: string, carries: readonly string[]) =>
  defineRole({
    id,
    carries,
    tools: [],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

// Stands in for Tend's own setting of the apps the person leaves out.
const leavingOut = defineToolkit({
  id: "overlay",
  name: "Overlay",
  jobs: [
    {
      id: "overlay.look",
      name: "Look",
      skill: { name: "look", description: "Look.", body: "Look." },
    },
  ],
  needs: "Needs nothing beside it.",
  base: false,
  settings: [
    {
      id: "overlay.excluded",
      job: "overlay.look",
      critical: null,
      shownOn: "page",
      label: "Apps no Tendy sees",
      default: "",
      control: { kind: "text", trims: true },
      refuses: () => null,
    },
    {
      id: "overlay.keys",
      job: "overlay.look",
      critical: null,
      shownOn: "page",
      label: "Keys",
      default: "Control+Option+Space",
      control: { kind: "text", trims: true },
      refuses: () => null,
    },
  ],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {},
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const played: PlayedMac[] = [];
afterEach(() => {
  for (const mac of played.splice(0)) expect(mac.misfits).toEqual([]);
});

const ready = (
  answers: Answers = calmMac,
  allowed: Parameters<PlayedMac["allow"]>[0] = YES,
) => {
  const g = garden({
    toolkits: [computer, leavingOut],
    roles: [role("driver", ["computer"]), role("watcher", [])],
  });
  const mac = playMac(g.world.processes, "/opt/tend", allowed, answers);
  played.push(mac);
  return { g, tend: g.wear("driver"), mac };
};

const why = (answer: Answer) =>
  answer.kind === "refused" ? answer.refusal.why : null;
const own = ({ caller }: Tend) => {
  if (caller.kind !== "tendy") throw new Error("no Tendy calls here");
  return caller.who.tendy;
};
const shown = (g: Garden, tend: Tend) =>
  getTendy(g.roster.roster(), own(tend))!.name;
const say = (g: Garden, tend: Tend, line: string) =>
  g.words.say(own(tend), {
    line,
    answered: null,
    at: new Date(g.clock.now()).toISOString(),
    how: { kind: "typed" },
  } as Parameters<typeof g.words.say>[1]);
const without =
  (...silent: readonly string[]): Answers =>
  (asked) =>
    silent.includes(asked.tool) ? "never" : calmMac(asked);
const LOST = "may or may not have happened";
const click = { window: 7, element: "s00000001:1" };
const look = async (tend: Tend) => {
  for (const window of [7, 9]) await tend.call("computer.look", { window });
};
const until = async (is: () => boolean) => {
  for (let tries = 0; tries < 200 && !is(); tries += 1) await Promise.resolve();
  expect(is()).toBe(true);
};

describe("the person's Mac", () => {
  test("a Tendy sees a window as rows and a picture, in words it can act on", async () => {
    const { tend, mac } = ready();
    const answer = await tend.call("computer.look", { window: 7 });
    expect(answer).toEqual(
      done(MCP_PROXY_RESULT, {
        content: [
          {
            type: "text",
            text: 'Notes: Shopping\nRow [N] is element s00000001:N.\n\n- [1] AXButton "Add"\n(use computer.menu)',
          },
          { type: "image", mimeType: "image/jpeg", data: "/9j/2Q==" },
        ],
        isError: false,
      }),
    );
    expect(mac.asked.at(-1)).toMatchObject({
      tool: "get_window_state",
      input: { pid: 70, window_id: 7, session: own(tend) as string },
    });
  });

  test("only a role that carries it reaches the Mac", async () => {
    const { g } = ready();
    const answer = await g.wear("watcher").call("computer.windows", {});
    expect(answer.kind).toBe("refused");
    expect(g.world.processes.ran()).toEqual([]);
  });

  test("the bar says who looks, then who works in the background, before the driver acts", async () => {
    const { g, tend, mac } = ready();
    const name = shown(g, tend);
    await tend.call("computer.look", { window: 7 });
    await tend.call("computer.click", click);
    expect(
      mac.rows.map((rows) => (rows as { words: string }[])[0]!.words),
    ).toEqual([
      `${name} is looking at your windows`,
      `${name} is looking at Notes`,
      `${name} is looking at your windows`,
      `${name} is working in Notes in the background`,
    ]);
    expect(mac.asked.at(-1)!.input).not.toHaveProperty("delivery_mode");
  });

  test("taking over changes the bar and puts every action in front until it is given back", async () => {
    const { g, tend, mac } = ready();
    await look(tend);
    await tend.call("computer.windows", {});
    const drag = { window: 7, x: 1, y: 2, toX: 30, toY: 40 };
    expect(why(await tend.call("computer.drag", drag))).toContain(
      "computer.takeOver",
    );
    await tend.call("computer.takeOver", { why: "sorting the list" });
    expect(mac.rows.at(-1)).toEqual([
      {
        tendy: own(tend) as string,
        words: `${shown(g, tend)} is using your computer: sorting the list`,
        press: "Take it back",
        front: true,
        face: "role-1",
      },
    ]);
    await tend.call("computer.drag", drag);
    expect(mac.asked.at(-1)).toMatchObject({
      tool: "drag",
      input: { delivery_mode: "foreground", from_x: 1, to_y: 40 },
    });
    await tend.call("computer.giveBack", {});
    expect(mac.rows.at(-1)).toEqual([]);
    await tend.call("computer.click", click);
    expect(mac.asked.at(-1)!.input).not.toHaveProperty("delivery_mode");
  });

  test("the Tendy that took over goes to each thing it acts on, in the background it stays away", async () => {
    const { tend, mac } = ready();
    await tend.call("computer.look", { window: 7 });
    await tend.call("computer.click", click);
    expect(mac.acts).toEqual([]);
    await tend.call("computer.takeOver", { why: "sorting" });
    await tend.call("computer.click", click);
    await tend.call("computer.click", { window: 7, x: 640, y: 400 });
    await tend.call("computer.key", { window: 7, keys: ["return"] });
    expect(mac.acts).toEqual([
      { does: "click", at: { x: 220, y: 110 } },
      { does: "click", at: { x: 420, y: 250 } },
      { does: "type", at: null },
    ]);
  });

  test("one Tendy has the computer at a time, and it lapses a minute after its last action", async () => {
    const { g, tend, mac } = ready();
    const other = g.wear("driver");
    await tend.call("computer.takeOver", { why: "sorting" });
    const taking = () => other.call("computer.takeOver", { why: "drawing" });
    expect(why(await taking())).toContain(shown(g, tend));
    g.clock.advance(61_000);
    await until(() => (mac.rows.at(-1) as Json[]).length === 0);
    expect(await taking()).toEqual(
      done("tookOver", "Call computer.giveBack as soon as you are done."),
    );
  });

  test("of two Tendies that take over at the same moment, one gets the computer", async () => {
    const { g, tend, mac } = ready();
    const other = g.wear("driver");
    const answers = await Promise.all([
      tend.call("computer.takeOver", { why: "sorting" }),
      other.call("computer.takeOver", { why: "drawing" }),
    ]);
    expect(answers.map((one) => one.kind)).toEqual(["done", "refused"]);
    expect(why(answers[1]!)).toContain(shown(g, tend));
    expect(mac.rows.at(-1)).toHaveLength(1);
  });

  test("Tendies in the background share the Mac, each with its own row and its own Stop", async () => {
    const { g, tend, mac } = ready();
    const other = g.wear("driver");
    await look(tend);
    await look(other);
    await Promise.all([
      tend.call("computer.click", click),
      other.call("computer.click", { ...click, window: 9 }),
    ]);
    expect(mac.rows.at(-1)).toHaveLength(2);
    expect(
      new Set(
        mac.asked.flatMap(({ tool, input }) =>
          tool === "click" ? [input.session] : [],
        ),
      ).size,
    ).toBe(2);
    await mac.press("nobody");
    await mac.press(own(tend) as string);
    await until(() => (mac.rows.at(-1) as Json[]).length === 1);
    expect(why(await tend.call("computer.click", click))).toContain(
      "pressed Stop",
    );
    expect((await other.call("computer.click", click)).kind).toBe("done");
  });

  test("a window belongs to the Tendy that acts in it: another may look, and acts once it is free", async () => {
    const { g, tend, mac } = ready();
    const other = g.wear("driver");
    await look(tend);
    await look(other);
    const acting = () => other.call("computer.click", click);
    const both = await Promise.all([
      tend.call("computer.click", click),
      acting(),
    ]);
    expect(both.map((one) => one.kind)).toEqual(["done", "refused"]);
    expect(why(both[1]!)).toContain(`${shown(g, tend)} is using that Notes`);
    expect((await other.call("computer.look", { window: 7 })).kind).toBe(
      "done",
    );
    await other.call("computer.takeOver", { why: "drawing" });
    expect((await acting()).kind).toBe("refused");
    await tend.call("computer.giveBack", {});
    expect((await acting()).kind).toBe("done");
    g.clock.advance(61_000);
    await until(() => (mac.rows.at(-1) as Json[]).length === 0);
    expect((await tend.call("computer.click", click)).kind).toBe("done");
  });

  test("Stop ends the action under way and holds until the person writes to that Tendy", async () => {
    const { g, tend, mac } = ready(without("click"));
    await look(tend);
    const clicking = tend.call("computer.click", click);
    await until(() => mac.asked.at(-1)?.tool === "click");
    await mac.press(own(tend) as string);
    expect(why(await clicking)).toContain("pressed Stop");
    await until(() => mac.cancelled.length === 1);
    const looking = () => tend.call("computer.look", { window: 7 });
    expect(why(await looking())).toContain("pressed Stop");
    g.clock.advance(1_000);
    say(g, tend, "go on");
    expect((await looking()).kind).toBe("done");
  });

  test("Stop pressed as an app is about to open leaves it closed", async () => {
    const { tend, mac } = ready();
    await tend.call("computer.windows", {});
    const opening = tend.call("computer.open", { app: "Notes" });
    await mac.press(own(tend) as string);
    expect(why(await opening)).toContain("pressed Stop");
    expect(mac.asked.map((one) => one.tool)).not.toContain("launch_app");
  });

  test("a bar that does not come up, or goes at once, leaves everything undone, and the next try shows it", async () => {
    const { tend, mac } = ready();
    for (const how of ["ends", "shows and ends"] as const) {
      mac.nextBar(how);
      expect(why(await tend.call("computer.click", click))).toContain(
        "nothing was done",
      );
      await until(() => !mac.running().includes("bar"));
    }
    expect(mac.asked).toEqual([]);
    mac.nextBar("shows");
    await look(tend);
    expect((await tend.call("computer.click", click)).kind).toBe("done");
  });

  test("a bar that goes while a Tendy works is back, with that Tendy on it, before the next action", async () => {
    const { g, tend, mac } = ready();
    await look(tend);
    await tend.call("computer.click", click);
    mac.ends("bar");
    await g.settle();
    const before = mac.rows.length;
    expect((await tend.call("computer.click", click)).kind).toBe("done");
    expect(mac.running()).toContain("bar");
    expect(mac.rows.length).toBeGreaterThan(before);
    expect(mac.rows.at(-1)).toHaveLength(1);
  });

  test("a driver that dies in the middle of an action says so, and the next call has a new one", async () => {
    const { tend, mac } = ready(without("click"));
    await look(tend);
    const clicking = tend.call("computer.click", click);
    await until(() => mac.asked.at(-1)?.tool === "click");
    mac.ends("driver");
    expect(why(await clicking)).toContain(LOST);
    expect(mac.running()).toEqual(["bar"]);
    expect((await tend.call("computer.look", { window: 7 })).kind).toBe("done");
    expect(mac.running()).toEqual(["bar", "driver"]);
  });

  test("an answer is read whatever is printed around it and however it is cut", async () => {
    const { tend, mac } = ready(without("get_window_state"));
    const data = "9j/2".repeat(500_000);
    const looking = tend.call("computer.look", { window: 7 });
    await until(() => mac.asked.at(-1)?.tool === "get_window_state");
    const { id } = mac.asked.at(-1)!;
    const line = new TextEncoder().encode(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "image", mimeType: "image/jpeg", data }],
          structuredContent: { snapshot_id: "s1", tree_markdown: "Café 🌱" },
        },
      })}\n`,
    );
    const mark = line.indexOf(0xc3) + 1;
    const seed = line.indexOf(0xf0) + 2;
    await mac.driverSays(
      "starting up\n{half\n\n[]\n7\n",
      '{"jsonrpc":"2.0","id":9999,"result":{"content":[]}}\n',
      '{"jsonrpc":"2.0","method":"notifications/message"}\n',
      line.slice(0, 65_536),
      line.slice(65_536, mark),
      line.slice(mark, seed),
      line.slice(seed),
    );
    expect(await looking).toEqual(
      done(MCP_PROXY_RESULT, {
        content: [
          {
            type: "text",
            text: "Notes: Shopping\nRow [N] is element s1:N.\n\nCafé 🌱",
          },
          { type: "image", mimeType: "image/jpeg", data },
        ],
        isError: false,
      }),
    );
  });

  test("an answer that is an error, or that nobody can read, is a refusal", async () => {
    const { tend, mac } = ready(without("click"));
    await look(tend);
    for (const [reply, words] of [
      [{ error: { code: -32601, message: "Unknown method" } }, "Unknown"],
      [{ result: "yes" }, "no readable answer"],
      [{ result: { content: "yes" } }, "no readable answer"],
    ] as const) {
      const before = mac.asked.length;
      const clicking = tend.call("computer.click", click);
      await until(
        () => mac.asked.length > before && mac.asked.at(-1)?.tool === "click",
      );
      const { id } = mac.asked.at(-1)!;
      await mac.driverSays(`${JSON.stringify({ id, ...reply })}\n`);
      expect(why(await clicking)).toContain(words);
    }
  });

  test("an action whose call runs out of time is cancelled in the driver, which stays up", async () => {
    const { g, tend, mac } = ready(without("check_permissions", "type_text"));
    await look(tend);
    const typing = tend.call("computer.type", { ...click, text: "hello" });
    await until(() => mac.asked.at(-1)?.tool === "check_permissions");
    g.clock.advance(30_000);
    const { id } = mac.asked.at(-1)!;
    await mac.driverSays(
      `${JSON.stringify({ id, result: text("fine", { secure_event_input_enabled: false }) })}\n`,
    );
    await until(() => mac.asked.at(-1)?.tool === "type_text");
    g.clock.advance(31_000);
    expect((await typing).kind).toBe("refused");
    await until(() => mac.cancelled.length === 1);
    expect(mac.cancelled).toEqual([mac.asked.at(-1)!.id]);
    expect(mac.running()).toContain("driver");
  });

  test("the bar and the driver close five minutes after the last call, and open again for the next", async () => {
    const { g, tend, mac } = ready();
    await tend.call("computer.windows", {});
    g.clock.advance(4 * 60_000);
    await tend.call("computer.windows", {});
    g.clock.advance(4 * 60_000);
    await g.settle();
    expect(mac.running()).toHaveLength(2);
    g.clock.advance(61_000);
    await until(() => mac.running().length === 0);
    expect((await tend.call("computer.windows", {})).kind).toBe("done");
    expect(mac.running()).toHaveLength(2);
  });

  test("a Tendy keeps every window it acts in for a minute after its latest action, and Stop frees them", async () => {
    const { g, tend, mac } = ready();
    const other = g.wear("driver");
    await look(tend);
    await look(other);
    const recipes = { ...click, window: 9 };
    await tend.call("computer.click", click);
    g.clock.advance(40_000);
    await tend.call("computer.click", recipes);
    g.clock.advance(40_000);
    await g.settle();
    for (const one of [click, recipes])
      expect(why(await other.call("computer.click", one))).toContain(
        `${shown(g, tend)} is using that Notes`,
      );
    await mac.press(own(tend) as string);
    await until(() =>
      (mac.rows.at(-1) as { tendy: string }[]).every(
        (row) => row.tendy !== (own(tend) as string),
      ),
    );
    for (const one of [click, recipes])
      expect((await other.call("computer.click", one)).kind).toBe("done");
  });

  test("the bar's own window is never listed, and naming it is refused", async () => {
    const { tend } = ready();
    expect(
      JSON.stringify(await tend.call("computer.windows", {})),
    ).not.toContain("tend-computer");
    expect(
      why(await tend.call("computer.click", { ...click, window: 6 })),
    ).toContain("No window");
  });

  test("a driver that hangs is closed, and the Tendy hears that the action may have happened", async () => {
    const { g, tend, mac } = ready(without("click"));
    await look(tend);
    const clicking = tend.call("computer.click", click);
    await until(() => mac.asked.at(-1)?.tool === "click");
    g.clock.advance(50_001);
    expect(why(await clicking)).toContain(LOST);
    await g.settle();
    expect(g.world.processes.live()).toHaveLength(1);
  });

  test("without a grant the driver never starts, the person is told what to turn on, and once it is on the next try works", async () => {
    const { tend, mac } = ready();
    const SCREEN = "Screen & System Audio Recording";
    for (const [allowed, named] of [
      [{ screen: true, accessibility: false }, "Accessibility"],
      [{ screen: false, accessibility: true }, SCREEN],
      ["cannot say", `${SCREEN} and Accessibility`],
    ] as const) {
      mac.allow(allowed);
      expect(why(await tend.call("computer.windows", {}))).toContain(
        `has not allowed Tend ${named}.`,
      );
    }
    expect(mac.running()).toEqual(["bar"]);
    mac.allow(YES);
    expect((await tend.call("computer.windows", {})).kind).toBe("done");
  });

  // The switches are a contract with the driver: nothing it answers shows whether it sent telemetry.
  test("the driver starts embedded with telemetry and its update check off, and with nothing else of Tend's environment", async () => {
    const { g, tend } = ready();
    g.world.env.set("HOME", "/Users/pat");
    g.world.env.set("ANTHROPIC_API_KEY", "a secret");
    await tend.call("computer.windows", {});
    const started = g.world.processes
      .ran()
      .find((cmd) => cmd.program === "/opt/tend/cua-driver")!;
    expect(started.args).toEqual(["mcp", "--direct", "--embedded"]);
    expect(Object.fromEntries(started.env)).toEqual({
      HOME: "/Users/pat",
      PATH: "/usr/bin:/bin",
      CUA_DRIVER_EMBEDDED: "1",
      CUA_DRIVER_RS_TELEMETRY_ENABLED: "false",
      CUA_TELEMETRY_ENABLED: "false",
      CUA_DRIVER_RS_UPDATE_CHECK: "false",
      CUA_DRIVER_DISABLE_SCREENCAPTURE: "1",
      CUA_DRIVER_FAST_PATH: "guard",
    });
  });

  test("nothing is typed while a password field has the keyboard", async () => {
    const { tend, mac } = ready((asked) =>
      asked.tool === "check_permissions"
        ? text("on", { secure_event_input_enabled: true })
        : calmMac(asked),
    );
    await look(tend);
    for (const [call, input] of [
      ["computer.type", { ...click, text: "hello" }],
      ["computer.key", { ...click, keys: ["return"] }],
    ] as const)
      expect(why(await tend.call(call, input))).toContain("password field");
    expect(mac.asked.map((one) => one.tool)).not.toContain("type_text");
  });

  // What the driver is sent is the contract with it: no action here can show its effect.
  test("each action reaches the driver as the Tendy meant it", async () => {
    const { tend, mac } = ready();
    const element_token = "s00000001:1";
    for (const [name, input, tool, sent] of [
      ["look", { find: "Add|Save" }, "get_window_state", { query: "Add|Save" }],
      [
        "click",
        { element: element_token, button: "right" },
        "click",
        { element_token, button: "right", count: 1 },
      ],
      [
        "click",
        { x: 3, y: 4, count: 2 },
        "click",
        { x: 3, y: 4, button: "left", count: 2 },
      ],
      [
        "type",
        { element: element_token, text: "</a>" },
        "type_text",
        { element_token, text: "</a>", literal: true },
      ],
      ["key", { keys: ["return"] }, "press_key", { key: "return" }],
      ["key", { keys: ["command", "s"] }, "hotkey", { keys: ["cmd", "s"] }],
      [
        "set",
        { element: element_token, value: "Blue" },
        "set_value",
        { element_token, value: "Blue" },
      ],
      [
        "menu",
        { path: ["File", "Close"] },
        "invoke_menu",
        { path: ["File", "Close"] },
      ],
      [
        "scroll",
        { x: 3, y: 4, direction: "down", notches: 5 },
        "scroll",
        { x: 3, y: 4, direction: "down", amount: 5 },
      ],
    ] as const) {
      const answer = await tend.call(`computer.${name}`, {
        window: 7,
        ...input,
      } as unknown as Json);
      expect(answer.kind).toBe("done");
      expect(mac.asked.at(-1)).toMatchObject({
        tool,
        input: { window_id: 7, pid: 70, ...sent },
      });
    }
  });

  test("what the driver refuses comes back in the names a Tendy has", async () => {
    const { tend } = ready((asked) =>
      asked.tool === "set_value"
        ? {
            ...text("stale element_token: use get_window_state"),
            isError: true,
          }
        : calmMac(asked),
    );
    await look(tend);
    expect(
      why(await tend.call("computer.set", { ...click, value: "Blue" })),
    ).toBe("stale element: use computer.look");
  });

  test("a click without a place, or in no listed window, sends nothing", async () => {
    const { tend, mac } = ready();
    expect(why(await tend.call("computer.click", { window: 7 }))).toContain(
      "Say where",
    );
    expect(
      why(await tend.call("computer.click", { ...click, window: 99 })),
    ).toContain("No window");
    expect(mac.asked.map((one) => one.tool)).not.toContain("click");
  });

  test("words written before Stop do not lift it", async () => {
    const { g, tend, mac } = ready();
    await tend.call("computer.click", click);
    g.clock.advance(1_000);
    say(g, tend, "a bit faster");
    g.clock.advance(1_000);
    await mac.press(own(tend) as string);
    await until(() => (mac.rows.at(-1) as Json[]).length === 0);
    expect(why(await tend.call("computer.click", click))).toContain(
      "pressed Stop",
    );
  });

  test("a bar that hangs does not close computer use for good", async () => {
    const { g, tend, mac } = ready();
    mac.nextBar("hangs");
    const first = tend.call("computer.click", click);
    await until(() => mac.running().length === 1);
    g.clock.advance(61_000);
    expect((await first).kind).toBe("refused");
    mac.nextBar("shows");
    let second: Answer | null = null;
    void tend.call("computer.click", click).then((one) => {
      second = one;
    });
    await g.settle();
    for (let i = 0; i < 500; i += 1) await Promise.resolve();
    expect(second).not.toBeNull();
  });

  test("a look that was cut short says so", async () => {
    const { tend } = ready((asked) => {
      const answer = calmMac(asked);
      return asked.tool === "get_window_state" && answer !== "never"
        ? {
            ...answer,
            structuredContent: {
              ...(answer.structuredContent as object),
              truncated: true,
              truncation_hint: "Rows stop at 250. Use query.",
            },
          }
        : answer;
    });
    expect(
      JSON.stringify(await tend.call("computer.look", { window: 7 })),
    ).toContain("Rows stop at 250");
  });

  test("after taking over, a menu is chosen in front too", async () => {
    const { tend, mac } = ready();
    await look(tend);
    await tend.call("computer.takeOver", { why: "saving" });
    await tend.call("computer.menu", { window: 7, path: ["File", "Save"] });
    expect(mac.asked.at(-1)!.input.delivery_mode).toBe("foreground");
  });

  test("the window's own words are shown as they are", async () => {
    const { tend } = ready((asked) =>
      asked.tool === "get_window_state"
        ? text("", {
            snapshot_id: "s1",
            tree_markdown: '- [1] AXTextField "Global hotkey"',
          })
        : calmMac(asked),
    );
    expect(
      JSON.stringify(await tend.call("computer.look", { window: 7 })),
    ).toContain("Global hotkey");
  });

  test("Stop while a take-over is still opening the driver holds it off", async () => {
    const { tend, mac, g } = ready();
    await tend.call("computer.windows", {});
    mac.ends("driver");
    await g.settle();
    const taking = tend.call("computer.takeOver", { why: "sorting" });
    for (let i = 0; i < 25 && mac.running().length < 2; i += 1)
      await Promise.resolve();
    await mac.press(own(tend) as string);
    expect(why(await taking)).toContain("pressed Stop");
    expect(mac.rows.at(-1)).toEqual([]);
  });

  test("a drag stays inside the window it was seen in, and off whatever covers it", async () => {
    const drag = { window: 7, x: 10, y: 20, toX: 30, toY: 40 };
    const inFront = async (answers: Answers = calmMac) => {
      const { tend, mac } = ready(answers);
      await look(tend);
      await tend.call("computer.takeOver", { why: "sorting" });
      return { tend, mac };
    };
    const { tend, mac } = await inFront();
    for (const [out, said] of [
      [{ x: -400 }, "latest look"],
      [{ toX: 1280 }, "latest look"],
      [{ toY: 800 }, "latest look"],
      [{ toX: 1200, toY: 700 }, "catch the pointer"],
    ] as const)
      expect(
        why(await tend.call("computer.drag", { ...drag, ...out })),
      ).toContain(said);
    expect(mac.asked.map((one) => one.tool)).not.toContain("drag");
    expect((await tend.call("computer.drag", drag)).kind).toBe("done");

    const covered = await inFront((asked) =>
      asked.tool === "list_windows" && asked.input.pid === undefined
        ? text("windows", {
            windows: [7, 12].map((window_id) => ({
              window_id,
              pid: 70,
              app_name: "Notes",
              bounds: { x: 100, y: 50, width: 640, height: 400 },
              is_on_screen: true,
              z_index: window_id,
            })),
          })
        : calmMac(asked),
    );
    expect(why(await covered.tend.call("computer.drag", drag))).toContain(
      "catch the pointer",
    );
  });

  test("giving the computer back ends what was still to be sent", async () => {
    const { tend, mac } = ready(without("check_permissions"));
    await look(tend);
    await tend.call("computer.takeOver", { why: "typing" });
    const typing = tend.call("computer.type", { ...click, text: "hello" });
    await until(() => mac.asked.at(-1)?.tool === "check_permissions");
    await tend.call("computer.giveBack", {});
    expect(why(await typing)).toContain("gave the person's computer back");
    expect(mac.asked.map((one) => one.tool)).not.toContain("type_text");
    expect((await tend.call("computer.look", { window: 7 })).kind).toBe("done");
  });

  test("the bar stays while an action still runs, however long that takes", async () => {
    const { g, tend, mac } = ready(without("check_permissions", "type_text"));
    await look(tend);
    g.clock.advance(30_000);
    void tend.call("computer.type", { ...click, text: "hello" });
    await until(() => mac.asked.at(-1)?.tool === "check_permissions");
    g.clock.advance(45_000);
    await g.settle();
    expect(mac.rows.at(-1)).toHaveLength(1);
  });

  test("only what the latest look at that window showed can be acted on", async () => {
    const { tend, mac } = ready();
    for (const [call, input] of [
      ["computer.click", click],
      ["computer.click", { window: 7, x: 5, y: 5 }],
      ["computer.type", { ...click, text: "a" }],
    ] as const)
      expect(why(await tend.call(call, input))).toContain("latest look");
    await look(tend);
    expect(
      why(
        await tend.call("computer.set", {
          window: 7,
          element: "s0000000f:3",
          value: "a",
        }),
      ),
    ).toContain("latest look");
    expect(
      why(await tend.call("computer.type", { window: 7, text: "a" })),
    ).toContain("Say where");
    expect(mac.asked.map((one) => one.tool)).not.toContain("click");
  });

  test("an app the person leaves out is never listed, seen, used or opened, from the moment they choose it", async () => {
    const { g, tend, mac } = ready();
    await tend.call("computer.click", click);
    g.choose("overlay.excluded", "Notes");
    mac.leavesOut({ pids: [70], app: true });
    const before = mac.asked.length;
    expect(await tend.call("computer.windows", {})).toEqual(
      done("windows", []),
    );
    for (const [call, input] of [
      ["computer.look", { window: 7 }],
      ["computer.click", click],
      ["computer.type", { ...click, text: "a" }],
      ["computer.open", { app: "Notes" }],
    ] as const)
      expect((await tend.call(call, input)).kind).toBe("refused");
    expect(mac.asked.slice(before).map((one) => one.tool)).toEqual([
      "list_windows",
    ]);
  });

  test("a picture is dropped when the app was left out while it was taken", async () => {
    let choose = (): void => {};
    const { g, tend, mac } = ready((asked) => {
      if (asked.tool === "get_window_state") choose();
      return calmMac(asked);
    });
    choose = () => {
      g.choose("overlay.excluded", "Notes");
      mac.leavesOut({ pids: [70], app: true });
    };
    const answer = await tend.call("computer.look", { window: 7 });
    expect(why(answer)).toContain("leaves that app out");
  });

  test("when the Mac cannot say which apps are left out, nothing is seen", async () => {
    const { g, tend, mac } = ready();
    await tend.call("computer.windows", {});
    g.choose("overlay.excluded", "Notes");
    mac.leavesOut("cannot say");
    expect((await tend.call("computer.windows", {})).kind).toBe("refused");
    expect((await tend.call("computer.look", { window: 7 })).kind).toBe(
      "refused",
    );
  });

  describe("no way into a password field", () => {
    const sends = [
      "type_text",
      "press_key",
      "hotkey",
      "set_value",
      "invoke_menu",
    ];
    const sent = (mac: PlayedMac) =>
      mac.asked.map((one) => one.tool).filter((one) => sends.includes(one));
    const key = { window: 7, keys: ["t"] };

    test("clicking the field, looking again, then pressing keys", async () => {
      const { tend, mac } = ready();
      await look(tend);
      await tend.call("computer.click", click);
      mac.keyboard({ focused: "password" });
      await look(tend);
      expect(why(await tend.call("computer.key", key))).toContain(
        "password field",
      );
      expect(sent(mac)).toEqual([]);
    });

    test("text that leaves the field it began in, by Tab, Return or another control character", async () => {
      const { tend, mac } = ready();
      await look(tend);
      const type = async (text: string) =>
        why(await tend.call("computer.type", { ...click, text }));
      for (const text of [
        "alice\thunter2\n",
        "alice\nhunter2",
        "alice\r\nhunter2",
        "alice\n\n",
        "alice\u0019",
        "alice\u2028hunter2",
      ])
        expect(await type(text)).toContain("one field at a time");
      expect(sent(mac)).toEqual([]);
      expect(await type("búsqueda 🌱 — ok\n")).toBeNull();
      expect(sent(mac)).toEqual(["type_text"]);
    });

    test("a value with a Tab, which a menu can take as a key, while lines are kept", async () => {
      const { tend, mac } = ready();
      await look(tend);
      const set = async (value: string) =>
        why(await tend.call("computer.set", { ...click, value }));
      expect(await set("EU\thunter2")).toContain("no Tab");
      expect(sent(mac)).toEqual([]);
      expect(await set("one\ntwo")).toBeNull();
      expect(sent(mac)).toEqual(["set_value"]);
    });

    test("a look with find, then typing at the field's point", async () => {
      const { tend, mac } = ready();
      await tend.call("computer.look", { window: 7, find: "Add" });
      const typing = { window: 7, x: 900, y: 300, text: "tulip" };
      expect(why(await tend.call("computer.type", typing))).toContain(
        "left some of the window out",
      );
      await look(tend);
      mac.keyboard({ at: "password" });
      expect(why(await tend.call("computer.type", typing))).toContain(
        "password field",
      );
      expect(sent(mac)).toEqual([]);
    });

    test("a page with more rows than a look holds, then typing at a point", async () => {
      const { tend, mac } = ready((asked) => {
        const answer = calmMac(asked);
        return asked.tool === "get_window_state" && answer !== "never"
          ? {
              ...answer,
              structuredContent: {
                ...(answer.structuredContent as object),
                truncated: true,
              },
            }
          : answer;
      });
      await look(tend);
      expect(
        why(
          await tend.call("computer.type", {
            window: 7,
            x: 900,
            y: 300,
            text: "tulip",
          }),
        ),
      ).toContain("left some of the window out");
      expect(sent(mac)).toEqual([]);
    });

    test("Tab into the field, then pressing keys", async () => {
      const { tend, mac } = ready();
      await look(tend);
      expect(
        (await tend.call("computer.key", { window: 7, keys: ["tab"] })).kind,
      ).toBe("done");
      mac.keyboard({ focused: "password" });
      expect(why(await tend.call("computer.key", key))).toContain(
        "password field",
      );
      expect(sent(mac)).toEqual(["press_key"]);
    });

    test("clicking the field, then Edit and Paste, by menu or by shortcut", async () => {
      const { tend, mac } = ready();
      await look(tend);
      await tend.call("computer.click", click);
      mac.keyboard({ focused: "password" });
      for (const [call, input] of [
        ["computer.menu", { window: 7, path: ["Edit", "Paste"] }],
        ["computer.key", { window: 7, keys: ["command", "v"] }],
      ] as const)
        expect(why(await tend.call(call, input))).toContain("password field");
      expect(sent(mac)).toEqual([]);
    });

    test("nor when the Mac cannot say what has the keyboard", async () => {
      const { tend, mac } = ready();
      await look(tend);
      for (const focused of ["unknown"] as const) {
        mac.keyboard({ focused });
        expect(why(await tend.call("computer.key", key))).toContain(
          "could not say",
        );
      }
      mac.keyboard({ focused: "unknown" });
      for (const [call, input] of [
        ["computer.type", { ...click, text: "a" }],
        ["computer.set", { ...click, value: "a" }],
        ["computer.menu", { window: 7, path: ["Edit", "Paste"] }],
      ] as const)
        expect(why(await tend.call(call, input))).toContain("could not say");
      expect(sent(mac)).toEqual([]);
      mac.keyboard({ focused: "nothing" });
      expect((await tend.call("computer.key", key)).kind).toBe("done");
    });
  });

  test("keys that macOS or Tend takes are never sent, however they are spelled or set", async () => {
    const { g, tend, mac } = ready();
    await look(tend);
    await tend.call("computer.takeOver", { why: "typing" });
    const press = async (...keys: readonly string[]) =>
      why(await tend.call("computer.key", { window: 7, keys }));
    for (const keys of [
      ["control", "option", "space"],
      ["alt", "CTRL", "Space"],
      ["command", "space"],
      ["cmd", "tab"],
      ["shift", "command", "tab"],
      ["control", "command", "q"],
      ["option", "shift", "command", "q"],
      ["alt", "cmd", "Escape"],
      ["control", "shift", "command", "4"],
    ])
      expect(await press(...keys)).toContain("belong to macOS or to Tend");
    g.choose("overlay.keys", "Shift+Command+KeyJ");
    expect(await press("command", "shift", "j")).toContain("belong to");
    expect(mac.asked.map((one) => one.tool)).not.toContain("hotkey");
    expect(await press("command", "j")).toBeNull();
    expect(await press("control", "option", "space")).toBeNull();
    g.choose("overlay.keys", "Hyper+Banana");
    expect(await press("command", "s")).toContain("belong to");
    expect(await press("return")).toBeNull();
    for (const keys of [["fn", "a"], ["hello"], ["a", "b"], ["!"], []])
      expect(await press(...keys)).toContain("Give any of command");
  });

  test("in front, no key goes out while a window of Tend's could take it", async () => {
    const { tend, mac } = ready();
    await look(tend);
    mac.keyboard({ tend: true });
    const press = () =>
      tend.call("computer.key", { window: 7, keys: ["return"] });
    expect((await press()).kind).toBe("done");
    await tend.call("computer.takeOver", { why: "typing" });
    const before = mac.asked.length;
    expect(why(await press())).toContain("Tend's own chat");
    expect(
      why(await tend.call("computer.type", { ...click, text: "a" })),
    ).toContain("Tend's own chat");
    expect(mac.asked.slice(before).map((one) => one.tool)).not.toContain(
      "press_key",
    );
  });

  test("a role that picks the two old names still loads, and is told what replaced them", async () => {
    const g = garden({
      toolkits: [computer, leavingOut],
      roles: [
        defineRole({
          ...role("older", []),
          tools: ["computer.screen", "computer.move"],
        } as unknown as Parameters<typeof defineRole>[0]),
      ],
    });
    const older = g.wear("older");
    for (const call of ["computer.screen", "computer.move"])
      expect(why(await older.call(call, {}))).toContain(
        "computer.windows and computer.look",
      );
    expect(g.world.processes.ran()).toEqual([]);
  });

  test("nothing is typed when the Mac cannot say whether a password field has the keyboard", async () => {
    const { tend, mac } = ready((asked) =>
      asked.tool === "check_permissions"
        ? { ...text("no answer"), isError: true }
        : calmMac(asked),
    );
    expect(
      (await tend.call("computer.type", { ...click, text: "a" })).kind,
    ).toBe("refused");
    expect(mac.asked.map((one) => one.tool)).not.toContain("type_text");
  });

  test("a password field is the person's, whether it is named or pointed at", async () => {
    const { tend, mac } = ready((asked) =>
      asked.tool === "get_window_state"
        ? text("", {
            snapshot_id: "s00000001",
            tree_markdown: "- [1] AXTextField",
            screenshot_width: 1280,
            screenshot_height: 800,
            window_bounds: { x: 100, y: 50, width: 640, height: 400 },
            elements: [
              {
                element_token: "s00000001:1",
                role: "AXTextField",
                subrole: "AXSecureTextField",
                frame: { x: 200, y: 100, w: 40, h: 20 },
              },
            ],
          })
        : calmMac(asked),
    );
    await tend.call("computer.look", { window: 7 });
    for (const [call, input] of [
      ["computer.type", { ...click, text: "tulip" }],
      ["computer.set", { ...click, value: "tulip" }],
      ["computer.key", { ...click, keys: ["t"] }],
      ["computer.type", { window: 7, x: 240, y: 120, text: "tulip" }],
    ] as const)
      expect(why(await tend.call(call, input))).toContain("password field");
    expect(mac.asked.map((one) => one.tool)).not.toContain("type_text");
    expect(
      (
        await tend.call("computer.type", {
          window: 7,
          x: 900,
          y: 700,
          text: "a",
        })
      ).kind,
    ).toBe("done");
  });
});
