import type { ActionSection, InferActionInput, Tend } from "tend";

import { runClaudeCode } from "./claude-code";
import { createManagedCommandRunner, runChecked, type ManagedCommandRunner } from "./managed-command";
import type { WorkerRoster } from "./worker-roster";

const input = { prompt: { type: "string", description: "A bounded Claude Code prompt. For a simplification pass, begin with /simplify and name the changed files." } } as const;

export const createClaudeCodeAction = <Region, Card>(
  roster: Pick<WorkerRoster, "entries">,
  options: { runnerFor?: (tend: Tend<Region, Card>) => ManagedCommandRunner; requiresClean?: boolean; onlyIsolated?: boolean } = {},
) => {
  const active = new Map<string, { controller: AbortController; settled: Promise<unknown> }>();
  const closing = new Set<string>();
  const action: ActionSection<Region, Card> = {
    description: "Run Claude Code in write mode in your recorded checkout. Requires a locally signed-in Team account with usage credits disabled and no higher-priority active provider/profile; a usage-limit response skips the pass but may leave partial edits to inspect. The child cannot commit or push; decide what to keep yourself. No other session's checkout can be named.",
    access: "context",
    input,
    run: async (tend, request: InferActionInput<typeof input>, ctx) => {
      if (ctx.caller.kind !== "agent") throw new Error("Only an agent in its own checkout can run Claude Code.");
      const sessionId = ctx.caller.sessionId;
      if (!ctx.sessions.some((session) => session.id === sessionId && session.machine === ctx.machine)) throw new Error("The calling session is not on this board's machine.");
      const entry = (await roster.entries()).find((candidate) => candidate.sessionId === sessionId && candidate.archived !== true && candidate.departed !== true);
      if (entry?.workspace === undefined || entry.workspace.mode === "foreign") throw new Error("Claude Code requires the calling session's recorded checkout.");
      if (options.onlyIsolated === true && entry.workspace.mode !== "isolated") throw new Error("Claude Code here requires a PRs-owned reviewer checkout, not a handed-over Worker's checkout.");
      const cwd = entry.workspace.cwd;
      if (closing.has(sessionId)) throw new Error("The calling session is being removed.");
      if (active.has(sessionId)) throw new Error("Claude Code is already running for this session.");
      const controller = new AbortController();
      const runner = (options.runnerFor ?? createManagedCommandRunner)(tend);
      const settled = (async () => {
        if (options.requiresClean === true) {
          const status = await runChecked(runner, ["git", "status", "--porcelain=v1", "--untracked-files=all"], { cwd, signal: controller.signal, timeoutMs: 30_000, source: "claude-code-preflight" });
          if (status.trim() !== "") throw new Error("Commit or remove changes in this checkout before running Claude Code.");
        }
        if (controller.signal.aborted) throw new Error("Claude Code was cancelled.");
        return runClaudeCode(runner, { cwd, prompt: request.prompt, signal: controller.signal });
      })();
      active.set(sessionId, { controller, settled });
      try { return await settled; }
      finally { active.delete(sessionId); }
    },
  };
  return {
    action,
    stop: async (sessionId: string) => {
      closing.add(sessionId);
      const running = active.get(sessionId);
      if (running === undefined) return;
      running.controller.abort();
      await running.settled.catch(() => {});
    },
    resume: (sessionId: string) => { closing.delete(sessionId); },
  };
};
