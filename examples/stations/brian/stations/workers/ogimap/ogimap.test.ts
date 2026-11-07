import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { BoardPatchInput, BoardReadAnswer } from "tend";

import { turnFiles } from "../ogidoc/turns";
import { layoutAnchoredBoard } from "../../../../../../packages/boards/src/board-anchors";
import { boardOpsOf, drawingOf, editsOf, type BoardShapeRead } from "./board";
import { BOARD, createOgimap, type OgimapHost, type OgimapIo } from "./controller";
import { apiRefusalOf, decodeState, OGIMAP_API, type OgimapState } from "./state";

// A real GET /api/state from Ogimap's demo, copied from ogidoc's labs/ogimap: the contract
// this Workers reads. When Ogimap changes its contract, its version goes up and this copy
// is replaced with the new one.
import EXAMPLE from "./contract-example.json";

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

const DRAWN = decodeState(EXAMPLE);
const VIEW = DRAWN.view!;
const box = (id: string) => VIEW.boxes.find((b) => b.id === id)!;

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
		close: () => {
			shapes.clear();
			revision = 0;
		},
	};
	return { host, patches, sent, shapes, person };
};

const onBoard = (shapes: Map<string, Record<string, unknown>>) => [...shapes.values()] as unknown as BoardShapeRead[];

describe("Ogimap's contract, as Workers reads it", () => {
	test("Ogimap's own example decodes: what each box means is Ogimap's to say", () => {
		expect(DRAWN.api).toBe(OGIMAP_API);
		expect(box("links.follow")).toMatchObject({ state: "to build", inTask: true });
		expect(box("links.follow").lines.some((line) => line.mark === "added")).toBe(true);
		expect(VIEW.boxes.some((b) => b.state === "proposed")).toBe(true);
		expect(VIEW.standing).toBe("Your pen: edit the map, then hand it over.");
	});

	test("another contract version, or another shape, is refused with what to update", () => {
		expect(() => decodeState({ ...EXAMPLE, api: 2 })).toThrow("Ogimap speaks contract 2; Workers speaks 1. Install or update ogidoc");
		expect(() => decodeState({ ...EXAMPLE, view: { ...EXAMPLE.view, boxes: [{ ...EXAMPLE.view.boxes[0], state: "stale" }] } })).toThrow(`cannot read (${EXAMPLE.view.boxes[0].id}'s state)`);
		expect(() => decodeState({ ...EXAMPLE, task: { phase: 1 } })).toThrow("cannot read (task)");
	});

	test("ogidoc map --api decides whether this machine's Ogimap can be started", () => {
		expect(apiRefusalOf("1\n", 0)).toBeNull();
		expect(apiRefusalOf("", 127)).toStartWith("This machine's ogidoc has no Ogimap. Install or update ogidoc");
		expect(apiRefusalOf("2\n", 0)).toBe("This machine's Ogimap speaks contract 2; Workers speaks 1. Update Workers to match.");
	});
});

describe("the map Workers draws on the board", () => {
	test("is boxes saying Ogimap's state and plan, modules framed, calls as bound arrows", () => {
		const { shapes } = drawingOf(VIEW, "Expire short links", "http://localhost:4848", null);
		const byId = new Map(shapes.map((shape) => [shape.id, shape]));
		expect(byId.get("om-frame-links")).toMatchObject({ kind: "rect", fill: "wash" });
		expect(byId.get("om-label-links")).toMatchObject({ kind: "text", bold: true });
		expect(byId.get("om-box-links.follow")).toMatchObject({ kind: "rect", color: "accent", group: "om-box-links.follow" });
		expect(byId.get("om-title-links.follow")).toMatchObject({ kind: "text", text: "follow · to build" });
		const code = (byId.get("om-code-links.follow") as unknown as { text: string }).text.split("\n");
		const added = box("links.follow").lines.filter((line) => line.mark === "added").map((line) => `+ ${line.text}`);
		expect(added.length).toBeGreaterThan(0);
		expect(added.every((line) => code.includes(line))).toBe(true);
		const proposed = VIEW.boxes.find((b) => b.state === "proposed" && b.inTask && !VIEW.boxes.some((k) => k.parent === b.id))!;
		expect(byId.get(`om-box-${proposed.id}`)).toMatchObject({ color: "amber", fill: "wash" });
		expect(byId.get(`om-title-${proposed.id}`)).toMatchObject({ text: `${proposed.name} · proposed` });
		const edge = VIEW.edges.find((e) => byId.has(`om-box-${e.from}`) && byId.has(`om-box-${e.to}`))!;
		expect(byId.get(`om-edge-${edge.from}--${edge.to}`)).toMatchObject({ kind: "arrow", from: `om-box-${edge.from}`, to: `om-box-${edge.to}` });
		expect(byId.get("om-head-title")).toMatchObject({ text: "Expire short links" });
		expect(byId.get("om-head-standing")).toMatchObject({ text: VIEW.standing, color: "muted" });
		expect(shapes.every((shape) => shape.drawnBy === "ogimap")).toBe(true);
	});

	test("the board keeps every title and line of code inside its box, and routes the calls around boxes", () => {
		const { shapes } = drawingOf(VIEW, "Expire short links", "http://localhost:4848", null);
		const laid = layoutAnchoredBoard({ revision: 1, shapes: shapes as never }).shapes;
		const texts = (list: readonly { kind: string; id: string; x?: number; y?: number }[]) => list.filter((shape) => shape.kind === "text").map(({ id, x, y }) => ({ id, x, y }));
		expect(texts(laid)).toEqual(texts(shapes as never));
		const calls = laid.filter((shape) => shape.kind === "arrow");
		expect(calls.length).toBeGreaterThan(0);
	});

	test("only the boxes the task works in are drawn, and code that changed shows on its box", () => {
		const view = { ...VIEW, boxes: VIEW.boxes.map((b) => (b.id === "store.save" ? { ...b, state: "code changed" as const } : b.id === "validate" || b.id === "validate.isUrl" ? { ...b, inTask: false } : b)) };
		const { shapes } = drawingOf(view, "t", "u", null);
		expect(shapes.some((shape) => shape.id === "om-box-validate.isUrl")).toBe(false);
		expect(shapes.find((shape) => shape.id === "om-title-store.save")).toMatchObject({ text: "save · code changed" });
		expect(shapes.find((shape) => shape.id === "om-box-store.save")).toMatchObject({ color: "brick" });
	});

	const boardOf = (drawing: ReturnType<typeof drawingOf>, moved: Record<string, { x: number; y: number }> = {}) =>
		new Map(drawing.shapes.map((shape) => [shape.id, { ...(shape as { x?: number; y?: number }), ...moved[shape.id] }]));
	const building = (view: typeof VIEW) =>
		drawingOf({ ...view, boxes: view.boxes.map((b) => (b.id === "links.follow" ? { ...b, state: "built" as const, lines: b.lines.filter((l) => l.mark !== "removed").map((l) => ({ ...l, mark: null })) } : b)) }, "t", "u", null);

	test("a redraw sets only what the map changed, keeps what the person deleted, and adds arrows after boxes", () => {
		const drawing = drawingOf(VIEW, "t", "u", null);
		const first = boardOpsOf(drawing, {}, {}, new Map());
		expect(first.ops.every((op) => op.op === "add")).toBe(true);
		const firstArrow = first.ops.findIndex((op) => op.op === "add" && op.shape.kind === "arrow");
		expect(first.ops.slice(firstArrow).every((op) => op.op === "add" && op.shape.kind === "arrow")).toBe(true);
		const board = boardOf(drawing);
		expect(boardOpsOf(drawing, first.drawn, first.placed, board).ops).toEqual([]);
		board.delete("om-box-store.find");
		expect(boardOpsOf(drawing, first.drawn, first.placed, board).ops).toEqual([]);
		const next = boardOpsOf(building(VIEW), first.drawn, first.placed, boardOf(drawing));
		const changed = next.ops.filter((op) => op.op === "set" && Object.keys(op.fields).some((key) => key !== "x" && key !== "y"));
		expect(changed.map((op) => (op.op === "set" ? op.id : op.op))).toEqual(["om-box-links.follow", "om-title-links.follow", "om-code-links.follow"]);
	});

	test("a shape where Workers left it follows the map's layout; one the person moved stays where they put it", () => {
		const drawing = drawingOf(VIEW, "t", "u", null);
		const first = boardOpsOf(drawing, {}, {}, new Map());
		const at = (d: ReturnType<typeof drawingOf>, id: string) => d.shapes.find((shape) => shape.id === id) as unknown as { x: number; y: number };
		// The map's layout moves two shapes down; the person had dragged one of them away.
		const lower = new Set(["om-code-store.find", "om-box-links.follow"]);
		const relaid = { ...drawing, shapes: drawing.shapes.map((shape) => (lower.has(shape.id) ? { ...shape, y: (shape as unknown as { y: number }).y + 50 } : shape)) } as ReturnType<typeof drawingOf>;
		const next = boardOpsOf(relaid, first.drawn, first.placed, boardOf(drawing, { "om-box-links.follow": { x: 900, y: 900 } }));
		expect(next.ops).toEqual([{ op: "set", id: "om-code-store.find", fields: expect.objectContaining({ x: at(relaid, "om-code-store.find").x, y: at(relaid, "om-code-store.find").y }) }]);
		expect(next.placed["om-box-links.follow"]).toEqual(first.placed["om-box-links.follow"]);
		// A board drawn before Workers remembered where it placed shapes follows the layout once.
		const legacy = boardOpsOf(drawing, first.drawn, {}, boardOf(drawing, { "om-code-links.follow": { x: -279, y: -208 } }));
		expect(legacy.ops).toEqual([{ op: "set", id: "om-code-links.follow", fields: expect.objectContaining({ x: at(drawing, "om-code-links.follow").x, y: at(drawing, "om-code-links.follow").y }) }]);
	});
});

describe("the person's hand on the board, read back as edits for Ogimap", () => {
	const drawnBoard = () => {
		const drawing = drawingOf(VIEW, "t", "u", null);
		const { drawn } = boardOpsOf(drawing, {}, {}, new Map());
		const board = new Map(drawing.shapes.map((shape) => [shape.id, { ...shape } as Record<string, unknown>]));
		return { drawing, drawn, board };
	};

	test("no hand on the board is no edits", () => {
		const { drawing, drawn, board } = drawnBoard();
		expect(editsOf(drawing, drawn, onBoard(board))).toEqual({ edits: [], consumed: [] });
	});

	test("rewritten pseudocode and titles, deleted boxes and arrows", () => {
		const { drawing, drawn, board } = drawnBoard();
		const follow = board.get("om-code-links.follow")!;
		board.set("om-code-links.follow", { ...follow, text: `${follow.text}\nlog the expired hit` });
		board.set("om-title-store.find", { ...board.get("om-title-store.find")!, text: "lookup" });
		board.delete("om-box-store.countVisit");
		const arrow = [...board.keys()].find((id) => id.startsWith("om-edge-"))!;
		board.delete(arrow);
		const { edits } = editsOf(drawing, drawn, onBoard(board));
		const ends = arrow.slice("om-edge-".length).split("--");
		expect(edits).toContainEqual({ op: "pseudo", id: "links.follow", lines: [...box("links.follow").lines.filter((l) => l.mark !== "removed").map((l) => l.text), "log the expired hit"] });
		expect(edits).toContainEqual({ op: "rename", id: "store.find", name: "lookup" });
		expect(edits).toContainEqual({ op: "remove", id: "store.countVisit" });
		expect(edits).toContainEqual({ op: "disconnect", from: ends[0], to: ends[1] });
		expect(edits).toHaveLength(4);
	});

	test("a box the person draws is added in the module it sits in, and their arrows connect boxes", () => {
		const { drawing, drawn, board } = drawnBoard();
		const frame = board.get("om-frame-links") as { x: number; y: number; w: number; h: number };
		board.set("mine", { id: "mine", kind: "rect", x: frame.x + 10, y: frame.y + frame.h - 40, w: 120, h: 30, text: "audit\nlog every expired hit" });
		board.set("arrow1", { id: "arrow1", kind: "arrow", from: "om-box-links.follow", to: "mine" });
		board.set("arrow2", { id: "arrow2", kind: "arrow", from: "om-code-links.follow", to: "om-box-store.find", text: "count" });
		board.set("loose", { id: "loose", kind: "arrow", from: { x: 1, y: 1 }, to: "om-box-store.find" });
		expect(editsOf(drawing, drawn, onBoard(board))).toEqual({
			edits: [
				{ op: "add", key: "mine", name: "audit", parent: "links", lines: ["log every expired hit"] },
				{ op: "connect", from: "links.follow", to: "mine" },
				{ op: "connect", from: "links.follow", to: "store.find", label: "count" },
			],
			consumed: ["mine", "arrow1", "arrow2"],
		});
	});
});

const fakeIo = async (state: { current: unknown }, api = { exitCode: 0, output: `${OGIMAP_API}\n` }) => {
	const root = await tempDir();
	const ran: { argv: readonly string[]; cwd: string }[] = [];
	const killed: number[] = [];
	const turns: { edits: unknown[] }[] = [];
	const io: OgimapIo = {
		fetch: (async (url: string, init?: RequestInit) => {
			if (String(url).endsWith("/api/turn")) {
				turns.push(JSON.parse(String(init?.body)));
				return Response.json({}, { status: 202 });
			}
			return Response.json(state.current);
		}) as unknown as typeof fetch,
		ogimap: async (argv, cwd) => {
			ran.push({ argv, cwd });
			if (argv[0] === "--api") return api;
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

const start = (ogimap: ReturnType<typeof createOgimap>, host: OgimapHost) =>
	ogimap.start(host, { session: WORKER, checkout: "/src/shortener", title: "Expire short links", prompt: "short links should expire after a while", brief: "410 after 7 days" });

describe("Ogimap on a Worker", () => {
	test("starts the installed ogidoc map in the Worker's checkout from its brief, with the Worker as its agent", async () => {
		const { io, ran } = await fakeIo({ current: { ...EXAMPLE, busy: "framing", view: null } });
		const { host, patches } = testHost();
		const ogimap = createOgimap(io);
		expect((await start(ogimap, host)).url).toBe("http://localhost:4999");
		expect(ran[0].argv).toEqual(["--api"]);
		const argv = ran[1].argv;
		expect(ran[1].cwd).toBe("/src/shortener");
		expect(argv.slice(0, 3)).toEqual(["/src/shortener", "--port", "0"]);
		expect(argv).toContain("--detach");
		expect(JSON.parse(await readFile(argv[argv.indexOf("--task-file") + 1], "utf8"))).toEqual({ prompt: "short links should expire after a while", title: "Expire short links", brief: "410 after 7 days" });
		expect(argv[argv.indexOf("--agent-cmd") + 1]).toContain(join("turns", WORKER));
		expect(patches[0]).toMatchObject({ session: WORKER, board: BOARD, create: true });
		await expect(start(ogimap, host)).rejects.toThrow("already has an Ogimap task running");
	});

	test("refuses to start an Ogimap that speaks another contract, or none", async () => {
		const other = await fakeIo({ current: EXAMPLE }, { exitCode: 0, output: "2\n" });
		await expect(start(createOgimap(other.io), testHost().host)).rejects.toThrow("speaks contract 2; Workers speaks 1");
		const none = await fakeIo({ current: EXAMPLE }, { exitCode: 127, output: "" });
		await expect(start(createOgimap(none.io), testHost().host)).rejects.toThrow("This machine's ogidoc has no Ogimap. Install or update ogidoc");
		expect(none.ran).toHaveLength(1);
	});

	test("hands each waiting turn to the Worker once, takes one reply, and mirrors the map", async () => {
		const state = { current: EXAMPLE as unknown };
		const { io, root } = await fakeIo(state);
		const { host, patches, sent } = testHost();
		const ogimap = createOgimap(io);
		await start(ogimap, host);
		// The bridge Ogimap runs writes the turn's prompt, then waits for a reply.
		await mkdir(join(root, "turns", WORKER), { recursive: true });
		await writeFile(join(root, "turns", WORKER, "turn-1.prompt"), "# Draw the task's part of the map in Ogimap\n...");
		await ogimap.tick(host);
		await ogimap.tick(host);
		expect(sent).toHaveLength(1);
		expect(sent[0].body).toStartWith("# Draw the task's part of the map in Ogimap");
		expect(sent[0].body).toContain("actions.workers.ogimapReply({ reply })");
		await ogimap.reply(WORKER, '```json\n{ "summary": "drew it" }\n```');
		expect(await readFile(join(root, "turns", WORKER, "turn-1.reply"), "utf8")).toContain("drew it");
		await expect(ogimap.reply(WORKER, "again")).rejects.toThrow("No Ogimap turn");
		state.current = { ...EXAMPLE, view: { ...EXAMPLE.view, standing: "Done: everything in this task's part of the map is built." } };
		const before = patches.length;
		await ogimap.tick(host);
		expect(patches.length).toBe(before + 1);
		expect(JSON.stringify(patches.at(-1)!.ops)).toContain("everything in this task's part of the map is built");
	});

	test("a map board that was closed comes back whole, each shape where the map puts it", async () => {
		const state = { current: EXAMPLE as unknown };
		const { io } = await fakeIo(state);
		const { host, patches, shapes, person } = testHost();
		const ogimap = createOgimap(io);
		await start(ogimap, host);
		await ogimap.tick(host);
		const drawn = new Map([...shapes].map(([id, shape]) => [id, { x: shape.x, y: shape.y }]));
		expect(drawn.size).toBeGreaterThan(0);
		person.close();
		await ogimap.tick(host);
		expect(patches.at(-1)).toMatchObject({ create: true });
		expect(new Map([...shapes].map(([id, shape]) => [id, { x: shape.x, y: shape.y }]))).toEqual(drawn);
	});

	test("an Ogimap that starts answering in another contract stops, and the board says why", async () => {
		const state = { current: EXAMPLE as unknown };
		const { io } = await fakeIo(state);
		const { host, shapes } = testHost();
		const ogimap = createOgimap(io);
		await start(ogimap, host);
		state.current = { ...EXAMPLE, api: 2 };
		await ogimap.tick(host);
		expect(shapes.get("om-head-standing")).toMatchObject({ text: expect.stringContaining("Ogimap stopped: Ogimap speaks contract 2"), color: "brick" });
		await expect(ogimap.hand(host, WORKER)).rejects.toThrow("is stopped");
	});

	test("the person hands the pen over: their hand goes to Ogimap as edits, and their own drawn shapes clear", async () => {
		const { io, turns } = await fakeIo({ current: EXAMPLE });
		const { host, shapes, person } = testHost();
		const ogimap = createOgimap(io);
		await start(ogimap, host);
		expect(shapes.has("om-box-links.follow")).toBe(true);
		person.edit("om-code-links.follow", "link = store.find(code)\n→ 302 location: link.url");
		person.draw({ id: "mine", kind: "arrow", from: "om-box-links.follow", to: "om-box-store.find" });
		expect(await ogimap.hand(host, WORKER)).toEqual({ text: "Handed 2 edits on the board to the Worker." });
		expect(turns[0].edits).toEqual([
			{ op: "pseudo", id: "links.follow", lines: ["link = store.find(code)", "→ 302 location: link.url"] },
			{ op: "connect", from: "links.follow", to: "store.find" },
		]);
		expect(shapes.has("mine")).toBe(false);
	});

	test("handing over waits for the Worker's turn to end", async () => {
		const { io } = await fakeIo({ current: { ...EXAMPLE, busy: "turn" } });
		const { host } = testHost();
		const ogimap = createOgimap(io);
		await start(ogimap, host);
		await expect(ogimap.hand(host, WORKER)).rejects.toThrow("The Worker has the pen already");
	});

	test("stop withdraws a waiting turn and stops the server; the task can start again", async () => {
		const { io, root, killed } = await fakeIo({ current: EXAMPLE });
		const { host } = testHost();
		const ogimap = createOgimap(io);
		await start(ogimap, host);
		await mkdir(join(root, "turns", WORKER), { recursive: true });
		await writeFile(join(root, "turns", WORKER, "turn-1.prompt"), "build");
		await ogimap.stop(host, WORKER);
		expect(killed).toEqual([77]);
		expect(await Bun.file(join(root, "turns", WORKER, "turn-1.withdrawn")).exists()).toBe(true);
		await start(ogimap, host);
	});
});

// The installed `ogidoc map`, with the test taking the Worker's turns through the real
// bridge. It runs where ogidoc 0.3.0 or later is installed, and is skipped elsewhere.
const LIVE = (() => {
	if (Bun.which("ogidoc") === null) return false;
	const api = Bun.spawnSync(["ogidoc", "map", "--api"]);
	return api.exitCode === 0 && new TextDecoder().decode(api.stdout).trim() === String(OGIMAP_API);
})();

const GIT_ENV = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

describe.skipIf(!LIVE)("Ogimap on a Worker, live (needs ogidoc 0.3.0+ installed)", () => {
	test("brief → the Worker draws its region → the person edits a box on the board and hands over → the Worker builds → done", async () => {
		const checkout = await tempDir();
		const root = await tempDir();
		const git = (...args: string[]) => Bun.spawnSync(["git", ...args], { cwd: checkout, env: { ...process.env, ...GIT_ENV } });
		await writeFile(join(checkout, "greet.js"), "export const greet = (name) => `hello ${name}`;\n");
		git("init", "-q");
		git("add", "-A");
		git("commit", "-qm", "init");
		const io: OgimapIo = {
			fetch,
			ogimap: async (argv, cwd) => {
				const child = Bun.spawn(["ogidoc", "map", ...argv], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...GIT_ENV } });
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
		const state = async (): Promise<OgimapState> => decodeState(await (await fetch(`${started.url}/api/state`)).json());
		const map = (status: "stale" | "built") => ({
			title: "greeter",
			nodes: [{ id: "greet", name: "greet", kind: "step", status, pseudo: ["name = trim(name)", "→ hello name"], ...(status === "stale" ? { was: ["→ hello name"] } : {}), code: [{ file: "greet.js", line: 1 }] }],
			edges: [],
			flows: [],
		});

		// The frame turn reaches the Worker; it draws its region and replies.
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
		expect(JSON.stringify(patches.at(-1)!.ops)).toContain("everything in this task's part of the map is built");
		expect(await Bun.file(join(checkout, ".ogimap", "region.json")).exists()).toBe(false);
		expect(new TextDecoder().decode(git("log", "--format=%s").stdout)).toContain("ogimap: greet trims");
	}, 60000);
});
