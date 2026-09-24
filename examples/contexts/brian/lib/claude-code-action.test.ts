import { expect, test } from "bun:test";
import type { ActionProps, Tend } from "tend";

import { createClaudeCodeAction } from "./claude-code-action";
import type { ManagedCommandRunner } from "./managed-command";
import type { WorkerRoster, RosterEntry } from "./worker-roster";

const entry = (sessionId: string, workspace: RosterEntry["workspace"]): RosterEntry => ({
  slot: sessionId, role: "background", origin: { kind: "user" }, supervisor: null,
  root: sessionId, goal: "review", sessionId, workspace,
});

const fixture = (entries: RosterEntry[], command?: ManagedCommandRunner, requiresClean = false, onlyIsolated = false) => {
  const calls: { argv: readonly string[]; cwd?: string }[] = [];
  const roster = { entries: async () => entries } as WorkerRoster;
  const runner: ManagedCommandRunner = {
    run: async (argv, options) => {
      calls.push({ argv, cwd: options?.cwd });
      return { exitCode: 0, stdout: JSON.stringify({ result: "Done", is_error: false }), stderr: "" };
    },
  };
  const { action, stop, resume } = createClaudeCodeAction(roster, { runnerFor: () => command ?? runner, requiresClean, onlyIsolated });
  const context = (caller: ActionProps["caller"], sessions = ["reviewer"]): ActionProps => ({
    id: "prs", title: "Pull Requests", machine: "host", caller, requests: [], asked: [],
    sessions: sessions.map((id) => ({ id, displayName: id, alive: true, machine: "host", terminal: "zellij" })),
  });
  const invoke = (caller: ActionProps["caller"], sessions?: string[]): Promise<unknown> => Promise.resolve(action.run({} as Tend, { prompt: "/simplify" } as never, context(caller, sessions)));
  return { action, stop, resume, invoke, calls };
};

test("an agent runs Claude Code only in its own rostered workspace", async () => {
  const f = fixture([entry("reviewer", { mode: "isolated", cwd: "/clones/reviewer", repository: "tend", branch: "review" }), entry("another", { mode: "shared", cwd: "/clones/another" })]);
  expect(f.action.access).toBe("context");
  expect(await f.invoke({ kind: "agent", sessionId: "reviewer" })).toEqual({ status: "completed", output: "Done" });
  expect(f.calls.map(({ cwd }) => cwd)).toEqual(["/clones/reviewer"]);
  await expect(f.invoke({ kind: "user" })).rejects.toThrow("agent");
  await expect(f.invoke({ kind: "agent", sessionId: "another" })).rejects.toThrow("on this board");
  expect(f.calls).toHaveLength(1);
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
  await f.stop("reviewer");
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
