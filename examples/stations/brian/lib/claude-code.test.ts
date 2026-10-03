import { expect, test } from "bun:test";

import { runClaudeCode } from "./claude-code";
import type { ManagedCommandOptions, ManagedCommandResult, ManagedCommandRunner } from "./managed-command";

const fake = (result: ManagedCommandResult) => {
  const calls: { argv: readonly string[]; options: ManagedCommandOptions | undefined }[] = [];
  const runner: ManagedCommandRunner = {
    run: async (argv, options) => { calls.push({ argv, options }); return result; },
  };
  return { runner, calls };
};

test("runs Claude Code in write mode in the caller's checkout without the inherited paid provider routes", async () => {
  const { runner, calls } = fake({ exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "Simplified parser.ts" }), stderr: "" });
  expect(await runClaudeCode(runner, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, cwd: "/workspace/review", prompt: "/simplify parser.ts" })).toEqual({ status: "completed", output: "Simplified parser.ts" });
  expect(calls).toHaveLength(1);
  const { argv, options } = calls[0]!;
  expect(argv.slice(0, 2)).toEqual(["env", "-u"]);
  expect(argv).toContain("-i");
  expect(argv.some((part) => part.startsWith("HOME="))).toBe(true);
  expect(argv.some((part) => part.startsWith("PATH="))).toBe(true);
  expect(argv).not.toContain("Bash(bun test *)");
  for (const key of ["CLAUDE_CODE_USE_VERTEX", "ANTHROPIC_VERTEX_PROJECT_ID", "VERTEX_LOCATION", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_FOUNDRY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_PROFILE", "CLAUDECODE"]) {
    expect(argv).toContain(key);
  }
  expect(argv).toContain("claude");
  expect(argv).toContain("-p");
  expect(argv).toContain("/simplify parser.ts");
  expect(argv).toContain("acceptEdits");
  expect(argv[argv.indexOf("--append-system-prompt") + 1]).toContain("calling worker inspects and tests");
  expect(argv[argv.indexOf("--setting-sources") + 1]).toBe("");
  expect(JSON.parse(argv[argv.indexOf("--settings") + 1]!)).toMatchObject({ permissions: { blockReadsOutsideWorkingDirectories: true }, sandbox: { enabled: true, allowUnsandboxedCommands: false, failIfUnavailable: true, filesystem: { denyWrite: ["~/.config/tend", "/workspace/review/.git"] } } });
  expect(argv).toContain("json");
  expect(argv[argv.indexOf("--tools") + 1]).toBe("Read,Edit,Write,Glob,Grep");
  expect(argv).not.toContain("--allowedTools");
  expect(argv).not.toContain("--disallowedTools");
  expect(argv[argv.indexOf("--mcp-config") + 1]).toBe('{"mcpServers":{}}');
  expect(argv).toContain("--strict-mcp-config");
  expect(options).toMatchObject({ cwd: "/workspace/review", source: "claude-code" });
});

test("returns a skip only for a usage ceiling, not for another failed run or a failed turn inside a zero exit", async () => {
  const limited = fake({ exitCode: 1, stdout: "You've hit your usage limit. Resets at 10am.", stderr: "" });
  expect(await runClaudeCode(limited.runner, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, cwd: "/workspace/review", prompt: "/simplify" })).toEqual({ status: "skipped", reason: "Claude Code's usage limit was reached." });
  const limitedTurn = fake({ exitCode: 0, stdout: JSON.stringify({ is_error: true, result: "You've hit your usage limit. Reset at 10am." }), stderr: "" });
  expect(await runClaudeCode(limitedTurn.runner, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, cwd: "/workspace/review", prompt: "/simplify" })).toMatchObject({ status: "skipped" });
  const failedTurn = fake({ exitCode: 0, stdout: JSON.stringify({ is_error: true, result: "Permission denied while editing" }), stderr: "" });
  await expect(runClaudeCode(failedTurn.runner, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, cwd: "/workspace/review", prompt: "/simplify" })).rejects.toThrow("Permission denied while editing");
  const denied = fake({ exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "I could not edit.", permission_denials: [{ tool_name: "Edit" }] }), stderr: "" });
  await expect(runClaudeCode(denied.runner, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, cwd: "/workspace/review", prompt: "/simplify" })).rejects.toThrow("permission denied");
  const failedCommand = fake({ exitCode: 1, stdout: "", stderr: "Not logged in" });
  await expect(runClaudeCode(failedCommand.runner, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, cwd: "/workspace/review", prompt: "/simplify" })).rejects.toThrow("Not logged in");
});

test("refuses empty prompts and malformed successful responses", async () => {
  const { runner, calls } = fake({ exitCode: 0, stdout: "", stderr: "" });
  await expect(runClaudeCode(runner, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, cwd: "/workspace/review", prompt: "  " })).rejects.toThrow("prompt");
  expect(calls).toEqual([]);
  await expect(runClaudeCode(runner, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, cwd: "/workspace/review", prompt: "/simplify" })).rejects.toThrow("invalid response");
});
