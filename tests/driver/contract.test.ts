import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { macDriver } from "../../apps/pack/src/mac-driver";
import { realWorld } from "../../packages/world/src/real";
import { isRecord } from "../../packages/protocol/src/index";
import {
  eachLine,
  openDriver,
  saidIn,
  type Driver,
} from "../../toolkits/computer/driver";
import { systemOf } from "../../toolkits/computer/system";
import { misfit, TOOLS } from "../../toolkits/computer/fixtures";
import { inOurWords } from "../../toolkits/computer/words";
import { isGitHubsMac } from "./where";

const REPO = resolve(import.meta.dir, "../..");
const FETCHED_WITHIN_MS = 6 * 60_000;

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

/** The driver Tend ships, fetched and signed as the packer does without a certificate. */
const fetched = async (contents: string): Promise<string> => {
  const world = realWorld();
  const env = [["PATH", "/usr/bin:/bin"]] as const;
  const why = await macDriver(world, REPO, contents, env);
  if (why !== null) throw new Error(why);
  const program = `${contents}/MacOS/cua-driver`;
  // Its own signature names the app it came in, so macOS ends it anywhere else.
  const signed = Bun.spawnSync(["codesign", "--force", "--sign", "-", program]);
  if (signed.exitCode !== 0) throw new Error(signed.stderr.toString());
  return program;
};

const answerOf = ({ outputSchema }: Listed): Shape =>
  outputSchema!.anyOf!.find((one) => one.properties !== undefined)!;

// It never acts, and never reads a window.
describe.skipIf(!isGitHubsMac(process.env, process.platform))(
  "the driver Tend ships",
  () => {
    const listed = new Map<string, Listed>();
    let driver: Driver | undefined;
    let contents = "";
    let program = "";
    const never = new AbortController().signal;

    beforeAll(async () => {
      contents = await mkdtemp(join(tmpdir(), "tend-driver-"));
      program = await fetched(contents);
      for (const tool of await toolsOf(program)) listed.set(tool.name, tool);
      const opened = await openDriver(
        realWorld(),
        program,
        systemOf(realWorld(), null).driver,
        () => {},
      );
      if (typeof opened === "string") throw new Error(opened);
      driver = opened;
    }, FETCHED_WITHIN_MS);
    afterAll(async () => {
      await driver?.close();
      await rm(contents, { recursive: true, force: true });
    });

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
      const windows = answerOf(listed.get("list_windows")!).properties!
        .windows!;
      expect(windows.items!.required).toEqual(
        expect.arrayContaining(["window_id", "pid", "app_name", "title"]),
      );
      const look = answerOf(listed.get("get_window_state")!).properties!;
      expect(Object.keys(look)).toEqual(
        expect.arrayContaining([
          "snapshot_id",
          "window_title",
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
      const {
        element_token,
        frame,
        in_web_content,
        is_password,
        parent_index,
      } = look.elements!.items!.properties!;
      expect(element_token).toBeDefined();
      // What keeps a password out of an answer rests on these.
      expect(is_password!.type).toContain("boolean");
      expect(parent_index!.type).toContain("integer");
      expect(in_web_content!.type).toContain("boolean");
      expect(
        listed.get("get_window_state")!.inputSchema.properties!.since!.type,
      ).toBe("string");
      expect(look.since_status!.type).toContain("string");
      expect(look.tree_diff!.type).toContain("string");
      expect([...frame!.required!].sort()).toEqual(["h", "w", "x", "y"]);
    });

    test("has no tool whose name would reach a Tendy", () => {
      for (const name of [...listed.keys()].filter((one) => one.includes("_")))
        expect(inOurWords(`Do this first. Then use ${name}.`)).not.toContain(
          name,
        );
    });

    // No tool but one that reads a window says this, so it is looked up in the program.
    test("has the word Tend reads for a window that did not change", async () => {
      const bytes = Buffer.from(await Bun.file(program).arrayBuffer());
      expect(bytes.includes("no_change")).toBe(true);
    });

    test("refuses an argument it does not know, one it misses and a tool it does not have, in the stand-in's words", async () => {
      for (const [tool, input] of [
        ["list_windows", { x: 1 }],
        ["get_window_state", {}],
        ["no_such_tool", {}],
      ] as const) {
        const told = await driver!.call(tool, input, never, never);
        expect(told.kind === "refused" ? told.why : "").toStartWith(
          misfit({ tool, input })!,
        );
      }
    }, 20_000);
  },
);
