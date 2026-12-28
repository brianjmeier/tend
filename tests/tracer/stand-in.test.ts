import { afterEach, describe, expect, test } from "bun:test";
import { noJudge } from "../../packages/programs/src/fake";
import { NO_SIGNS } from "../../packages/programs/src/spent";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { ADAPTERS } from "../../packages/programs/src/adapters";
import {
  prompt,
  shellLine,
  type LaunchPlan,
  type Program,
  type ProgramEvent,
  type Running,
} from "../../packages/programs/src/index";
import { ProgramName } from "../../packages/protocol/src/index";
import { localMachine } from "../../packages/world/src/index";
import { realWorld } from "../../packages/world/src/real";
import { installUnder } from "../../packages/world/src/install";

const STAND_IN = resolve(import.meta.dir, "stand-in.ts");
const ENTRY = resolve(import.meta.dir, "../../apps/daemon/src/tend-daemon.ts");
const CLAUDE_CODE = ProgramName.spelled("claude-code");
const TOKEN = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0))
    await rm(folder, { recursive: true, force: true });
});

const planIn = (folder: string, server: string): LaunchPlan => ({
  cwd: folder,
  folder: `${folder}-run`,
  guidance: { items: [] },
  skills: [],
  route: {
    program: CLAUDE_CODE,
    credential: { kind: "own" },
    model: null,
    effort: null,
  },
  mcp: {
    command: process.execPath,
    args: [server],
    env: { TEND_TENDY_TOKEN: TOKEN },
  },
  hook: null,
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: `${folder}-secrets/run-1.env`,
  programTools: "all",
  project: null,
});

const standIn = (folder: string): Program =>
  ADAPTERS["claude-code"].make(
    {
      world: realWorld(),
      homes: `${folder}/homes`,
      spent: NO_SIGNS,
      judge: noJudge,
    },
    {
      name: CLAUDE_CODE,
      kind: "claude-code",
      machine: localMachine(),
      executable: STAND_IN,
      on: true,
    },
  );

const helped = (plan: LaunchPlan, socket: string): LaunchPlan => ({
  ...plan,
  mcp: {
    command: process.execPath,
    args: [ENTRY, "helper", "mcp", "--socket", socket],
    env: { TEND_TENDY_TOKEN: TOKEN },
  },
  hook: {
    command: process.execPath,
    args: [
      ENTRY,
      "helper",
      "hook",
      "--socket",
      socket,
      "--kind",
      "claude-code",
    ],
    env: { TEND_TENDY_TOKEN: TOKEN },
  },
});

const turnThrough = async (
  running: Running,
  said: string,
): Promise<readonly ProgramEvent[]> => {
  const events = running.events()[Symbol.asyncIterator]();
  expect(await running.deliver(prompt(said))).toEqual({ kind: "taken" });
  const seen: ProgramEvent[] = [];
  let got = await events.next();
  while (got.done !== true && got.value.kind !== "turn-ended") {
    seen.push(got.value);
    got = await events.next();
  }
  return seen;
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const daemonAt = (socket: string, tool: string, answered: unknown) => {
  const bearers: (string | null)[] = [];
  const paths: string[] = [];
  const daemon = Bun.serve({
    unix: socket,
    fetch: async (request) => {
      bearers.push(request.headers.get("authorization"));
      paths.push(new URL(request.url).pathname);
      const message = (await request.json()) as {
        readonly id?: number;
        readonly method: string;
      };
      if (message.id === undefined) return new Response(null, { status: 202 });
      const answer = (result: object): Response =>
        Response.json({ jsonrpc: "2.0", id: message.id, result });
      if (message.method === "initialize")
        return answer({
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "tend", version: "0" },
        });
      if (message.method === "tools/list")
        return answer({
          tools: [{ name: tool, inputSchema: { type: "object" } }],
        });
      return answer({
        content: [{ type: "text", text: JSON.stringify(answered) }],
        structuredContent: answered,
        isError: false,
      });
    },
  });
  return { daemon, bearers, paths };
};

const saidIn = (
  seen: readonly ProgramEvent[],
  kind: "message" | "thinking",
): string => {
  const items = new Set(
    seen.flatMap((event) =>
      event.kind === "item-opened" && event.what.kind === kind
        ? [event.item]
        : [],
    ),
  );
  return seen
    .map((event) =>
      event.kind === "text-delta" && items.has(event.item) ? event.text : "",
    )
    .join("");
};

describe("Claude Code's adapter, the stand-in and the helper together", () => {
  test("a command whose hook cannot reach the daemon never runs, and the program hears why", async () => {
    const folder = await mkdtemp(`${tmpdir()}/tend-unreached-`);
    folders.push(folder);
    const world = realWorld();
    const end = new AbortController();
    try {
      const plan = helped(
        planIn(`${folder}/work`, ""),
        `${folder}/nobody.sock`,
      );
      await world.files.createDirAll(plan.cwd);
      await world.files.createDirAll(plan.folder);
      const launch = await standIn(folder).launch(plan, end.signal);
      if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
      const seen = await turnThrough(launch.running, "run `touch made`");
      const opened = seen.find(
        (event) =>
          event.kind === "item-opened" && shellLine(event.what) !== null,
      );
      if (opened?.kind !== "item-opened")
        throw new Error(`no command item in ${JSON.stringify(seen)}`);
      expect(shellLine(opened.what)).toBe("touch made");
      const closed = seen.find(
        (event) => event.kind === "item-closed" && event.item === opened.item,
      );
      expect(closed?.kind === "item-closed" && closed.outcome.kind).toBe(
        "blocked",
      );
      expect(JSON.stringify(seen)).toContain("could not be reached");
      expect(await exists(`${plan.cwd}/made`)).toBe(false);
      expect(await world.files.list(plan.cwd)).toEqual([]);
    } finally {
      end.abort();
    }
  });

  test("a 'put jam on the shelf' turn reaches Tend's socket as the Tendy, is not judged by the hook, and reads back as a done shelf_put", async () => {
    const folder = await mkdtemp(`${tmpdir()}/tend-chain-`);
    folders.push(folder);
    const socket = installUnder(folder).socket;
    const { daemon, bearers, paths } = daemonAt(socket, "shelf_put", ["jam"]);
    const world = realWorld();
    const end = new AbortController();
    try {
      const plan = helped(planIn(`${folder}/work`, ""), socket);
      await world.files.createDirAll(plan.cwd);
      await world.files.createDirAll(plan.folder);
      const launch = await standIn(folder).launch(plan, end.signal);
      if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
      const seen = await turnThrough(launch.running, "put jam on the shelf");
      const tool = seen.find(
        (event) => event.kind === "item-opened" && event.what.kind === "tool",
      );
      if (tool?.kind !== "item-opened")
        throw new Error(`no tool item in ${JSON.stringify(seen)}`);
      expect(tool.what).toEqual({ kind: "tool", tool: "shelf_put" });
      expect(seen).toContainEqual({
        kind: "item-closed",
        item: tool.item,
        outcome: { kind: "done" },
      });
      expect([saidIn(seen, "thinking"), saidIn(seen, "message")]).toEqual([
        "Reading what was asked: put jam on the shelf",
        "I put jam on the shelf.",
      ]);
      expect(bearers.length).toBeGreaterThanOrEqual(3);
      expect(bearers.every((bearer) => bearer === `Bearer ${TOKEN}`)).toBe(
        true,
      );
      expect([...new Set(paths)]).toEqual(["/v1/mcp"]);
    } finally {
      end.abort();
      await daemon.stop(true);
    }
  });

  test("a Tend call asked for after a startup notice in the same message still calls the tool", async () => {
    const folder = await mkdtemp(`${tmpdir()}/tend-chain-`);
    folders.push(folder);
    const socket = installUnder(folder).socket;
    const { daemon } = daemonAt(socket, "lantern_read", { stamp: "fresh" });
    const world = realWorld();
    const end = new AbortController();
    try {
      const plan = helped(planIn(`${folder}/work`, ""), socket);
      await world.files.createDirAll(plan.cwd);
      await world.files.createDirAll(plan.folder);
      const launch = await standIn(folder).launch(plan, end.signal);
      if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
      const seen = await turnThrough(
        launch.running,
        [
          "FYI from Tend, to know and consider:",
          "Tend changed some of what you read when you started.",
          "Your skill `role` changed: open it.",
          'call the Tend tool lantern.read with {"stamp":"fresh"}',
        ].join("\n\n"),
      );
      expect(saidIn(seen, "message")).toBe('Tend answered: {"stamp":"fresh"}');
    } finally {
      end.abort();
      await daemon.stop(true);
    }
  });
});
