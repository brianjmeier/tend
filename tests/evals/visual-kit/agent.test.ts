import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import {
  VISUAL_KIT_RECIPES,
  VISUAL_KIT_SKILL,
} from "../../../toolkits/board/visual-kit";
import { installAgent, loadAgent } from "./agent";

const dirs: string[] = [];
const temporary = () => {
  const dir = mkdtempSync(join(tmpdir(), "visual-kit-test-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

test("the real Agent discovers the shipped skill on demand in both programs", async () => {
  const agent = await loadAgent();
  const visual = agent.skills.find((s) => s.name === "visual-kit")!;
  expect(visual.body).toContain(VISUAL_KIT_SKILL.body);
  expect(visual.body).toContain(VISUAL_KIT_RECIPES.walkthrough.statements);
  for (const pi of [false, true]) {
    const setup = installAgent(temporary(), agent, "A sample brief", pi, true);
    const control = installAgent(
      temporary(),
      agent,
      "A sample brief",
      pi,
      false,
    );
    expect(setup.guidance).toBe(control.guidance);
    expect(setup.guidance).toContain("A sample brief");
    expect(setup.guidance).not.toContain("visual-kit");
    expect(setup.guidance).not.toContain(
      VISUAL_KIT_RECIPES.walkthrough.statements,
    );
    expect(control.paths.some((path) => path.endsWith("/visual-kit"))).toBe(
      false,
    );
    for (const skill of agent.skills) {
      const path = join(setup.folder, "skills", skill.name);
      expect(setup.paths).toContain(path);
      expect(readFileSync(join(path, "SKILL.md"), "utf8")).toBe(skill.body);
    }
  }
});

test("the eval exposes the shipped tool inventory, handles notes in memory and blocks external actions", async () => {
  const { tools } = await loadAgent();
  const log = join(temporary(), "log.json");
  const client = new Client({ name: "test", version: "1" });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [join(import.meta.dir, "mcp-server.ts")],
        env: { EVAL_LOG_PATH: log, EVAL_CONFIG: "full" },
      }),
    );
    const listed = (await client.listTools()).tools;
    expect<unknown>(
      listed.map(({ name, description, inputSchema }) => ({
        name,
        description,
        inputSchema,
      })),
    ).toEqual(
      tools.map((t) => ({
        name: t.mcp,
        description: t.says,
        inputSchema: t.input,
      })),
    );
    const example = VISUAL_KIT_RECIPES.walkthrough;
    const drawn = await client.callTool({
      name: "board_note",
      arguments: {
        name: "example",
        title: example.title,
        statements: example.statements,
      },
    });
    expect(drawn.isError).toBe(false);
    const show = await client.callTool({
      name: "messages_show",
      arguments: { key: "example", what: example.title, at: { kind: "none" } },
    });
    expect(show.isError).toBe(false);
    const blocked = await client.callTool({
      name: "garden_start",
      arguments: {},
    });
    expect(blocked.isError).toBe(true);
    const record = JSON.parse(readFileSync(log, "utf8"));
    expect(record.blocked).toEqual(["garden.start"]);
    expect(record.attempts[0].accepted).toBe(true);
    expect(record.finalBoardText).toContain(example.title);
  } finally {
    await client.close();
  }
});
