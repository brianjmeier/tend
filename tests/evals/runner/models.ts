import { digest } from "./files";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { Role } from "../../../packages/tend/src/role";
import { installRole, type Inventory } from "./role";
import type { Trace } from "./trace";

export function isolatedEnv(cwd: string) {
  const home = join(cwd, "home");
  const pi = join(home, ".pi/agent");
  mkdirSync(pi, { recursive: true });
  if (process.env.TEND_EVAL_PI_MODELS)
    writeFileSync(join(pi, "models.json"), process.env.TEND_EVAL_PI_MODELS, {
      mode: 0o600,
    });
  const transport = [
    "PATH",
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL",
    "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
  ];
  return {
    ...Object.fromEntries(
      transport.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]),
    ),
    HOME: home,
    TMPDIR: cwd,
    CLAUDE_CONFIG_DIR: join(home, ".claude"),
    PI_CODING_AGENT_DIR: pi,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_CACHE_HOME: join(home, ".cache"),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
  };
}

export async function outputOf(
  cwd: string,
  args: string[],
  env = isolatedEnv(cwd),
  input?: string,
) {
  const child = Bun.spawn(args, {
    cwd,
    env,
    stdin: input ? Buffer.from(input) : "ignore",
    stdout: "pipe",
    stderr: "ignore",
    timeout: 180000,
  });
  const [text, exit] = await Promise.all([
    new Response(child.stdout).text(),
    child.exited,
  ]);
  if (exit) throw new Error("Reader exited " + exit);
  return text;
}
export async function askClaude(
  model: string,
  cwd: string,
  prompt: string,
  options: string[],
) {
  const result = JSON.parse(
    await outputOf(cwd, [
      "claude",
      "-p",
      prompt,
      "--model",
      model,
      "--output-format",
      "json",
      "--strict-mcp-config",
      "--no-session-persistence",
      "--setting-sources",
      "project",
      "--tools",
      "",
      ...options,
    ]),
  );
  if (result.is_error || !result.structured_output)
    throw new Error("Missing structured reader answer");
  return {
    text: [
      result.structured_output.choice,
      result.structured_output.quote,
    ].join("\n"),
    models: Object.keys(result.modelUsage ?? {}),
  };
}

export type Turn = { text: string; models: string[]; opened: string[] };
export type Launch = {
  brief: string;
  prompts: readonly string[];
  server: string;
  config: string;
};
export type Author = {
  launch: string;
  turns: Turn[];
  trace: Trace;
  state: unknown;
};
export type Settings = {
  model: string;
  reader: string;
  effort?: string;
  timeout: number;
};

// The same process and MCP garden survive follow-ups. Don't expose the next
// prompt until the previous turn has produced its terminal response.
export async function author(
  cwd: string,
  role: Role,
  inventory: Inventory,
  id: string,
  launch: Launch,
  settings: Settings,
) {
  const { model, effort, timeout } = settings;
  const pi = model.startsWith("pi:");
  const setup = installRole(role, cwd, inventory, launch.brief, pi);
  const log = join(cwd, "evidence.json");
  const env = {
    EVAL_LOG_PATH: log,
    EVAL_CONFIG: launch.config,
    TEND_EVAL_ID: id,
  };
  const mcp = join(cwd, "mcp.json");
  writeFileSync(
    mcp,
    JSON.stringify({
      mcpServers: {
        tend: { command: process.execPath, args: [launch.server], env },
      },
    }),
  );
  const args = pi
    ? [
        "pi",
        "--no-session",
        "--no-builtin-tools",
        "--no-extensions",
        "--no-skills",
        ...setup.paths.flatMap((path) => ["--skill", path]),
        "--no-context-files",
        "--no-prompt-templates",
        "--no-approve",
        "--extension",
        resolve(import.meta.dir, "pi.ts"),
        "--thinking",
        effort ?? "low",
        "--mode",
        "rpc",
        "--model",
        model.slice(3),
        "--append-system-prompt",
        setup.guidance,
      ]
    : [
        "claude",
        "-p",
        "--model",
        model,
        ...(effort ? ["--effort", effort] : []),
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--verbose",
        "--strict-mcp-config",
        "--mcp-config",
        mcp,
        "--plugin-dir",
        setup.folder,
        "--no-session-persistence",
        "--setting-sources",
        "project",
        "--tools",
        "Skill,ToolSearch",
        "--allowedTools",
        [
          "mcp__tend",
          ...inventory.skills.map((k) => "Skill(tend:" + k.name + ")"),
        ].join(","),
        "--permission-mode",
        "dontAsk",
        "--append-system-prompt",
        setup.guidance,
      ];
  const child = Bun.spawn(args, {
    cwd,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
    env: {
      ...isolatedEnv(cwd),
      ...env,
      EVAL_SKILLS: JSON.stringify(setup.paths),
      EVAL_BUN: process.execPath,
      EVAL_ROOT: resolve(import.meta.dir, "../../.."),
      EVAL_SERVER: launch.server,
    },
  });
  const turns: Turn[] = [];
  const prompt = () => {
    writeFileSync(log + ".turn", String(turns.length + 1));
    const message = launch.prompts[turns.length];
    child.stdin.write(
      JSON.stringify(
        pi
          ? { type: "prompt", message }
          : { type: "user", message: { role: "user", content: message } },
      ) + "\n",
    );
    child.stdin.flush();
  };
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill(9);
  }, timeout);
  const requested = new Map<string, string>();
  let opened: string[] = [],
    connected = pi;
  try {
    prompt();
    const lines = createInterface({ input: Readable.from(child.stdout) });
    for await (const line of lines) {
      if (!line.trim()) continue;
      const e = JSON.parse(line);
      if (pi) {
        if (e.type === "response" && e.success === false)
          throw new Error("Pi rejected prompt");
        if (
          e.type === "tool_execution_end" &&
          !e.isError &&
          e.toolName === "read" &&
          e.result?.details?.skill
        )
          opened.push(e.result.details.skill);
        if (e.type !== "agent_end") continue;
        const answer = e.messages?.findLast(
          (m: { role: string }) => m.role === "assistant",
        );
        if (answer?.stopReason !== "stop" || !answer.model)
          throw new Error("No completed Pi answer");
        const text = answer.content
          .filter((b: { type: string }) => b.type === "text")
          .map((b: { text: string }) => b.text)
          .join("\n");
        turns.push({
          text,
          models: [answer.provider + "/" + answer.model],
          opened,
        });
      } else {
        if (e.type === "system" && e.subtype === "init") {
          connected =
            e.mcp_servers?.some(
              (s: { name: string; status: string }) =>
                s.name === "tend" && s.status === "connected",
            ) &&
            inventory.skills.every((k) =>
              e.skills?.includes("tend:" + k.name),
            ) &&
            e.skills.filter((name: string) => name.startsWith("tend:"))
              .length === inventory.skills.length;
          if (!connected)
            throw new Error("Missing Claude skills or MCP server");
        }
        for (const block of e.message?.content ?? []) {
          if (block.type === "tool_use" && block.name === "Skill")
            requested.set(block.id, block.input.skill);
          if (block.type === "tool_result" && !block.is_error) {
            const name = requested.get(block.tool_use_id);
            if (name?.startsWith("tend:")) opened.push(name.slice(5));
          }
        }
        if (e.type !== "result") continue;
        if (!connected || e.is_error || typeof e.result !== "string")
          throw new Error("No completed Claude answer");
        turns.push({
          text: e.result,
          models: Object.keys(e.modelUsage ?? {}),
          opened,
        });
      }
      opened = [];
      if (turns.length === launch.prompts.length) {
        child.stdin.end();
        break;
      }
      prompt();
    }
    const exit = await child.exited;
    if (timedOut) throw new Error("Author timed out");
    if (exit || turns.length !== launch.prompts.length || !existsSync(log))
      throw new Error("Incomplete author session, exit " + exit);
    const {
      trace,
      inventory: listed,
      ...state
    } = JSON.parse(readFileSync(log, "utf8"));
    if (listed !== digest(inventory.tools))
      throw new Error("Advertised tools changed during the run");
    return { launch: setup.guidance, turns, trace, state } satisfies Author;
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill(9);
  }
}
