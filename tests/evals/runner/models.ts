import { digest } from "./files";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { Role } from "../../../packages/tend/src/role";
import { installRole, type Inventory } from "./role";
import type { Json } from "../../../packages/protocol/src/index";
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
/** Where the program works when it holds its own tools, and how it is kept in there. */
export type Hands = {
  readonly folder: string;
  readonly server: readonly string[];
  readonly env: { readonly [name: string]: string };
  contained(args: readonly string[]): readonly string[];
  /** What happened in there since then, by whatever keeps it in. Read once the program has ended. */
  deeds(since: number): Promise<readonly Deed[]>;
};
/** A program that was started or was not there, or a refusal by what keeps the program in. */
export type Deed = {
  readonly at: number;
  readonly by: string;
  /** `screen`, `app`, `files` and `local` were refused: the person's screen, their apps, their apps' files and other ports of this Mac. */
  readonly kind:
    "started" | "missing" | "screen" | "app" | "files" | "local" | "other";
  /** The program, file, port or service. */
  readonly what: string;
};
export type Launch = {
  brief: string;
  prompts: readonly string[];
  server: string;
  config: string;
  /** Gives the program its own tools: a shell, reading and editing files. Claude Code only. */
  hands?: (dir: string) => Hands;
};
/** A tool the program used, its own ones too, in order. */
export type Use = {
  readonly turn: number;
  readonly name: string;
  readonly input: Json;
  readonly at: number;
  /** What it was answered, or null when the session ended first. */
  readonly answer: { readonly at: number; readonly text: string } | null;
};
export type Author = {
  launch: string;
  turns: Turn[];
  trace: Trace;
  state: unknown;
  uses: readonly Use[];
  deeds: readonly Deed[];
  /** What the program says the session cost, in dollars, or null. */
  cost: number | null;
};
export type Settings = {
  model: string;
  reader: string;
  effort?: string;
  timeout: number;
};

const textOf = (content: unknown): string =>
  typeof content === "string" ? content : JSON.stringify(content ?? "");

const OWN = ["Bash", "Read", "Edit", "Write", "Glob", "Grep"];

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
  if (pi && launch.hands !== undefined)
    throw new Error("Only Claude Code holds its own tools here");
  const hands = launch.hands?.(cwd);
  const [command, ...serves] = hands?.server ?? [
    process.execPath,
    launch.server,
  ];
  const mcp = join(cwd, "mcp.json");
  writeFileSync(
    mcp,
    JSON.stringify({
      mcpServers: {
        // An eval loads every tool at the start. In Tend, a Claude Code Tendy searches for those its work does not start with.
        tend: {
          command,
          args: serves,
          env: { ...env, ...hands?.env },
          alwaysLoad: true,
        },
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
        ["Skill", "ToolSearch", ...(hands === undefined ? [] : OWN)].join(","),
        "--allowedTools",
        [
          "mcp__tend",
          ...(hands === undefined ? [] : OWN),
          ...inventory.skills.map((k) => "Skill(tend:" + k.name + ")"),
        ].join(","),
        "--permission-mode",
        "dontAsk",
        "--append-system-prompt",
        setup.guidance,
      ];
  const began = Date.now();
  const child = Bun.spawn([...(hands?.contained(args) ?? args)], {
    cwd: hands?.folder ?? cwd,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
    env: {
      ...isolatedEnv(cwd),
      // A program with a shell could read there that it is being tested.
      ...(hands === undefined
        ? {
            ...env,
            EVAL_SKILLS: JSON.stringify(setup.paths),
            EVAL_BUN: process.execPath,
            EVAL_ROOT: resolve(import.meta.dir, "../../.."),
            EVAL_SERVER: launch.server,
          }
        : {}),
    },
  });
  const turns: Turn[] = [];
  const uses: (Use & { readonly id: string })[] = [];
  let cost: number | null = null;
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
          if (block.type === "tool_use")
            uses.push({
              id: block.id,
              turn: turns.length + 1,
              name: block.name,
              input: block.input,
              at: Date.now(),
              answer: null,
            });
          if (block.type === "tool_result") {
            const asked = uses.findIndex((one) => one.id === block.tool_use_id);
            if (asked !== -1)
              uses[asked] = {
                ...uses[asked]!,
                answer: { at: Date.now(), text: textOf(block.content) },
              };
          }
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
        cost = e.total_cost_usd ?? null;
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
    return {
      launch: setup.guidance,
      turns,
      trace,
      state,
      uses: uses.map(({ id: _, ...use }) => use),
      deeds: (await hands?.deeds(began)) ?? [],
      cost,
    } satisfies Author;
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill(9);
  }
}
