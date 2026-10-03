import { resolve } from "node:path";

import type { ManagedCommandRunner } from "./managed-command";

const WITHOUT_PROVIDER = [
  "CLAUDE_CODE_USE_VERTEX", "ANTHROPIC_VERTEX_PROJECT_ID", "VERTEX_LOCATION",
  "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_FOUNDRY", "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_PROFILE",
  "ANTHROPIC_FEDERATION_RULE_ID", "ANTHROPIC_ORGANIZATION_ID",
  "CLAUDECODE",
];
export type ClaudeCodeOutcome =
  | { status: "completed"; output: string }
  | { status: "skipped"; reason: string };

const isUsageLimit = (text: string): boolean => /(?:usage (?:limit|cap|quota)|you(?:'ve| have) hit your limit|out of (?:available )?usage)/i.test(text);

export const runClaudeCode = async (
  runner: ManagedCommandRunner,
  input: { environment: Readonly<Record<string, string | undefined>>; cwd: string; prompt: string; signal?: AbortSignal; onReaped?: (reaped: Promise<void>) => void },
): Promise<ClaudeCodeOutcome> => {
  if (input.prompt.trim().length === 0 || input.prompt.length > 8_000) throw new Error("The Claude Code prompt must be between 1 and 8000 characters.");
  const environment = input.environment;
  if (environment.HOME === undefined || environment.HOME === "") throw new Error("Claude Code needs HOME in its supplied environment.");
  const minimalEnv = [
    `HOME=${environment.HOME}`,
    `PATH=${environment.PATH ?? "/usr/local/bin:/usr/bin:/bin"}`,
    ...["USER", "XDG_CONFIG_HOME", "TMPDIR"].flatMap((key) => environment[key] === undefined ? [] : [`${key}=${environment[key]}`]),
  ];
  const argv = [
    "env", ...WITHOUT_PROVIDER.flatMap((key) => ["-u", key]), "-i", ...minimalEnv,
    "claude", "-p", input.prompt,
    "--permission-mode", "acceptEdits", "--setting-sources", "",
    "--settings", JSON.stringify({
      permissions: { blockReadsOutsideWorkingDirectories: true },
      sandbox: { enabled: true, allowUnsandboxedCommands: false, failIfUnavailable: true, filesystem: { denyWrite: ["~/.config/tend", resolve(input.cwd, ".git")] } },
    }),
    "--tools", "Read,Edit,Write,Glob,Grep",
    "--append-system-prompt", "Work only in this checkout. Edit files, but do not run tests, commit, push, or change repository configuration; the calling worker inspects and tests your edits.",
    "--mcp-config", '{"mcpServers":{}}', "--strict-mcp-config",
    "--output-format", "json",
  ];
  const result = await runner.run(argv, { cwd: input.cwd, source: "claude-code", timeoutMs: 30 * 60_000, ...(input.signal === undefined ? {} : { signal: input.signal }), ...(input.onReaped === undefined ? {} : { onReaped: input.onReaped }) });
  let response: unknown;
  try { response = JSON.parse(result.stdout); } catch { /* CLI failures may be plain text. */ }
  const message = typeof response === "object" && response !== null && "result" in response && typeof response.result === "string"
    ? response.result : result.stdout || result.stderr;
  const didFail = result.exitCode !== 0 || (typeof response === "object" && response !== null && "is_error" in response && response.is_error === true);
  if (didFail) {
    if (isUsageLimit(`${message}\n${result.stderr}`)) return { status: "skipped", reason: "Claude Code's usage limit was reached." };
    throw new Error(`Claude Code failed: ${message.trim().slice(0, 2_000) || `exit ${result.exitCode}`}`);
  }
  if (typeof response === "object" && response !== null && "permission_denials" in response && Array.isArray(response.permission_denials) && response.permission_denials.length > 0) {
    throw new Error("Claude Code could not complete: permission denied.");
  }
  if (typeof response !== "object" || response === null || !("result" in response) || typeof response.result !== "string") {
    throw new Error("Claude Code returned an invalid response.");
  }
  return { status: "completed", output: response.result.slice(0, 8_000) };
};
