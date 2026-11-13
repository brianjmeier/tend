import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createOgidoc, type OgidocIo } from "./controller";
import { PLAN_PAGE, TURN_PAGE } from "./pages";
import { fileBindingStore } from "./store";
import { testHost } from "./test-host";
import { turnFiles } from "./turns";

const INSTALLED = Bun.which("ogidoc") !== null;
const SKIPPED = "the ogidoc command is not installed (npm install -g ogidoc)";
const WORKER = "worker-1";
const BOARD = "ogidoc-greet";

const REPLY = `Done.

\`\`\`json
${JSON.stringify({
	plan: [
		{ text: "greet(name):", status: "built" },
		{ text: "  say hello to name", status: "built" },
		{ text: "  trim the name first", status: "built" },
	],
	steps: [{ kind: "red-green", what: "greet says hello" }, { kind: "refactor", what: "one template" }],
	files: [{ op: "+", path: "greet.js", why: "greet" }],
	checks: [],
	summary: "Built greet and trimmed the name.",
}, null, 2)}
\`\`\``;

const until = async (check: () => boolean | Promise<boolean>, what: string, waitMs = 15000): Promise<void> => {
	const started = performance.now();
	while (!(await check())) {
		if (performance.now() - started > waitMs) throw new Error(`Timed out waiting for ${what}.`);
		await Bun.sleep(25);
	}
};

const GIT_ENV = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

const git = async (cwd: string, ...args: string[]): Promise<string> => {
	const child = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...GIT_ENV } });
	const [out] = await Promise.all([new Response(child.stdout).text(), child.exited]);
	return out.trim();
};

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const setUp = async () => {
	const dir = await mkdtemp(join(tmpdir(), "ogidoc-workers-live-"));
	const checkout = join(dir, "greet");
	await Bun.$`mkdir -p ${checkout}`.quiet();
	await git(checkout, "init", "-q");
	await writeFile(join(checkout, "README.md"), "greet\n");
	await git(checkout, "add", "-A");
	await git(checkout, "commit", "-qm", "start");
	const env = { ...process.env, ...GIT_ENV, OGIDOC_HOME: join(dir, "home") };
	const run = async (argv: readonly string[], cwd: string) => {
		const child = Bun.spawn(["ogidoc", ...argv], { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		return { exitCode, output: `${stdout}${stderr}` };
	};
	const io: OgidocIo = {
		fetch,
		hasOgidoc: () => INSTALLED,
		ogidoc: run,
		writeNewFile: (path, text) => writeFile(path, text, { flag: "wx" }),
		wait: (ms) => Bun.sleep(ms),
		retry: { attempts: 6, firstMs: 100 },
		store: fileBindingStore(join(dir, "ogidoc", "sessions.json")),
		turns: turnFiles(join(dir, "ogidoc")),
		replyAction: "actions.workers.ogidocReply",
	};
	const board = testHost();
	const ogidoc = createOgidoc(io);
	let pid: number | null = null;
	const end = async () => {
		const stopped = await run(["stop", "greet"], checkout);
		if (stopped.exitCode === 0 || pid === null || !alive(pid)) return;
		process.kill(pid, "SIGTERM");
		await until(() => !alive(pid!), "the Ogidoc server to end", 3000).catch(() => process.kill(pid!, "SIGKILL"));
		await until(() => !alive(pid!), "the Ogidoc server to end after SIGKILL", 3000);
	};
	cleanups.push(() => rm(dir, { recursive: true, force: true }), () => ogidoc.release(), end);
	await ogidoc.start(board.host, { session: WORKER, checkout, name: "greet", plan: "greet(name):\n  say hello to name" });
	const listed = JSON.parse((await run(["list", "--json"], checkout)).output) as { name: string; pid: number }[];
	pid = listed.find((session) => session.name === "greet")!.pid;
	await until(() => board.page(WORKER, BOARD, PLAN_PAGE) !== undefined, "the plan page");
	const commits = async () => Number(await git(checkout, "rev-list", "--count", "HEAD"));
	return { board, ogidoc, io, checkout, commits, pid: pid as number };
};

const alive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

const turnBar = (board: ReturnType<typeof testHost>): string => board.page(WORKER, BOARD, TURN_PAGE)?.html ?? "";

describe.skipIf(!INSTALLED)(`Ogidoc's own server on a Worker's board, the Worker taking its turns (skipped when ${SKIPPED})`, () => {
	test("ogidocStart draws the plan the Worker gave on its own board", async () => {
		const { board } = await setUp();
		expect(board.leaf(WORKER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		expect(board.leaf(WORKER, BOARD, PLAN_PAGE, "line-1")).toBe("  say hello to name");
		expect(board.page(WORKER, BOARD, PLAN_PAGE)?.drawnBy).toBe("ogidoc");
		expect(turnBar(board)).toContain("Your turn · turn 1");
	}, 30000);

	test("a board edit reaches Ogidoc's plan file", async () => {
		const { board, ogidoc, checkout } = await setUp();
		board.editLeaf(WORKER, BOARD, PLAN_PAGE, "line-1", "  say hello to name, loudly");
		await ogidoc.tick(board.host);
		await until(async () => (await Bun.file(join(checkout, "greet.plan")).text()).includes("say hello to name, loudly"), "the plan file");
	}, 30000);

	test("Hand to the agent: the Worker gets Ogidoc's prompt, takes the turn in its checkout, replies, and Ogidoc commits the turn once and redraws", async () => {
		const { board, ogidoc, commits, checkout } = await setUp();
		const before = await commits();
		await ogidoc.handToAgent(WORKER);
		await until(() => turnBar(board).includes("The Worker is taking turn 1"), "the Worker's turn on the turn bar");
		await until(async () => {
			await ogidoc.tick(board.host);
			return board.sent.length > 0;
		}, "the Worker's message");
		expect(board.sent).toHaveLength(1);
		expect(board.sent[0]!.body).toContain("greet(name):");
		expect(board.sent[0]!.body).toContain("call `actions.workers.ogidocReply({ reply })`");
		await writeFile(join(checkout, "greet.js"), "export const greet = (name) => `hello ${name.trim()}`;\n");
		await ogidoc.reply(WORKER, REPLY);
		await until(() => turnBar(board).includes("turn 2"), "the end of the Worker's turn");
		await until(() => board.leaf(WORKER, BOARD, PLAN_PAGE, "line-2") === "  trim the name first", "the redrawn plan");
		expect(await commits()).toBe(before + 1);
		expect(turnBar(board)).toContain(`commit ${(await git(checkout, "log", "-1", "--format=%h")).slice(0, 7)}`);
		await expect(ogidoc.reply(WORKER, REPLY)).rejects.toThrow("already has your reply");
	}, 30000);

	test("ogidocStop during the Worker's turn withdraws it and stops the server; a late reply is refused", async () => {
		const { board, ogidoc, io, commits } = await setUp();
		const before = await commits();
		await ogidoc.handToAgent(WORKER);
		await until(async () => (await io.turns.latest(WORKER)) !== null, "the bridge's turn file");
		await ogidoc.stop(board.host, WORKER);
		await expect(ogidoc.reply(WORKER, REPLY)).rejects.toThrow("was withdrawn");
		expect(turnBar(board)).toContain("Ogidoc stopped");
		expect(await commits()).toBe(before);
	}, 30000);

	test("after cleanup during the Worker's turn, the session's Ogidoc server is gone", async () => {
		const { ogidoc, io, pid } = await setUp();
		await ogidoc.handToAgent(WORKER);
		await until(async () => (await io.turns.latest(WORKER)) !== null, "the bridge's turn file");
		expect(alive(pid)).toBe(true);
		for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
		expect(alive(pid)).toBe(false);
	}, 30000);
});
