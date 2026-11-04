import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createOgidoc, type OgidocIo } from "./controller";
import { PLAN_PAGE, TURN_PAGE } from "./pages";
import { fileBindingStore } from "./store";
import { testHost } from "./test-host";

const INSTALLED = Bun.which("ogidoc") !== null;
const SKIPPED = "the ogidoc command is not installed (npm install -g ogidoc)";
const SCRIPT = join(import.meta.dir, "fixtures", "greet-turns.json");
const OWNER = "chat-1";
const BOARD = "ogidoc-greet";

const until = async (check: () => boolean | Promise<boolean>, what: string, waitMs = 15000): Promise<void> => {
	const started = performance.now();
	while (!(await check())) {
		if (performance.now() - started > waitMs) throw new Error(`Timed out waiting for ${what}.`);
		await Bun.sleep(25);
	}
};

const git = async (cwd: string, ...args: string[]): Promise<string> => {
	const child = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
	const [out] = await Promise.all([new Response(child.stdout).text(), child.exited]);
	return out.trim();
};

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const setUp = async () => {
	const dir = await mkdtemp(join(tmpdir(), "ogidoc-live-"));
	const repo = join(dir, "greet");
	await Bun.$`mkdir -p ${repo}`.quiet();
	await git(repo, "init", "-q");
	await writeFile(join(repo, "greet.plan"), "greet(name):\n  say hello to name\n");
	await git(repo, "add", "-A");
	await git(repo, "commit", "-qm", "plan");
	const env = { ...process.env, OGIDOC_HOME: join(dir, "home"), GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
	const io: OgidocIo = {
		fetch,
		hasOgidoc: () => INSTALLED,
		ogidoc: async (argv, cwd) => {
			const child = Bun.spawn(["ogidoc", ...argv], { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
			const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
			return { exitCode, output: `${stdout}${stderr}` };
		},
		ogidocArgs: ["--script", SCRIPT],
		wait: (ms) => Bun.sleep(ms),
		retry: { attempts: 2, firstMs: 50 },
		store: fileBindingStore(join(dir, "sessions.json")),
	};
	const board = testHost();
	const ogidoc = createOgidoc(io);
	const stop = async () => {
		const child = Bun.spawn(["ogidoc", "stop", "greet"], { cwd: repo, env, stdout: "ignore", stderr: "ignore" });
		await child.exited;
	};
	cleanups.push(() => rm(dir, { recursive: true, force: true }), stop, () => ogidoc.release());
	const commits = async () => Number(await git(repo, "rev-list", "--count", "HEAD"));
	const pid = async () => {
		const child = Bun.spawn(["ogidoc", "list", "--json"], { cwd: repo, env, stdout: "pipe" });
		const listed = JSON.parse(await new Response(child.stdout).text()) as { pid: number }[];
		return listed[0]!.pid;
	};
	await ogidoc.start(board.host, { repo, owner: OWNER, agent: "mock" });
	await until(() => board.page(OWNER, BOARD, PLAN_PAGE) !== undefined, "the plan page");
	return { board, ogidoc, io, repo, commits, pid };
};

const turnBar = (board: ReturnType<typeof testHost>): string => board.page(OWNER, BOARD, TURN_PAGE)?.html ?? "";

describe.skipIf(!INSTALLED)(`Ogidoc's own server behind the board (skipped when ${SKIPPED})`, () => {
	test("start draws the plan's lines and says it is the person's turn", async () => {
		const { board } = await setUp();
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-1")).toBe("  say hello to name");
		expect(turnBar(board)).toContain("Your turn · turn 1");
	}, 30000);

	test("a board edit reaches Ogidoc's plan, with no commit for the person's edit", async () => {
		const { board, ogidoc, repo, commits } = await setUp();
		const before = await commits();
		board.editLeaf(OWNER, BOARD, PLAN_PAGE, "line-1", "  say hello to name, loudly");
		await ogidoc.tick(board.host);
		await until(async () => (await Bun.file(join(repo, "greet.plan")).text()).includes("say hello to name, loudly"), "the plan file");
		await until(() => board.leaf(OWNER, BOARD, PLAN_PAGE, "line-1") === "  say hello to name, loudly", "the redrawn line");
		expect(await commits()).toBe(before);
	}, 30000);

	test("hand to the agent: the turn bar shows it working, a second hand says its turn is running, and its turn lands as one commit; undo reverts it", async () => {
		const { board, ogidoc, commits, repo } = await setUp();
		const before = await commits();
		await ogidoc.handToAgent("greet");
		await until(() => turnBar(board).includes("The agent is taking turn 1"), "the agent's turn");
		await expect(ogidoc.handToAgent("greet")).rejects.toThrow("The agent's turn is running.");
		await until(() => turnBar(board).includes("The plan is built · turn 2"), "the end of the agent's turn");
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-2")).toBe("  trim the name first");
		expect(await commits()).toBe(before + 1);
		const turn = await git(repo, "log", "-1", "--format=%h");
		expect(turnBar(board)).toContain(`commit ${turn.slice(0, 7)}`);
		await ogidoc.undo("greet");
		await until(() => board.leaf(OWNER, BOARD, PLAN_PAGE, "line-2") === undefined, "the undone line");
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-1")).toBe("  say hello to name");
		expect(await git(repo, "log", "-1", "--format=%s")).toBe("ogidoc: undo turn 1 on greet");
		expect(await Bun.file(join(repo, "greet.js")).exists()).toBe(false);
	}, 30000);

	test("killing the server marks the board stopped; a reload re-attaches to a live session", async () => {
		const { board, ogidoc, io, pid } = await setUp();
		ogidoc.release();
		const reloaded = createOgidoc(io);
		cleanups.push(() => reloaded.release());
		await reloaded.tick(board.host);
		expect(board.draws.at(-1)?.sessions[0]).toMatchObject({ name: "greet", stopped: false });
		process.kill(await pid(), "SIGKILL");
		await until(() => turnBar(board).includes("Ogidoc stopped"), "the stopped turn bar");
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
	}, 30000);
});
