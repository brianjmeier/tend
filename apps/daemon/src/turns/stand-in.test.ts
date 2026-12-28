import { afterEach, expect, test } from "bun:test";
import { noJudge } from "../../../../packages/programs/src/fake";
import { NO_SIGNS } from "../../../../packages/programs/src/spent";
import { attached } from "../attached/index";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { ProgramName, TendyId } from "../../../../packages/protocol/src/index";
import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import { type LaunchPlan } from "../../../../packages/programs/src/index";
import { localMachine } from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { conversations, routeNamesOf, type TurnRow } from "./index";

const CLAUDE_CODE = ProgramName.spelled("claude-code");
const STAND_IN = resolve(
  import.meta.dir,
  "../../../../tests/tracer/stand-in.ts",
);
const BUILDER = TendyId.spelled("t-builder");

const MCP = `
const decoder = new TextDecoder()
let held = ""
for await (const chunk of Bun.stdin.stream()) {
  held += decoder.decode(chunk)
  let end = held.indexOf("\\n")
  while (end >= 0) {
    const message = JSON.parse(held.slice(0, end))
    held = held.slice(end + 1)
    end = held.indexOf("\\n")
    const answer = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }) + "\\n")
    if (message.method === "initialize") answer({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "0" } })
    if (message.method === "tools/list") answer({ tools: [{ name: "shelf_put", inputSchema: { type: "object" } }] })
    if (message.method === "tools/call") answer({ content: [{ type: "text", text: "shelved" }], isError: false })
  }
}
`;

const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0))
    await rm(folder, { recursive: true, force: true });
});

test("a conversation over the Claude Code stand-in writes its rows to disk, and a second reader pages them", async () => {
  const folder = await mkdtemp(`${tmpdir()}/tend-turns-`);
  folders.push(folder);
  await writeFile(`${folder}/mcp.ts`, MCP);
  const world = realWorld();
  const life = new AbortController();
  try {
    const plan: LaunchPlan = {
      cwd: `${folder}/work`,
      folder: `${folder}/run`,
      guidance: { items: [] },
      skills: [],
      route: {
        program: CLAUDE_CODE,
        credential: { kind: "own" },
        model: null,
        effort: null,
      },
      mcp: { command: process.execPath, args: [`${folder}/mcp.ts`], env: {} },
      hook: { command: "/nonexistent/tend-helper", args: ["hook"], env: {} },
      resume: null,
      server: "tend_0123456789abcdef",
      withoutMcp: [],
      valuesAt: `${folder}/secrets/run-1.env`,
      programTools: "all",
      project: null,
    };
    await world.files.createDirAll(plan.cwd);
    await world.files.createDirAll(plan.folder);
    const program = ADAPTERS["claude-code"].make(
      { world, homes: `${folder}/homes`, spent: NO_SIGNS, judge: noJudge },
      {
        kind: "claude-code",
        name: CLAUDE_CODE,
        machine: localMachine(),
        executable: STAND_IN,
        on: true,
      },
    );
    const launch = await program.launch(plan, life.signal);
    if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
    const kept = conversations(
      world,
      `${folder}/turns`,
      attached(world, `${folder}/turns`),
      async () => null,
      {
        reminded: () => true,
        forking: () => false,
        signedOut: () => false,
        paced: () => false,
        waitsFor: (tendy, why) => `${tendy} ${why}`,
      },
      (tool) => tool,
      life.signal,
      () => {},
      async () => "no move in this test",
      async () => {},
      () => {},
      () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
      (_name, work) => work(),
    );
    const ended = (async () => {
      for await (const { event } of kept.events.subscribe(life.signal))
        if (event.kind === "ended") return;
    })();
    const conversation = kept.open(
      BUILDER,
      launch.running,
      program.can(),
      program.limits(),
      plan.route,
    );
    expect(
      await conversation.deliver({
        by: { kind: "person" },
        words: "put jam on the shelf",
        kind: "words",
        id: null,
        goes: "now",
        files: [],
        pointed: [],
        letter: null,
        pressed: null,
        from: "here",
        seen: null,
      }),
    ).toEqual({ kind: "started" });
    await ended;
    const rows: TurnRow[] = [
      { kind: "turn", edge: "opened" },
      {
        kind: "person",
        words: "put jam on the shelf",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "thinking",
        words: "Reading what was asked: put jam on the shelf",
        cut: { kind: "whole" },
      },
      {
        kind: "tool",
        tool: "shelf_put",
        called: { kind: "tend" },
        input: { kind: "said", input: { item: "jam" } },
        output: "shelved",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      {
        kind: "agent",
        words: "I put jam on the shelf.",
        ended: { kind: "whole" },
      },
      { kind: "turn", edge: "ended" },
    ];
    expect((await conversation.page(null)).rows.map((row) => row.row)).toEqual(
      rows,
    );
    const reader = conversations(
      world,
      `${folder}/turns`,
      attached(world, `${folder}/turns`),
      async () => null,
      {
        reminded: () => true,
        forking: () => false,
        signedOut: () => false,
        paced: () => false,
        waitsFor: (tendy, why) => `${tendy} ${why}`,
      },
      (tool) => tool,
      life.signal,
      () => {},
      async () => "no move in this test",
      async () => {},
      () => {},
      () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
      (_name, work) => work(),
    );
    expect(
      (await reader.pages(BUILDER).page(null)).rows.map((row) => row.row),
    ).toEqual(rows);
  } finally {
    life.abort();
  }
}, 20_000);
