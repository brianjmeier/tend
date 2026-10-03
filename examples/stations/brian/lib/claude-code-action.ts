import type { ActionProps, ActionSection, InferActionInput, Tend } from "tend";

import { runClaudeCode } from "./claude-code";
import { runChecked, type ManagedCommandRunner } from "./managed-command";
import type { WorkerRoster } from "./worker-roster";

const input = { prompt: { type: "string", description: "A bounded Claude Code prompt. For a simplification pass, begin with /simplify and name the changed files." } } as const;

type Session = ActionProps["sessions"][number];
type Running = { controller: AbortController; joined: Promise<void> };
type Fence = { epoch?: number; lastActiveAt?: string };
type Registry = {
  active: Map<string, Running>;
  closing: Map<string, Fence>;
  generation: Map<string, number>;
};

const REGISTRY_KEY = Symbol.for("tend.brian.claude-code-action");
const registry = (): Registry => {
  const standing = Reflect.get(globalThis, REGISTRY_KEY) as Registry | undefined;
  if (standing !== undefined) return standing;
  const created: Registry = { active: new Map(), closing: new Map(), generation: new Map() };
  Reflect.set(globalThis, REGISTRY_KEY, created);
  return created;
};

const wasRevivedSince = (fence: Fence, session: Session): boolean => {
  if (!session.alive) return false;
  if (fence.epoch !== undefined) return session.conversation !== undefined && session.conversation.epoch > fence.epoch;
  return fence.lastActiveAt !== undefined && session.lastActiveAt !== undefined && session.lastActiveAt > fence.lastActiveAt;
};

export const createClaudeCodeAction = <Region, Card>(
  roster: Pick<WorkerRoster, "entries">,
  options: { environment: Readonly<Record<string, string | undefined>>; runnerFor: (tend: Tend<Region, Card>) => ManagedCommandRunner; requiresClean?: boolean; onlyIsolated?: boolean; allowTeamUsage?: boolean },
) => {
  const state = registry();
  const advance = (sessionId: string): void => { state.generation.set(sessionId, (state.generation.get(sessionId) ?? 0) + 1); };
  const action: ActionSection<Region, Card> = {
    description: "Run Claude Code in write mode in your recorded checkout when Team usage has been explicitly enabled. Until the operator verifies the active billing route, this action skips without launching Claude. A usage-limit response also skips but may leave partial edits to inspect. The child has file editing tools only; decide what to keep yourself. No other session's checkout can be named.",
    access: "station",
    input,
    run: async (tend, request: InferActionInput<typeof input>, ctx) => {
      if (ctx.caller.kind !== "agent") throw new Error("Only an agent in its own checkout can run Claude Code.");
      const sessionId = ctx.caller.sessionId;
      const generation = state.generation.get(sessionId) ?? 0;
      const session = ctx.sessions.find((candidate) => candidate.id === sessionId && candidate.machine === ctx.machine);
      if (session === undefined) throw new Error("The calling session is not on this board's machine.");
      const entry = (await roster.entries()).find((candidate) => candidate.sessionId === sessionId && candidate.archived !== true && candidate.departed !== true);
      if (generation !== (state.generation.get(sessionId) ?? 0)) throw new Error("Claude Code was cancelled.");
      if (entry?.workspace === undefined || !("cwd" in entry.workspace)) throw new Error("Claude Code requires the calling session's recorded checkout.");
      if (options.onlyIsolated === true && entry.workspace.mode !== "isolated") throw new Error("Claude Code here requires a PRs-owned reviewer checkout, not a handed-over Worker's checkout.");
      const fence = state.closing.get(sessionId);
      if (fence !== undefined) {
        if (!wasRevivedSince(fence, session)) throw new Error("The calling session is being removed.");
        state.closing.delete(sessionId);
        advance(sessionId);
      }
      if (!session.alive) throw new Error("Revive the calling session before running Claude Code.");
      if (state.active.has(sessionId)) throw new Error("Claude Code is already running for this session.");
      if (options.allowTeamUsage !== true) return { status: "skipped", reason: "Team Claude use is disabled until its billing route is verified." };
      const cwd = entry.workspace.cwd;
      const controller = new AbortController();
      const reaped: Promise<void>[] = [];
      const onReaped = (completion: Promise<void>) => { void completion.catch(() => undefined); reaped.push(completion); };
      const runner = options.runnerFor(tend);
      const settled = (async () => {
        if (options.requiresClean === true) {
          const status = await runChecked(runner, ["git", "status", "--porcelain=v1", "--untracked-files=all"], { cwd, signal: controller.signal, onReaped, timeoutMs: 30_000, source: "claude-code-preflight" });
          if (status.trim() !== "") throw new Error("Commit or remove changes in this checkout before running Claude Code.");
        }
        if (controller.signal.aborted) throw new Error("Claude Code was cancelled.");
        return runClaudeCode(runner, { environment: options.environment, cwd, prompt: request.prompt, signal: controller.signal, onReaped });
      })();
      const joined = settled.then(() => Promise.all(reaped), () => Promise.all(reaped)).then(() => undefined);
      const running = { controller, joined };
      state.active.set(sessionId, running);
      try { return await settled; }
      finally {
        await joined;
        if (state.active.get(sessionId) === running) state.active.delete(sessionId);
      }
    },
  };
  return {
    action,
    stop: async (sessionId: string, session?: Session) => {
      if (session === undefined) state.closing.delete(sessionId);
      else state.closing.set(sessionId, { epoch: session.conversation?.epoch, lastActiveAt: session.lastActiveAt });
      advance(sessionId);
      const running = state.active.get(sessionId);
      if (running === undefined) return;
      running.controller.abort();
      await running.joined;
    },
    resume: (sessionId: string) => { state.closing.delete(sessionId); advance(sessionId); },
  };
};
