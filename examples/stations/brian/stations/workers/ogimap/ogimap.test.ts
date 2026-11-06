import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { BoardPatchInput } from "tend";

import { turnFiles } from "../ogidoc/turns";
import { BOARD, createOgimap, type OgimapHost, type OgimapIo } from "./controller";
import { boardOpsOf, pagesOf, TASK_PAGE, type OgimapState } from "./pages";

const WORKER = "worker-1";
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const clean of cleanups.splice(0)) await clean();
});

const tempDir = async (): Promise<string> => {
	const dir = await mkdtemp(join(tmpdir(), "workers-ogimap-"));
	cleanups.push(() => rm(dir, { recursive: true, force: true }));
	return dir;
};

const until = async (check: () => boolean | Promise<boolean>, what: string, waitMs = 15000): Promise<void> => {
	const started = performance.now();
	while (!(await check())) {
		if (performance.now() - started > waitMs) throw new Error(`Timed out waiting for ${what}.`);
		await Bun.sleep(25);
	}
};

const testHost = () => {
	const patches: BoardPatchInput[] = [];
	const sent: { session: string; body: string; requestId: string }[] = [];
	const host: OgimapHost = {
		board: { patch: async (input) => void patches.push(input) },
		send: async (session, body, requestId) => void sent.push({ session, body, requestId }),
	};
	return { host, patches, sent };
};

// The task map from a scoped "links should expire" task: the plan is on it.
const PLANNED: OgimapState = {
	busy: null,
	last: { summary: "the map for this task" },
	task: { phase: "map", title: "Expire short links", prompt: "short links should expire after a while", brief: "410 after 7 days" },
	map: {
		title: "shortener",
		nodes: [
			{ id: "links", name: "links", kind: "module", pseudo: ["create, follow and report on links"], status: "built" },
			{ id: "links.follow", name: "follow", parent: "links", kind: "step", status: "stale", pseudo: ["link = store.find(code)", "isExpired(link) → 410", "→ 302 link.url"], was: ["link = store.find(code)", "→ 302 link.url"] },
			{ id: "links.isExpired", name: "isExpired", parent: "links", kind: "step", status: "proposal", pseudo: ["now - createdAt > 7 days"], ways: [{ pseudo: ["per-link ttl"] }] },
			{ id: "store", name: "store", kind: "store", pseudo: ["in-memory Map"], status: "built" },
		],
	},
};

describe("the pages Workers draws for an Ogimap task", () => {
	test("show the task, then one page per top-level abstraction with the plan on it", () => {
		const pages = pagesOf(PLANNED, "http://localhost:4848", null);
		expect(pages.map((page) => page.id)).toEqual([TASK_PAGE, "ogimap-node-links", "ogimap-node-store"]);
		expect(pages[0].html).toContain("Expire short links");
		expect(pages[0].html).toContain("http://localhost:4848");
		const links = pages[1].html;
		expect(links).toContain(`<div class="l add">+ isExpired(link) → 410</div>`);
		expect(links).toContain(`<div class="l">→ 302 link.url</div>`);
		expect(links).toContain("proposed · 2 ways");
		expect(links).not.toContain("<script");
	});

	test("redraw only what changed, and remove what the map dropped", () => {
		const first = boardOpsOf(pagesOf(PLANNED, "u", null), {});
		expect(first.ops.map((op) => op.op)).toEqual(["add", "add", "add"]);
		const built: OgimapState = { ...PLANNED, task: { ...PLANNED.task!, phase: "done" }, map: { ...PLANNED.map!, nodes: PLANNED.map!.nodes.filter((node) => node.id !== "store") } };
		const next = boardOpsOf(pagesOf(built, "u", null), first.drawn);
		expect(next.ops).toEqual([
			expect.objectContaining({ op: "set", id: TASK_PAGE }),
			{ op: "remove", id: "ogimap-node-store" },
		]);
	});
});

const fakeIo = async (state: { current: OgimapState }) => {
	const root = await tempDir();
	const ran: { argv: readonly string[]; cwd: string }[] = [];
	const killed: number[] = [];
	const io: OgimapIo = {
		bin: "/ogidoc/labs/ogimap/ogimap.ts",
		fetch: (async () => Response.json(state.current)) as unknown as typeof fetch,
		ogimap: async (argv, cwd) => {
			ran.push({ argv, cwd });
			return { exitCode: 0, output: `${JSON.stringify({ port: 4999, pid: 77, url: "http://localhost:4999" })}\n` };
		},
		writeTask: async (session, task) => {
			const path = join(root, `${session}.task.json`);
			await writeFile(path, JSON.stringify(task));
			return path;
		},
		kill: (pid) => void killed.push(pid),
		turns: turnFiles(root),
		bindingsPath: join(root, "tasks.json"),
		replyAction: "actions.workers.ogimapReply",
	};
	return { io, root, ran, killed };
};

describe("Ogimap on a Worker", () => {
	test("starts in the Worker's checkout from its brief, with the Worker as Ogimap's agent", async () => {
		const state = { current: { ...PLANNED, busy: "framing", map: null, task: { ...PLANNED.task!, phase: "frame" } } };
		const { io, ran } = await fakeIo(state);
		const { host, patches } = testHost();
		const ogimap = createOgimap(io);
		const started = await ogimap.start(host, { session: WORKER, checkout: "/src/shortener", title: "Expire short links", prompt: "short links should expire after a while", brief: "410 after 7 days" });
		expect(started.url).toBe("http://localhost:4999");
		const argv = ran[0].argv;
		expect(ran[0].cwd).toBe("/src/shortener");
		expect(argv.slice(0, 4)).toEqual(["/ogidoc/labs/ogimap/ogimap.ts", "/src/shortener", "--port", "0"]);
		expect(argv).toContain("--detach");
		expect(JSON.parse(await readFile(argv[argv.indexOf("--task-file") + 1], "utf8"))).toEqual({ prompt: "short links should expire after a while", title: "Expire short links", brief: "410 after 7 days" });
		expect(argv[argv.indexOf("--agent-cmd") + 1]).toContain(join("turns", WORKER));
		expect(patches[0]).toMatchObject({ session: WORKER, board: BOARD, create: true });
		await expect(ogimap.start(host, { session: WORKER, checkout: "/src/shortener", title: "again", prompt: "p", brief: "b" })).rejects.toThrow("already has an Ogimap task running");
	});

	test("refuses to start without TEND_OGIMAP", async () => {
		const { io } = await fakeIo({ current: PLANNED });
		await expect(createOgimap({ ...io, bin: undefined }).start(testHost().host, { session: WORKER, checkout: "/c", title: "t", prompt: "p", brief: "b" })).rejects.toThrow("TEND_OGIMAP");
	});

	test("hands each waiting turn to the Worker once, takes one reply, and mirrors the map", async () => {
		const state = { current: PLANNED };
		const { io, root } = await fakeIo(state);
		const { host, patches, sent } = testHost();
		const ogimap = createOgimap(io);
		await ogimap.start(host, { session: WORKER, checkout: "/c", title: "Expire short links", prompt: "p", brief: "b" });
		// The bridge Ogimap runs writes the turn's prompt, then waits for a reply.
		await mkdir(join(root, "turns", WORKER), { recursive: true });
		await writeFile(join(root, "turns", WORKER, "turn-1.prompt"), "# Draw the task map in Ogimap\n...");
		await ogimap.tick(host);
		await ogimap.tick(host);
		expect(sent).toHaveLength(1);
		expect(sent[0].body).toStartWith("# Draw the task map in Ogimap");
		expect(sent[0].body).toContain("actions.workers.ogimapReply({ reply })");
		await ogimap.reply(WORKER, '```json\n{ "summary": "drew it" }\n```');
		expect(await readFile(join(root, "turns", WORKER, "turn-1.reply"), "utf8")).toContain("drew it");
		await expect(ogimap.reply(WORKER, "again")).rejects.toThrow("No Ogimap turn");
		state.current = { ...PLANNED, task: { ...PLANNED.task!, phase: "done" } };
		const before = patches.length;
		await ogimap.tick(host);
		expect(patches.length).toBe(before + 1);
		expect(JSON.stringify(patches.at(-1)!.ops)).toContain("everything on its map is built");
	});

	test("stop withdraws a waiting turn and stops the server; the task can start again", async () => {
		const { io, root, killed } = await fakeIo({ current: PLANNED });
		const { host } = testHost();
		const ogimap = createOgimap(io);
		await ogimap.start(host, { session: WORKER, checkout: "/c", title: "t", prompt: "p", brief: "b" });
		await mkdir(join(root, "turns", WORKER), { recursive: true });
		await writeFile(join(root, "turns", WORKER, "turn-1.prompt"), "build");
		await ogimap.stop(host, WORKER);
		expect(killed).toEqual([77]);
		expect(await Bun.file(join(root, "turns", WORKER, "turn-1.withdrawn")).exists()).toBe(true);
		await ogimap.start(host, { session: WORKER, checkout: "/c", title: "t", prompt: "p", brief: "b" });
	});
});

// The real Ogimap, with the test taking the Worker's turns through the real bridge.
const OGIMAP = process.env.TEND_OGIMAP;

describe.skipIf(OGIMAP === undefined)("Ogimap on a Worker, live (set TEND_OGIMAP to labs/ogimap/ogimap.ts)", () => {
	test("brief → the Worker draws the task map → the person passes the pen → the Worker builds → done", async () => {
		const checkout = await tempDir();
		const root = await tempDir();
		const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: checkout, env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
		await writeFile(join(checkout, "greet.js"), "export const greet = (name) => `hello ${name}`;\n");
		git("init", "-q");
		git("add", "-A");
		git("commit", "-qm", "init");
		const io: OgimapIo = {
			bin: OGIMAP,
			fetch,
			ogimap: async (argv, cwd) => {
				const child = Bun.spawn(["node", ...argv], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env } });
				const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
				return { exitCode, output: exitCode === 0 ? stdout : stdout + stderr };
			},
			writeTask: async (session, task) => {
				const path = join(root, `${session}.task.json`);
				await writeFile(path, JSON.stringify(task));
				return path;
			},
			kill: (pid) => process.kill(pid, "SIGTERM"),
			turns: turnFiles(root),
			bindingsPath: join(root, "tasks.json"),
			replyAction: "actions.workers.ogimapReply",
		};
		const { host, patches, sent } = testHost();
		const ogimap = createOgimap(io);
		const started = await ogimap.start(host, { session: WORKER, checkout, title: "Trim names", prompt: "greet should trim the name", brief: "greet(name): trim name first" });
		cleanups.push(() => ogimap.stop(host, WORKER).catch(() => undefined));
		const state = async () => (await (await fetch(`${started.url}/api/state`)).json()) as OgimapState;
		const map = (status: "stale" | "built") => ({
			title: "greeter",
			nodes: [{ id: "greet", name: "greet", kind: "step", status, pseudo: ["name = trim(name)", "→ hello name"], ...(status === "stale" ? { was: ["→ hello name"] } : {}), code: [{ file: "greet.js", line: 1 }] }],
			edges: [],
			flows: [],
		});

		// The frame turn reaches the Worker; it draws the map and replies.
		await until(async () => (await ogimap.tick(host), sent.length === 1), "the frame turn");
		expect(sent[0].body).toContain("Draw the task map in Ogimap");
		await mkdir(join(checkout, ".ogimap"), { recursive: true });
		await writeFile(join(checkout, ".ogimap", "map.json"), JSON.stringify(map("stale")));
		await ogimap.reply(WORKER, '```json\n{ "summary": "the greet map, with trim on it" }\n```');
		await until(async () => (await state()).task?.phase === "map", "the map phase");
		await ogimap.tick(host);
		expect(JSON.stringify(patches.map((patch) => patch.ops))).toContain("+ name = trim(name)");

		// The person passes the pen without edits: build the plan.
		const draft = (await state()).map;
		await fetch(`${started.url}/api/turn`, { method: "POST", headers: { "content-type": "application/json", origin: started.url }, body: JSON.stringify({ draft, focus: [] }) });
		await until(async () => (await ogimap.tick(host), sent.length === 2), "the build turn");
		expect(sent[1].body).toContain("Your turn in Ogimap");
		await writeFile(join(checkout, "greet.js"), "export const greet = (name) => `hello ${name.trim()}`;\n");
		await writeFile(join(checkout, ".ogimap", "map.json"), JSON.stringify(map("built")));
		await ogimap.reply(WORKER, '```json\n{ "summary": "greet trims", "changed": ["greet"] }\n```');
		await until(async () => (await state()).task?.phase === "done", "the task done");
		await ogimap.tick(host);
		expect(JSON.stringify(patches.at(-1)!.ops)).toContain("everything on its map is built");
		expect(new TextDecoder().decode(git("log", "--format=%s").stdout)).toContain("ogimap: greet trims");
	}, 60000);
});
