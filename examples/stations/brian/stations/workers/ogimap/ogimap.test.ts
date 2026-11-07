import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { BoardPatchInput, BoardReadAnswer } from "tend";

import { turnFiles } from "../ogidoc/turns";
import { BOARD, createOgimap, type OgimapHost, type OgimapIo } from "./controller";
import { boardOpsOf, draftOf, drawingOf, type BoardShapeRead, type OgimapState } from "./board";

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

// A board in memory: patches apply as Tend applies them, reads answer what is there.
const testHost = () => {
	const patches: BoardPatchInput[] = [];
	const sent: { session: string; body: string; requestId: string }[] = [];
	const shapes = new Map<string, Record<string, unknown>>();
	let revision = 0;
	const host: OgimapHost = {
		board: {
			patch: async (input) => {
				patches.push(input);
				for (const op of input.ops) {
					if (op.op === "add") shapes.set(op.shape.id, { ...op.shape });
					if (op.op === "set") shapes.set(op.id, { ...shapes.get(op.id)!, ...op.fields });
					if (op.op === "remove") shapes.delete(op.id);
				}
				revision++;
			},
			read: async () => ({ boards: revision === 0 ? {} : { [BOARD]: { revision, shapes: [...shapes.values()] } }, owner: { session: WORKER } }) as unknown as BoardReadAnswer,
		},
		send: async (session, body, requestId) => void sent.push({ session, body, requestId }),
	};
	// The person's hand on the board.
	const person = {
		edit: (id: string, text: string) => shapes.set(id, { ...shapes.get(id)!, text }),
		remove: (id: string) => shapes.delete(id),
		draw: (shape: Record<string, unknown> & { id: string }) => shapes.set(shape.id, shape),
	};
	return { host, patches, sent, shapes, person };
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
		edges: [],
		flows: [],
	},
};

const onBoard = (shapes: Map<string, Record<string, unknown>>) => [...shapes.values()] as unknown as BoardShapeRead[];

describe("the map Workers draws on the board", () => {
	test("is boxes with a title that says their state and their pseudocode, modules framed, calls as bound arrows", () => {
		const { shapes } = drawingOf({ ...PLANNED, map: { ...PLANNED.map!, edges: [{ from: "links.follow", to: "links.isExpired", label: "too old?" }] } }, "http://localhost:4848", null);
		const byId = new Map(shapes.map((shape) => [shape.id, shape]));
		expect(byId.get("om-frame-links")).toMatchObject({ kind: "rect", fill: "wash" });
		expect(byId.get("om-label-links")).toMatchObject({ kind: "text", text: "links", bold: true });
		expect(byId.get("om-box-links.follow")).toMatchObject({ kind: "rect", color: "accent", group: "om-box-links.follow" });
		expect(byId.get("om-title-links.follow")).toMatchObject({ kind: "text", text: "follow · to build" });
		expect(byId.get("om-code-links.follow")).toMatchObject({ kind: "text", text: "link = store.find(code)\n+ isExpired(link) → 410\n→ 302 link.url" });
		expect(byId.get("om-title-links.isExpired")).toMatchObject({ text: "isExpired · proposed" });
		expect(byId.get("om-box-links.isExpired")).toMatchObject({ color: "amber", fill: "wash" });
		expect(byId.get("om-box-store")).toMatchObject({ color: "green" });
		expect(byId.get("om-edge-links.follow--links.isExpired")).toMatchObject({ kind: "arrow", from: "om-box-links.follow", to: "om-box-links.isExpired", text: "too old?" });
		expect(byId.get("om-head-title")).toMatchObject({ text: "Expire short links" });
		expect(shapes.every((shape) => shape.drawnBy === "ogimap")).toBe(true);
		// The frame is under its boxes, and every box sits inside it.
		const frame = byId.get("om-frame-links") as { y: number; h: number };
		const follow = byId.get("om-box-links.follow") as { y: number; h: number };
		expect(shapes.indexOf(byId.get("om-frame-links")!)).toBeLessThan(shapes.indexOf(byId.get("om-box-links.follow")!));
		expect(follow.y).toBeGreaterThan(frame.y);
		expect(follow.y + follow.h).toBeLessThan(frame.y + frame.h);
	});

	test("with a task, only the task's part of the map is drawn", () => {
		const { shapes } = drawingOf({ ...PLANNED, task: { ...PLANNED.task!, focus: ["links", "links.follow"] } }, "u", null);
		expect(shapes.some((shape) => shape.id === "om-box-store")).toBe(false);
		expect(shapes.some((shape) => shape.id === "om-box-links.isExpired")).toBe(false);
	});

	test("code that changed under the map shows on its box", () => {
		const { shapes } = drawingOf({ ...PLANNED, drift: ["store"] }, "u", null);
		expect(shapes.find((shape) => shape.id === "om-title-store")).toMatchObject({ text: "store · code changed" });
		expect(shapes.find((shape) => shape.id === "om-box-store")).toMatchObject({ color: "brick" });
	});

	test("a redraw sets only what the map changed, keeps what the person moved or deleted, and adds arrows after boxes", () => {
		const drawing = drawingOf(PLANNED, "u", null);
		const first = boardOpsOf(drawing, {}, new Set());
		expect(first.ops.every((op) => op.op === "add")).toBe(true);
		const ids = new Set(drawing.shapes.map((shape) => shape.id));
		expect(boardOpsOf(drawing, first.drawn, ids).ops).toEqual([]);
		ids.delete("om-box-store");
		expect(boardOpsOf(drawing, first.drawn, ids).ops).toEqual([]);
		const built = drawingOf({ ...PLANNED, map: { ...PLANNED.map!, nodes: PLANNED.map!.nodes.map((node) => (node.id === "links.follow" ? { ...node, status: "built" as const, was: undefined } : node)) } }, "u", null);
		const next = boardOpsOf(built, first.drawn, new Set(drawing.shapes.map((shape) => shape.id)));
		expect(next.ops.map((op) => (op.op === "set" ? op.id : op.op))).toEqual(["om-box-links.follow", "om-title-links.follow", "om-code-links.follow"]);
		expect(next.ops.every((op) => op.op !== "set" || !("x" in op.fields) && !("y" in op.fields))).toBe(true);
	});
});

describe("the person's edits on the board, read back as Ogimap's draft", () => {
	const drawn = () => {
		const drawing = drawingOf(PLANNED, "u", null);
		const { drawn } = boardOpsOf(drawing, {}, new Set());
		const board = new Map(drawing.shapes.map((shape) => [shape.id, { ...shape } as Record<string, unknown>]));
		return { drawing, drawn, board };
	};

	test("no edits is the map as it is", () => {
		const { drawing, drawn: was, board } = drawn();
		const { draft, edits, consumed } = draftOf(PLANNED.map!, drawing, was, onBoard(board));
		expect(edits).toBe(0);
		expect(consumed).toEqual([]);
		expect(draft).toEqual(PLANNED.map!);
	});

	test("rewritten pseudocode and titles, deleted boxes and arrows", () => {
		const map = { ...PLANNED.map!, edges: [{ from: "links.follow", to: "store" }] };
		const drawing = drawingOf({ ...PLANNED, map }, "u", null);
		const { drawn: was } = boardOpsOf(drawing, {}, new Set());
		const board = new Map(drawing.shapes.map((shape) => [shape.id, { ...shape } as Record<string, unknown>]));
		board.set("om-code-links.follow", { ...board.get("om-code-links.follow")!, text: "link = store.find(code)\n+ isExpired(link) → 404\n→ 302 link.url" });
		board.set("om-title-store", { ...board.get("om-title-store")!, text: "links store" });
		board.delete("om-box-links.isExpired");
		board.delete("om-edge-links.follow--store");
		const { draft, edits } = draftOf(map, drawing, was, onBoard(board));
		expect(edits).toBe(4);
		expect(draft.nodes.find((node) => node.id === "links.follow")!.pseudo).toEqual(["link = store.find(code)", "isExpired(link) → 404", "→ 302 link.url"]);
		expect(draft.nodes.find((node) => node.id === "store")!.name).toBe("links store");
		expect(draft.nodes.find((node) => node.id === "links.isExpired")!.removed).toBe(true);
		expect(draft.edges).toEqual([{ from: "links.follow", to: "store", removed: true }]);
	});

	test("a box the person draws becomes a node in the module it sits in, and their arrows become calls", () => {
		const { drawing, drawn: was, board } = drawn();
		const frame = board.get("om-frame-links") as { x: number; y: number; w: number; h: number };
		board.set("mine", { id: "mine", kind: "rect", x: frame.x + 10, y: frame.y + frame.h - 40, w: 120, h: 30, text: "audit\nlog every expired hit" });
		board.set("arrow1", { id: "arrow1", kind: "arrow", from: "om-box-links.follow", to: "mine" });
		board.set("arrow2", { id: "arrow2", kind: "arrow", from: "om-code-links.follow", to: "om-box-store", text: "count" });
		board.set("loose", { id: "loose", kind: "arrow", from: { x: 1, y: 1 }, to: "om-box-store" });
		const { draft, edits, consumed } = draftOf(PLANNED.map!, drawing, was, onBoard(board));
		expect(draft.nodes.at(-1)).toEqual({ id: "new-audit", name: "audit", parent: "links", kind: "step", pseudo: ["log every expired hit"], status: "proposal", by: "human" });
		expect(draft.edges).toEqual([
			{ from: "links.follow", to: "new-audit", kind: "call", by: "human" },
			{ from: "links.follow", to: "store", label: "count", kind: "call", by: "human" },
		]);
		expect(edits).toBe(3);
		expect(consumed).toEqual(["mine", "arrow1", "arrow2"]);
	});
});

const fakeIo = async (state: { current: OgimapState }) => {
	const root = await tempDir();
	const ran: { argv: readonly string[]; cwd: string }[] = [];
	const killed: number[] = [];
	const turns: { draft: { nodes: { id: string; pseudo: string[] }[] } }[] = [];
	const io: OgimapIo = {
		bin: "/ogidoc/labs/ogimap/ogimap.ts",
		fetch: (async (url: string, init?: RequestInit) => {
			if (String(url).endsWith("/api/turn")) {
				turns.push(JSON.parse(String(init?.body)));
				return Response.json({}, { status: 202 });
			}
			return Response.json(state.current);
		}) as unknown as typeof fetch,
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
	return { io, root, ran, killed, turns };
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
		expect(JSON.stringify(patches.at(-1)!.ops)).toContain("everything on this map is built");
	});

	test("the person hands the pen over: their board edits go to Ogimap, and their own drawn shapes clear", async () => {
		const { io, turns } = await fakeIo({ current: PLANNED });
		const { host, shapes, person } = testHost();
		const ogimap = createOgimap(io);
		await ogimap.start(host, { session: WORKER, checkout: "/c", title: "t", prompt: "p", brief: "b" });
		expect(shapes.has("om-box-links.follow")).toBe(true);
		person.edit("om-code-links.follow", "link = store.find(code)\n→ 302 link.url");
		person.draw({ id: "mine", kind: "arrow", from: "om-box-links.follow", to: "om-box-store" });
		expect(await ogimap.hand(host, WORKER)).toEqual({ text: "Handed 2 edits on the board to the Worker." });
		expect(turns[0].draft.nodes.find((node) => node.id === "links.follow")!.pseudo).toEqual(["link = store.find(code)", "→ 302 link.url"]);
		expect(shapes.has("mine")).toBe(false);
	});

	test("handing over waits for the Worker's turn to end", async () => {
		const { io } = await fakeIo({ current: { ...PLANNED, busy: "turn" } });
		const { host } = testHost();
		const ogimap = createOgimap(io);
		await ogimap.start(host, { session: WORKER, checkout: "/c", title: "t", prompt: "p", brief: "b" });
		await expect(ogimap.hand(host, WORKER)).rejects.toThrow("The Worker has the pen already");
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
		const { host, patches, sent, person } = testHost();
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
		expect(sent[0].body).toContain("Draw the task's part of the map in Ogimap");
		await mkdir(join(checkout, ".ogimap"), { recursive: true });
		await writeFile(join(checkout, ".ogimap", "region.json"), JSON.stringify(map("stale")));
		await ogimap.reply(WORKER, '```json\n{ "summary": "the greet map, with trim on it" }\n```');
		await until(async () => (await state()).task?.phase === "map", "the map phase");
		await ogimap.tick(host);
		expect(JSON.stringify(patches.map((patch) => patch.ops))).toContain("+ name = trim(name)");

		// The person rewrites the box on the board and hands the pen over.
		person.edit("om-code-greet", "+ name = trim(name)\n→ hello, name");
		expect((await ogimap.hand(host, WORKER)).text).toBe("Handed 1 edit on the board to the Worker.");
		await until(async () => (await ogimap.tick(host), sent.length === 2), "the build turn");
		expect(sent[1].body).toContain("Your turn in Ogimap");
		expect(sent[1].body).toContain("  - → hello name\n  + → hello, name");
		const region = JSON.parse(await readFile(join(checkout, ".ogimap", "region.json"), "utf8")) as { nodes: { id: string }[] };
		expect(region.nodes.map((node) => node.id)).toEqual(["greet"]);
		await writeFile(join(checkout, "greet.js"), "export const greet = (name) => `hello, ${name.trim()}`;\n");
		await writeFile(join(checkout, ".ogimap", "region.json"), JSON.stringify({ ...map("built"), nodes: [{ ...map("built").nodes[0], pseudo: ["name = trim(name)", "→ hello, name"] }] }));
		await ogimap.reply(WORKER, '```json\n{ "summary": "greet trims", "changed": ["greet"] }\n```');
		await until(async () => (await state()).task?.phase === "done", "the task done");
		await ogimap.tick(host);
		expect(JSON.stringify(patches.at(-1)!.ops)).toContain("everything on this map is built");
		expect(await Bun.file(join(checkout, ".ogimap", "region.json")).exists()).toBe(false);
		expect(new TextDecoder().decode(git("log", "--format=%s").stdout)).toContain("ogimap: greet trims");
	}, 60000);
});
