import { expect, test } from "bun:test";
import type { ActionProps, Tend } from "tend";

import { createClaudeCodeAction } from "./claude-code-action";
import type { ManagedCommandRunner } from "./managed-command";
import type { WorkerRoster, RosterEntry } from "./worker-roster";

const entry = (sessionId: string, workspace: RosterEntry["workspace"]): RosterEntry => ({
  slot: sessionId, role: "background", origin: { kind: "user" }, supervisor: null,
  root: sessionId, goal: "review", sessionId, workspace,
});

const fixture = (entries: RosterEntry[], command?: ManagedCommandRunner, requiresClean = false, onlyIsolated = false, factory: typeof createClaudeCodeAction = createClaudeCodeAction) => {
  const calls: { argv: readonly string[]; cwd?: string }[] = [];
  const roster = { entries: async () => entries } as WorkerRoster;
  const runner: ManagedCommandRunner = {
    run: async (argv, options) => {
      calls.push({ argv, cwd: options?.cwd });
      return { exitCode: 0, stdout: JSON.stringify({ result: "Done", is_error: false }), stderr: "" };
    },
  };
  const { action, stop, resume } = factory(roster, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, runnerFor: () => command ?? runner, requiresClean, onlyIsolated, allowTeamUsage: true });
  const station = (caller: ActionProps["caller"], sessions = ["reviewer"], glance: Partial<ActionProps["sessions"][number]> = {}): ActionProps => ({
    id: "prs", title: "Pull Requests", machine: "host", caller, checked: null, agentChoice: { kind: "not-requested" }, requests: [], asked: [], fallback: null, signal: new AbortController().signal,
    sessions: sessions.map((id) => ({ id, callsign: `called-${id}`, displayName: id, alive: true, machine: "host", terminal: "zellij", ...glance })),
  });
  const invoke = (caller: ActionProps["caller"], sessions?: string[], glance?: Partial<ActionProps["sessions"][number]>): Promise<unknown> => Promise.resolve(action.run({} as Tend, { prompt: "/simplify" } as never, station(caller, sessions, glance)));
  return { action, stop, resume, station, invoke, calls };
};

test("an agent runs Claude Code only in its own rostered workspace", async () => {
  const f = fixture([entry("reviewer", { mode: "isolated", cwd: "/clones/reviewer", repository: "tend", branch: "review" }), entry("another", { mode: "shared", cwd: "/clones/another" })]);
  expect(f.action.access).toBe("station");
  expect(await f.invoke({ kind: "agent", sessionId: "reviewer" })).toEqual({ status: "completed", output: "Done" });
  expect(f.calls.map(({ cwd }) => cwd)).toEqual(["/clones/reviewer"]);
  await expect(f.invoke({ kind: "user" })).rejects.toThrow("agent");
  await expect(f.invoke({ kind: "agent", sessionId: "another" })).rejects.toThrow("on this board");
  expect(f.calls).toHaveLength(1);
});

test("a conversation-only Worker cannot run a checkout-scoped command", async () => {
  const f = fixture([entry("reviewer", { mode: "conversation" })]);
  await expect(f.invoke({ kind: "agent", sessionId: "reviewer" })).rejects.toThrow("recorded checkout");
  expect(f.calls).toEqual([]);
});

test("a production action with no verified Team route skips before any command starts", async () => {
  const roster = { entries: async () => [entry("reviewer", { mode: "isolated", cwd: "/clones/reviewer", repository: "tend", branch: "review" })] };
  let started = false;
  const { action } = createClaudeCodeAction(roster, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" }, runnerFor: () => { started = true; throw new Error("should not start"); } });
  const ctx = fixture([], undefined).station({ kind: "agent", sessionId: "reviewer" });
  expect(await action.run({} as Tend, { prompt: "/simplify" } as never, ctx)).toEqual({ status: "skipped", reason: expect.stringContaining("disabled") });
  expect(started).toBe(false);
});

test("a moved Workers-origin author cannot start a PRs-owned subprocess", async () => {
  const author = fixture([entry("author", { mode: "shared", cwd: "/clones/author" })], undefined, true, true);
  await expect(author.invoke({ kind: "agent", sessionId: "author" }, ["author"])).rejects.toThrow("handed-over Worker");
  expect(author.calls).toEqual([]);
});

test("the PR reviewer cannot launch simplification until its checkout is committed", async () => {
  const calls: string[][] = [];
  let dirty = true;
  const runner: ManagedCommandRunner = {
    run: async (argv) => {
      calls.push([...argv]);
      if (argv[0] === "git") return { exitCode: 0, stdout: dirty ? " M parser.ts\n" : "", stderr: "" };
      return { exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "Simplified" }), stderr: "" };
    },
  };
  const f = fixture([entry("reviewer", { mode: "isolated", cwd: "/clones/reviewer", repository: "tend", branch: "review" })], runner, true);
  await expect(f.invoke({ kind: "agent", sessionId: "reviewer" })).rejects.toThrow("Commit or remove changes");
  expect(calls.map(([name]) => name)).toEqual(["git"]);
  dirty = false;
  expect(await f.invoke({ kind: "agent", sessionId: "reviewer" })).toEqual({ status: "completed", output: "Simplified" });
  expect(calls.map(([name]) => name)).toEqual(["git", "git", "env"]);
});

test("archiving cancels and joins a running Claude process before its checkout can be removed", async () => {
  const started = Promise.withResolvers<AbortSignal>();
  let attempts = 0;
  const runner: ManagedCommandRunner = {
    run: async (_argv, options) => {
      attempts += 1;
      if (attempts > 1) return { exitCode: 0, stdout: JSON.stringify({ is_error: false, result: "Done" }), stderr: "" };
      const signal = options?.signal;
      if (signal === undefined) throw new Error("Missing cancellation signal.");
      started.resolve(signal);
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true }));
    },
  };
  const f = fixture([entry("reviewer", { mode: "shared", cwd: "/clones/reviewer" })], runner);
  const running = f.invoke({ kind: "agent", sessionId: "reviewer" });
  const observed = running.then(() => ({ ok: true as const }), (error: unknown) => ({ ok: false as const, error }));
  const signal = await Promise.race([started.promise, observed.then((outcome) => { if (outcome.ok) throw new Error("Claude Code finished before cancellation."); throw outcome.error; })]);
  await f.stop("reviewer", f.station({ kind: "agent", sessionId: "reviewer" }).sessions[0]);
  expect(signal.aborted).toBe(true);
  expect(await observed).toMatchObject({ ok: false, error: new Error("cancelled") });
  await expect(f.invoke({ kind: "agent", sessionId: "reviewer" })).rejects.toThrow("being removed");
  f.resume("reviewer");
  expect(await f.invoke({ kind: "agent", sessionId: "reviewer" })).toEqual({ status: "completed", output: "Done" });
});

test("foreign, unrostered and archived sessions cannot run Claude Code", async () => {
  const f = fixture([entry("foreign", { mode: "foreign" }), { ...entry("gone", { mode: "shared", cwd: "/clones/gone" }), archived: true }]);
  await expect(f.invoke({ kind: "agent", sessionId: "foreign" }, ["foreign"])).rejects.toThrow("recorded checkout");
  await expect(f.invoke({ kind: "agent", sessionId: "missing" }, ["missing"])).rejects.toThrow("recorded checkout");
  await expect(f.invoke({ kind: "agent", sessionId: "gone" }, ["gone"])).rejects.toThrow("recorded checkout");
  expect(f.calls).toEqual([]);
});

test("a new activation cancels the old child and waits for its actual exit before checkout cleanup", async () => {
  const sessionId = "reload-running";
  const started = Promise.withResolvers<AbortSignal>();
  const aborted = Promise.withResolvers<void>();
  const reaped = Promise.withResolvers<void>();
  const runner: ManagedCommandRunner = {
    run: (_argv, options) => {
      options?.onReaped?.(reaped.promise);
      const signal = options?.signal;
      if (signal === undefined) throw new Error("Missing cancellation signal.");
      started.resolve(signal);
      return new Promise((_resolve, reject) => signal.addEventListener("abort", () => {
        aborted.resolve();
        reject(new Error("cancelled"));
      }, { once: true }));
    },
  };
  const rostered = [entry(sessionId, { mode: "isolated", cwd: "/clones/reload-running", repository: "tend", branch: "review" })];
  const old = fixture(rostered, runner);
  const reloaded = await import(`./claude-code-action.ts?activation=${crypto.randomUUID()}`) as typeof import("./claude-code-action");
  const next = fixture(rostered, runner, false, false, reloaded.createClaudeCodeAction);
  const running = old.invoke({ kind: "agent", sessionId }, [sessionId]);
  const observed = running.catch((error: unknown) => error);
  const signal = await started.promise;
  try {
    const stopping = next.stop(sessionId, next.station({ kind: "agent", sessionId }, [sessionId]).sessions[0]);
    await Promise.race([aborted.promise, stopping.then(() => { throw new Error("The replacement did not cancel the old child."); })]);
    expect(signal.aborted).toBe(true);
    let joined = false;
    const completion = stopping.then(() => { joined = true; });
    await Promise.resolve();
    expect(joined).toBe(false);
    reaped.resolve();
    await completion;
    expect(await observed).toEqual(new Error("cancelled"));
  } finally {
    reaped.resolve();
    await old.stop(sessionId);
    next.resume(sessionId);
  }
});

test("a failed removal's revived incarnation can run, but an old call cannot start after cancellation", async () => {
  const sessionId = "revived-after-removal";
  const rostered = [entry(sessionId, { mode: "shared", cwd: "/clones/revived-after-removal" })];
  const f = fixture(rostered);
  const original = f.station({ kind: "agent", sessionId }, [sessionId], { lastActiveAt: "2026-01-01T00:00:00.000Z" }).sessions[0]!;
  await f.stop(sessionId, original);
  await expect(f.invoke({ kind: "agent", sessionId }, [sessionId], { lastActiveAt: original.lastActiveAt })).rejects.toThrow("being removed");
  expect(await f.invoke({ kind: "agent", sessionId }, [sessionId], { lastActiveAt: "2026-01-01T00:00:01.000Z" })).toEqual({ status: "completed", output: "Done" });

  const waiting = Promise.withResolvers<RosterEntry[]>();
  const calls: string[][] = [];
  const pending = createClaudeCodeAction({ entries: () => waiting.promise }, { environment: { HOME: "/fixture/home", PATH: "/usr/bin:/bin" },
    allowTeamUsage: true,
    runnerFor: () => ({ run: async (argv) => {
      calls.push([...argv]);
      return { exitCode: 0, stdout: JSON.stringify({ result: "Done" }), stderr: "" };
    } }),
  });
  const invocation = Promise.resolve(pending.action.run({} as Tend, { prompt: "/simplify" } as never, f.station({ kind: "agent", sessionId }, [sessionId])));
  await pending.stop(sessionId, original);
  pending.resume(sessionId);
  waiting.resolve(rostered);
  await expect(invocation).rejects.toThrow("cancelled");
  expect(calls).toEqual([]);
});

test("an owner can reuse a revived session that moved away before its failed removal", async () => {
  const sessionId = "moved-after-removal";
  const f = fixture([entry(sessionId, { mode: "isolated", cwd: "/clones/moved-after-removal", repository: "tend", branch: "review" })]);
  await f.stop(sessionId);
  expect(await f.invoke({ kind: "agent", sessionId }, [sessionId])).toEqual({ status: "completed", output: "Done" });
});
