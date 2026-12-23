import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { isRecord } from "tend";
import { realWorld } from "../../packages/world/src/real";
import { eachLine, openDriver, saidIn, type Driver } from "./driver";
import { misfit, TOOLS } from "./fixtures";

/** The driver Tend ships, which `bun run test computer` names. It never acts, and never reads a window. */
const PROGRAM = process.env.TEND_CUA_DRIVER;

type Shape = {
  readonly type?: string | readonly string[];
  readonly enum?: readonly string[];
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean;
  readonly properties?: { readonly [name: string]: Shape };
  readonly items?: Shape;
  readonly anyOf?: readonly Shape[];
};
type Listed = {
  readonly name: string;
  readonly inputSchema: Shape;
  readonly outputSchema?: Shape;
};

const toolsOf = async (program: string): Promise<readonly Listed[]> => {
  const started = await realWorld().processes.pipe({
    program,
    args: ["mcp", "--direct", "--embedded"],
    cwd: "/",
    env: [
      ["CUA_DRIVER_EMBEDDED", "1"],
      ["CUA_DRIVER_RS_TELEMETRY_ENABLED", "false"],
      ["CUA_TELEMETRY_ENABLED", "false"],
      ["CUA_DRIVER_RS_UPDATE_CHECK", "false"],
    ],
    stdin: new Uint8Array(),
  });
  if (started.kind !== "started") throw new Error(`${program} did not start`);
  const { input, output } = started.piped;
  let tools: readonly Listed[] = [];
  const heard = eachLine(output, (line) => {
    const { id, result } = saidIn(line);
    if (id !== 2 || !isRecord(result)) return;
    tools = result.tools as readonly Listed[];
    void input.close();
  });
  const greeting = {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "tend", version: "1" },
  };
  for (const message of [
    { id: 1, method: "initialize", params: greeting },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list", params: {} },
  ])
    await input.write(
      new TextEncoder().encode(
        `${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`,
      ),
    );
  await heard;
  return tools;
};

const answerOf = ({ outputSchema }: Listed): Shape =>
  outputSchema!.anyOf!.find((one) => one.properties !== undefined)!;

describe.skipIf(PROGRAM === undefined)("the driver Tend ships", () => {
  const listed = new Map<string, Listed>();
  let driver: Driver;
  const never = new AbortController().signal;

  beforeAll(async () => {
    for (const tool of await toolsOf(PROGRAM!)) listed.set(tool.name, tool);
    const opened = await openDriver(realWorld(), PROGRAM!);
    if (typeof opened === "string") throw new Error(opened);
    driver = opened;
  }, 30_000);
  afterAll(() => driver?.close());

  test("takes every argument Tend sends, needs no other, and refuses what the stand-in refuses", () => {
    for (const [name, { needs, takes }] of Object.entries(TOOLS)) {
      const input = listed.get(name)?.inputSchema;
      expect({
        name,
        needs: [...(input?.required ?? [])].sort(),
        strict: input?.additionalProperties,
        takes: Object.fromEntries(
          [...Object.keys(takes), "session"].map((argument) => {
            const shape = input?.properties?.[argument];
            return [argument, shape?.enum ?? shape?.type];
          }),
        ),
      }).toEqual({
        name,
        needs: [...needs].sort(),
        strict: false,
        takes: { ...takes, session: "string" } as never,
      });
    }
  });

  test("answers with the fields Tend reads", () => {
    const windows = answerOf(listed.get("list_windows")!).properties!.windows!;
    expect(windows.items!.required).toEqual(
      expect.arrayContaining(["window_id", "pid", "app_name", "title"]),
    );
    const look = answerOf(listed.get("get_window_state")!).properties!;
    expect(Object.keys(look)).toEqual(
      expect.arrayContaining([
        "snapshot_id",
        "tree_markdown",
        "screenshot_width",
        "screenshot_height",
      ]),
    );
    expect([...look.window_bounds!.required!].sort()).toEqual([
      "height",
      "width",
      "x",
      "y",
    ]);
    const { element_token, frame } = look.elements!.items!.properties!;
    expect(element_token).toBeDefined();
    expect([...frame!.required!].sort()).toEqual(["h", "w", "x", "y"]);
  });

  test("says whether a password field has the keyboard", async () => {
    const told = await driver.call("check_permissions", {}, never);
    if (told.kind === "refused") throw new Error(told.why);
    expect(told.facts).toHaveProperty("secure_event_input_enabled");
  }, 20_000);

  test("refuses an argument it does not know, one it misses and a tool it does not have, in the stand-in's words", async () => {
    for (const [tool, input] of [
      ["check_permissions", { x: 1 }],
      ["get_window_state", {}],
      ["no_such_tool", {}],
    ] as const) {
      const told = await driver.call(tool, input, never);
      expect(told.kind === "refused" ? told.why : "").toStartWith(
        misfit({ tool, input })!,
      );
    }
  }, 20_000);
});
