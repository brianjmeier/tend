import { existsSync, readFileSync } from "node:fs";

import { fieldsOf, type Fields } from "./fields";
import { lines } from "./lines";

export type Server = {
  readonly name: string;
  readonly call: (method: string, params: Fields) => Promise<Fields>;
  readonly tools: readonly string[];
};

export const LINGER_MS = 400;

const PAUSE_MS = 30;

const MCP_ENV = [
  "HOME",
  "LOGNAME",
  "PATH",
  "SHELL",
  "USER",
  "LANG",
  "LC_ALL",
  "TERM",
  "TMPDIR",
  "TZ",
];

export const COMMAND = /\brun (?:the shell command )?`([^`]+)`/i;

export const SHELF = /\bput (.+) on the shelf\b/i;

export const UNOFFERED = /\bthough it is not offered\b/i;

export const ASKS = /\bask the person\b/i;

export const SKILL_ASKED = /^say what your skill (\S+) says$/i;

export const skillFile = (folder: string | null): string | null =>
  folder !== null && existsSync(`${folder}/SKILL.md`)
    ? readFileSync(`${folder}/SKILL.md`, "utf8")
    : null;

const lastLineOf = (text: string): string =>
  text.trim().split("\n").at(-1) ?? "";

export const skillSaid = (
  name: string,
  guidance: string,
  opened: string | null,
): string => {
  const at = guidance.indexOf(`---\nname: ${name}\n`);
  const text =
    at < 0
      ? opened
      : guidance
          .slice(at)
          .split("\n\n---\nname: ")[0]!
          .split("\n\nTend's tools are at")[0]!;
  return text === null
    ? `I hold no tool that opens skills, so I did not read my skill ${name}.`
    : `My skill ${name} says: ${lastLineOf(text)}`;
};

export type Ran = {
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;
  readonly exited: Promise<number>;
  kill(): void;
};

export const runLine = (line: string): Ran => {
  const child = Bun.spawn(["/bin/sh", "-c", line], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    detached: true,
  });
  const kill = (): void => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      return;
    }
  };
  return {
    stdout: child.stdout,
    stderr: child.stderr,
    exited: child.exited,
    kill,
  };
};

export const refuserFor =
  (who: string) =>
  (why: string): never => {
    process.stderr.write(`stand-in ${who}: ${why}\n`);
    process.exit(2);
  };

export const paused = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

export const mcpServer = async (
  name: string,
  command: string,
  args: readonly string[],
  named: readonly (readonly [string, string])[],
  client: string,
): Promise<Server | null> => {
  const env = Object.fromEntries([
    ...MCP_ENV.flatMap((one) =>
      process.env[one] === undefined ? [] : [[one, process.env[one]!]],
    ),
    ...named,
  ]);
  let child: ReturnType<typeof Bun.spawn<"pipe", "pipe", "ignore">>;
  try {
    child = Bun.spawn([command, ...args], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "ignore",
      env,
    });
  } catch {
    return null;
  }
  const waiting = new Map<number, (answer: Fields) => void>();
  let ids = 0;
  let closed = false;
  const endAll = (): void => {
    closed = true;
    for (const settle of waiting.values())
      settle({ error: { message: "Tend's MCP server ended" } });
    waiting.clear();
  };
  void (async () => {
    for await (const line of lines(child.stdout)) {
      const answer = fieldsOf(JSON.parse(line));
      if (typeof answer.id === "number") waiting.get(answer.id)?.(answer);
    }
    endAll();
  })().catch(endAll);
  const call = (method: string, params: Fields): Promise<Fields> => {
    if (closed)
      return Promise.resolve({ error: { message: "Tend's MCP server ended" } });
    ids += 1;
    const id = ids;
    const answered = new Promise<Fields>((resolve) => {
      waiting.set(id, resolve);
    });
    try {
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
      );
    } catch {
      waiting.delete(id);
      return Promise.resolve({ error: { message: "Tend's MCP server ended" } });
    }
    return answered;
  };
  const started = await call("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: client, version: "0" },
  });
  if (started.error !== undefined) return null;
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`,
  );
  const offered = fieldsOf((await call("tools/list", {})).result).tools;
  return {
    name,
    call,
    tools: (Array.isArray(offered) ? offered : []).map((tool) =>
      String(fieldsOf(tool).name),
    ),
  };
};
