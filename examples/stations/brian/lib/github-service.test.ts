import { expect, test } from "bun:test";

import { createGitHubCommandService, type GitHubCommandEvent } from "./github-service";
import type { ManagedCommandResult } from "./managed-command";

const ok: ManagedCommandResult = { exitCode: 0, stdout: "{}", stderr: "" };
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const world = (concurrency = 4) => {
	let at = 1_000;
	let ids = 0;
	const events: GitHubCommandEvent[] = [];
	const held: { argv: readonly string[]; answer: () => void }[] = [];
	const runner = {
		run: (argv: readonly string[]) => new Promise<ManagedCommandResult>((resolve) => { held.push({ argv, answer: () => resolve(ok) }); }),
	};
	const service = createGitHubCommandService({ record: (event) => events.push(event), now: () => at, requestId: () => `r${++ids}`, pid: 1, concurrency });
	const run = (...argv: string[]) => service.run(runner, ["gh", ...argv]);
	const started = () => held.map((call) => call.argv.slice(1).join(" "));
	const answer = async (index: number) => { held[index]!.answer(); await settle(); };
	return { service, run, started, answer, events, advance: (ms: number) => { at += ms; } };
};

test("reads queued behind a held read all start before it answers", async () => {
	const { run, started } = world();
	for (const n of ["1", "2", "3", "4"]) void run("pr", "view", n);
	await settle();
	expect(started()).toEqual(["pr view 1", "pr view 2", "pr view 3", "pr view 4"]);
});

test("a fifth call waits for a free slot, and its start says how long it waited", async () => {
	const { run, started, answer, events, advance } = world();
	for (const n of ["1", "2", "3", "4", "5"]) void run("pr", "view", n);
	await settle();
	expect(started()).toHaveLength(4);
	advance(40_000);
	await answer(0);
	expect(started()).toEqual(["pr view 1", "pr view 2", "pr view 3", "pr view 4", "pr view 5"]);
	const fifth = events.filter((event) => event.phase === "started").at(-1)!;
	expect(fifth).toMatchObject({ waitMs: 40_000, active: 4 });
});

test("two writes to one pull request run in order while a read of it does not wait", async () => {
	const { run, started, answer } = world();
	void run("pr", "edit", "7", "--add-label", "a");
	void run("pr", "edit", "7", "--add-label", "b");
	void run("pr", "view", "7");
	await settle();
	expect(started()).toEqual(["pr edit 7 --add-label a", "pr view 7"]);
	await answer(0);
	expect(started()).toEqual(["pr edit 7 --add-label a", "pr view 7", "pr edit 7 --add-label b"]);
});

test("writes to different pull requests run side by side, and a second write to one waits", async () => {
	const { run, started } = world();
	void run("pr", "merge", "7", "--auto");
	void run("api", "repos/acme/widgets/issues/8/comments", "-f", "body=hi");
	void run("api", "-X", "PATCH", "repos/acme/widgets/pulls/8", "-f", "title=t");
	await settle();
	expect(started()).toHaveLength(2);
});

test("two identical reads in flight make one GitHub call", async () => {
	const { run, started, answer } = world();
	const first = run("pr", "view", "7");
	const second = run("pr", "view", "7");
	await settle();
	expect(started()).toEqual(["pr view 7"]);
	await answer(0);
	expect(await second).toBe(await first);
});

test("the line since a moment names the wait behind other calls", async () => {
	const { service, run, advance } = world(1);
	void run("pr", "view", "1");
	void run("pr", "view", "2");
	advance(5_000);
	const since = 6_000;
	advance(1_000);
	void run("pr", "view", "3");
	advance(40_000);
	expect(service.line(since)).toEqual({ waitedMs: 40_000, behind: 2, answeringMs: 0 });
	expect(service.line(since + 50_000)).toBeNull();
});

test("the line since a moment names GitHub's own time once the call runs", async () => {
	const { service, run, advance } = world();
	advance(1_000);
	void run("pr", "view", "1");
	advance(20_000);
	expect(service.line(1_000)).toEqual({ waitedMs: 0, behind: 0, answeringMs: 20_000 });
});
