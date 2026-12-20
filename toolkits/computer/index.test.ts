import { describe, expect, test } from "bun:test";
import {
  CallName,
  defineRole,
  done,
  MCP_PROXY_RESULT,
  type Answer,
  type Json,
  type Tend,
} from "tend";
import { garden } from "tend/testing";
import computer from "./index";

const helper = "/opt/tend/tend-computer";
const pixels = "/9j/2Q==";
const shot = {
  width: 1280,
  height: 800,
  target: "display+focus",
  image: pixels,
};
const bytes = (text: string) => new TextEncoder().encode(text);
const ends = (code: number, stdout: string, stderr: string) =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code },
      stdout: bytes(stdout),
      stderr: bytes(stderr),
    },
  }) as const;
const captured = ends(0, JSON.stringify(shot), "");
const posted = ends(0, "posted\n", "");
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

const ready = () => {
  const g = garden({
    toolkits: [computer],
    roles: [role("driver", ["computer"]), role("watcher", [])],
  });
  const driver = g.wear("driver");
  const processes = g.world.processes;
  processes.script(helper, captured);
  return { g, driver, processes };
};

const why = (answer: Answer) =>
  answer.kind === "refused" ? answer.refusal.why : null;
const look = async (driver: Tend) => {
  const answer = await driver.call("computer.screen", {});
  if (answer.kind !== "done") throw new Error(String(why(answer)));
  const result = answer.done[MCP_PROXY_RESULT] as {
    content: [{ text: string }, { data: string }];
  };
  const { frame } = JSON.parse(result.content[0].text) as { frame: string };
  expect(frame).toBeString();
  expect(answer.done[MCP_PROXY_RESULT]).toEqual({
    content: [
      {
        type: "text",
        text: JSON.stringify({ frame, width: 1280, height: 800 }),
      },
      { type: "image", mimeType: "image/jpeg", data: pixels },
    ],
    isError: false,
  });
  return frame;
};

describe("the person's Mac", () => {
  test("only a role carrying computer can see the screen, which travels as pixels over MCP", async () => {
    const { driver, g, processes } = ready();
    expect((await g.wear("watcher").call("computer.screen", {})).kind).toBe(
      "refused",
    );
    expect(processes.ran()).toHaveLength(0);
    await look(driver);
    expect(g.record().ranOn).toEqual([
      {
        machine: "local",
        call: CallName.spelled("computer.screen"),
        input: {},
      },
    ]);
    expect(processes.ran()).toEqual([
      {
        program: helper,
        cwd: "/",
        args: [],
        env: [],
        stdin: bytes('{"action":"screen"}'),
      },
    ]);
  });

  test("a lost link never redirects control to the agent's machine", async () => {
    const { g, driver, processes } = ready();
    g.breakOnce("onMachine", 0);
    expect((await driver.call("computer.screen", {})).kind).toBe("refused");
    expect(processes.ran()).toHaveLength(0);
  });

  const actions = [
    ["click", { x: 1279, y: 799, button: "left", count: 2 }],
    ["move", { x: 0, y: 0 }],
    ["scroll", { x: 64, y: 45, direction: "down", pixels: 300 }],
    ["drag", { x: 12, y: 22, toX: 124, toY: 440 }],
    ["key", { key: "a", modifiers: ["command", "shift"] }],
    ["type", { text: "hello 🌱\n$(echo 'quoted')" }],
  ] as const;
  for (const [action, input] of actions) {
    test(
      action + " uses the frame once, with data on stdin and no shell",
      async () => {
        const { driver, processes } = ready();
        const frame = await look(driver);
        processes.script(helper, posted);
        const act = () =>
          driver.call(`computer.${action}`, { frame, ...input });
        expect(await act()).toEqual(done("posted", action));
        expect(why(await act())).toContain("computer.screen");
        expect(processes.ran()).toHaveLength(2);
        const sent = processes.ran()[1]!;
        expect([
          sent.program,
          sent.args,
          sent.env,
          JSON.parse(new TextDecoder().decode(sent.stdin)),
        ]).toEqual([helper, [], [], { action, target: shot.target, ...input }]);
      },
    );
  }

  test("a newer view, expiry and concurrent inputs cannot reuse a frame", async () => {
    const { driver, g, processes } = ready();
    const move = (frame: string) =>
      driver.call("computer.move", { frame, x: 1, y: 2 });
    const old = await look(driver);
    const fresh = await look(driver);
    expect(why(await move(old))).toContain("computer.screen");
    g.clock.advance(121_000);
    expect(why(await move(fresh))).toContain("computer.screen");
    const frame = await look(driver);
    processes.script(helper, posted);
    expect(
      (await Promise.all([move(frame), move(frame)]))
        .map((answer) => answer.kind)
        .sort(),
    ).toEqual(["done", "refused"]);
    expect(processes.ran()).toHaveLength(4);
  });

  test("invalid input never reaches the helper", async () => {
    const { driver, processes } = ready();
    const frame = await look(driver);
    const invalid: [string, Json][] = [
      ["move", { frame, x: 1280, y: 0 }],
      ["move", { frame, x: 1.5, y: 0 }],
      ["drag", { frame, x: 0, y: 0, toX: 3, toY: 800 }],
      ["click", { frame, x: -1, y: 5, button: "left", count: 1 }],
      ["click", { frame, x: 0, y: 5, button: "left", count: 200 }],
      ["scroll", { frame, x: 8, y: 1, direction: "up", pixels: 0 }],
      ["type", { frame, text: "" }],
      ["type", { frame, text: "a".repeat(5000) }],
      ["key", { frame, key: "unknown", modifiers: [] }],
      ["key", { frame, key: "a", modifiers: ["run"] }],
      ["screen", { machine: "devbox" }],
    ];
    for (const [action, input] of invalid)
      expect((await driver.call(`computer.${action}`, input)).kind).toBe(
        "refused",
      );
    expect(processes.ran()).toHaveLength(1);
  });

  test("partial pixels and a lost acknowledgement cannot be used to retry an action", async () => {
    const { driver, processes } = ready();
    processes.script(
      helper,
      ends(0, JSON.stringify({ ...shot, image: "/9j/AAAA" }), ""),
    );
    expect((await driver.call("computer.screen", {})).kind).toBe("refused");
    processes.script(helper, captured);
    const frame = await look(driver);
    processes.script(helper, ends(0, "", ""));
    const move = () => driver.call("computer.move", { frame, x: 1, y: 2 });
    expect(why(await move())).toContain("confirm");
    expect(why(await move())).toContain("computer.screen");
    expect(processes.ran()).toHaveLength(3);
  });

  test("failed capture, denied input and unexpected helper output never report success", async () => {
    const { driver, processes } = ready();
    for (const stdout of [
      "bad json",
      "{}",
      JSON.stringify({ ...shot, image: "broken!" }),
    ]) {
      processes.script(helper, ends(0, stdout, ""));
      expect((await driver.call("computer.screen", {})).kind).toBe("refused");
    }
    processes.script(helper, ends(1, "", "Screen Recording is off"));
    expect(why(await driver.call("computer.screen", {}))).toContain(
      "Screen Recording",
    );
    processes.script(helper, captured);
    const frame = await look(driver);
    processes.script(helper, ends(1, "", "Accessibility is off"));
    const type = () => driver.call("computer.type", { frame, text: "example" });
    expect(why(await type())).toContain("Accessibility");
    expect(why(await type())).toContain("computer.screen");
  });
});
