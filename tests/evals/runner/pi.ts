// Loaded explicitly by Pi with extension discovery and built-in tools disabled.
// Use the same isolated garden and tools as the Claude Code trials.
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

type Pi = {
  registerTool: (tool: {
    name: string;
    label: string;
    description: string;
    parameters: object;
    execute: (id: string, args: Record<string, unknown>) => Promise<unknown>;
  }) => void;
  on: (event: "session_shutdown", stop: () => Promise<void>) => void;
};

export default async function evalTools(pi: Pi) {
  const folders: string[] = JSON.parse(process.env.EVAL_SKILLS!);
  const files = new Map(
    folders.map((dir) => [join(dir, "SKILL.md"), basename(dir)]),
  );
  pi.registerTool({
    name: "read",
    label: "read",
    description: "Read the contents of a file.",
    parameters: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    },
    async execute(_id, { path }) {
      const skill = typeof path === "string" && files.get(path);
      if (!skill)
        throw new Error(
          "Only installed skills are available in this test garden.",
        );
      return {
        content: [{ type: "text", text: readFileSync(String(path), "utf8") }],
        details: { skill },
      };
    },
  });
  const client = new Client({ name: "tend-eval", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.env.EVAL_BUN!,
      args: [process.env.EVAL_SERVER!],
      cwd: process.env.EVAL_ROOT!,
      env: {
        EVAL_LOG_PATH: process.env.EVAL_LOG_PATH!,
        EVAL_CONFIG: process.env.EVAL_CONFIG!,
        TEND_EVAL_ID: process.env.TEND_EVAL_ID!,
      },
    }),
  );
  pi.on("session_shutdown", () => client.close());
  const { tools } = await client.listTools();
  for (const { name, description, inputSchema } of tools) {
    pi.registerTool({
      name: "mcp__tend__" + name,
      label: name,
      description: description ?? name,
      parameters: inputSchema,
      async execute(_id, args) {
        const answer = await client.callTool({ name, arguments: args });
        return {
          content: answer.content,
          details: {},
          isError: answer.isError,
        };
      },
    });
  }
}
