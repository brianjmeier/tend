// Loaded explicitly by Pi with extension discovery and built-in tools disabled.
// Use the same isolated board and tools as the Claude Code trials.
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

export default async function boardTools(pi: Pi) {
  const client = new Client({ name: "visual-kit", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.env.EVAL_BUN!,
      args: [process.env.EVAL_SERVER!],
      cwd: process.env.EVAL_ROOT!,
      env: {
        EVAL_LOG_PATH: process.env.EVAL_LOG_PATH!,
        EVAL_CONFIG: process.env.EVAL_CONFIG!,
      },
    }),
  );
  pi.on("session_shutdown", () => client.close());
  const { tools } = await client.listTools();
  for (const { name, description, inputSchema } of tools) {
    pi.registerTool({
      name,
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
