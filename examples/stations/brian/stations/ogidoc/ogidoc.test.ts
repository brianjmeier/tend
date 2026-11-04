import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createOgidoc, type OgidocIo } from "./controller";
import { PLAN_PAGE, TURN_PAGE } from "./pages";
import { fileBindingStore } from "./store";
import { testHost } from "./test-host";

const until = async (check: () => boolean | Promise<boolean>, what: string, waitMs = 8000): Promise<void> => {
	const started = performance.now();
	while (!(await check())) {
		if (performance.now() - started > waitMs) throw new Error(`Timed out waiting for ${what}.`);
		await Bun.sleep(20);
	}
};

type Line = { text: string; kind: string | null; status: string | null; by: string };
type Thread = { id: string; line: number; resolved: boolean; messages: { by: string; text: string; turn: number }[] };
type State = { name: string; planPath: string; agent: string; turn: number; lines: Line[]; boxes: unknown[]; threads: Thread[]; choices: unknown[]; last: unknown; working: boolean; activity: string[]; canUndo: boolean; done: boolean; finished: boolean };

const stateOf = (lines: readonly string[]): State => ({
	name: "greet", planPath: "greet.plan", agent: "mock", turn: 1,
	lines: lines.map((text) => ({ text, kind: null, status: null, by: "h" })),
	boxes: [], threads: [], choices: [], last: null, working: false, activity: [], canUndo: false, done: false, finished: false,
});

const encoder = new TextEncoder();

/** Ogidoc's server as its HTTP API answers: state, the event stream, and the person's posts, recorded. */
const fakeOgidoc = (lines: readonly string[]) => {
	let state = stateOf(lines);
	const posts: { path: string; body: Record<string, unknown> }[] = [];
	const clients = new Set<ReadableStreamDefaultController<Uint8Array>>();
	const refusals = new Map<string, { status: number; error: string }>();
	const push = () => {
		for (const client of clients) client.enqueue(encoder.encode(`data: ${JSON.stringify({ state })}\n\n`));
	};
	const server = Bun.serve({
		port: 0,
		fetch: async (request) => {
			const path = new URL(request.url).pathname;
			if (path === "/api/state") return Response.json(state);
			if (path === "/api/events") {
				let held: ReadableStreamDefaultController<Uint8Array> | null = null;
				return new Response(new ReadableStream<Uint8Array>({
					start: (controller) => {
						held = controller;
						clients.add(controller);
						controller.enqueue(encoder.encode(`data: ${JSON.stringify({ state })}\n\n`));
					},
					cancel: () => { if (held !== null) clients.delete(held); },
				}), { headers: { "content-type": "text/event-stream" } });
			}
			const body = await request.json() as Record<string, unknown>;
			posts.push({ path, body });
			const refusal = refusals.get(path);
			if (refusal !== undefined) return Response.json({ error: refusal.error }, { status: refusal.status });
			if (path === "/api/edit" && typeof body.text === "string") state = { ...state, lines: body.text.split("\n").map((text) => ({ text, kind: null, status: null, by: "h" })) };
			if (path === "/api/comment") state = { ...state, threads: [...state.threads, { id: `t${state.threads.length + 1}`, line: body.line as number, resolved: false, messages: [{ by: "h", text: body.text as string, turn: state.turn }] }] };
			if (path === "/api/reply") state = { ...state, threads: state.threads.map((thread) => thread.id === body.thread ? { ...thread, messages: [...thread.messages, { by: "h", text: body.text as string, turn: state.turn }] } : thread) };
			if (path === "/api/resolve") state = { ...state, threads: state.threads.map((thread) => thread.id === body.thread ? { ...thread, resolved: true } : thread) };
			push();
			return Response.json({ ok: true }, { status: path === "/api/pass" ? 202 : 200 });
		},
	});
	return {
		port: server.port!,
		posts,
		refuse: (path: string, status: number, error: string) => refusals.set(path, { status, error }),
		change: (next: (held: State) => State) => {
			state = next(state);
			push();
		},
		stop: () => server.stop(true),
	};
};

const OWNER = "chat-1";
const BOARD = "ogidoc-greet";
const LINES = ["greet(name):", "  say hello to name"];

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const setUp = async (options: { installed?: boolean; lines?: readonly string[] } = {}) => {
	const server = fakeOgidoc(options.lines ?? LINES);
	const dir = await mkdtemp(join(tmpdir(), "ogidoc-station-"));
	const ran: { argv: readonly string[]; cwd: string }[] = [];
	const io: OgidocIo = {
		fetch,
		hasOgidoc: () => options.installed ?? true,
		ogidoc: async (argv, cwd) => {
			ran.push({ argv, cwd });
			return { exitCode: 0, output: argv[0] === "stop" ? `Stopped ${argv[1]}.` : `Ogidoc session ${argv[0]} is open at http://127.0.0.1:${server.port}\n` };
		},
		ogidocArgs: [],
		wait: (ms) => Bun.sleep(ms),
		retry: { attempts: 2, firstMs: 10 },
		store: fileBindingStore(join(dir, "sessions.json")),
	};
	const board = testHost();
	const ogidoc = createOgidoc(io);
	cleanups.push(() => rm(dir, { recursive: true, force: true }), () => server.stop(), () => ogidoc.release());
	return { server, board, ogidoc, io, ran };
};

describe("an Ogidoc session on a conversation's board", () => {
	test("start draws the plan's lines and a turn bar saying it is the person's turn", async () => {
		const { board, ogidoc, ran } = await setUp();
		const started = await ogidoc.start(board.host, { repo: "/work/greet", owner: OWNER });
		expect(started.board).toBe(BOARD);
		expect(ran[0]).toEqual({ argv: ["greet", "--detach", "--port", "0"], cwd: "/work/greet" });
		await until(() => board.page(OWNER, BOARD, PLAN_PAGE) !== undefined, "the plan page");
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-1")).toBe("  say hello to name");
		expect(board.page(OWNER, BOARD, TURN_PAGE)?.html).toContain("Your turn · turn 1");
		expect(board.page(OWNER, BOARD, PLAN_PAGE)?.drawnBy).toBe("ogidoc");
		expect(board.board(OWNER, BOARD)?.name).toBe("Ogidoc · greet");
	});

	test("a start without the ogidoc command says to install it", async () => {
		const { board, ogidoc } = await setUp({ installed: false });
		await expect(ogidoc.start(board.host, { repo: "/work/greet", owner: OWNER })).rejects.toThrow("npm install -g ogidoc");
	});

	test("a line the person edits on the board reaches Ogidoc as its edit, and the board shows Ogidoc's plan after", async () => {
		const { board, ogidoc, server } = await setUp();
		await ogidoc.start(board.host, { repo: "/work/greet", owner: OWNER });
		board.editLeaf(OWNER, BOARD, PLAN_PAGE, "line-1", "  say hello & wave to name");
		await ogidoc.tick(board.host);
		expect(server.posts).toContainEqual({ path: "/api/edit", body: { text: "greet(name):\n  say hello & wave to name" } });
		await until(() => board.leaf(OWNER, BOARD, PLAN_PAGE, "line-1") === "  say hello & wave to name", "the edited line");
		board.sendDrafts(OWNER, BOARD);
		await ogidoc.tick(board.host);
		const edit = board.board(OWNER, BOARD)!.comments[0]!;
		expect(edit.state).toBe("resolved");
		expect(server.posts.filter((post) => post.path === "/api/edit")).toHaveLength(1);
	});

	test("an edit Ogidoc refuses is drawn back, and the turn bar says why", async () => {
		const { board, ogidoc, server } = await setUp();
		await ogidoc.start(board.host, { repo: "/work/greet", owner: OWNER });
		server.refuse("/api/edit", 400, "It's the agent's turn.");
		board.editLeaf(OWNER, BOARD, PLAN_PAGE, "line-0", "hello(name):");
		await ogidoc.tick(board.host);
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		expect(board.page(OWNER, BOARD, TURN_PAGE)?.html).toContain("Ogidoc refused your edit, so it is drawn back: It's the agent's turn.");
	});

	test("a page the person deleted that Ogidoc still holds is drawn back with a note", async () => {
		const { board, ogidoc } = await setUp();
		await ogidoc.start(board.host, { repo: "/work/greet", owner: OWNER });
		board.removePage(OWNER, BOARD, PLAN_PAGE);
		await ogidoc.tick(board.host);
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		expect(board.page(OWNER, BOARD, TURN_PAGE)?.html).toContain("Drew back the plan page: Ogidoc still holds it.");
	});

	test("only the pages that changed are redrawn", async () => {
		const { board, ogidoc, server } = await setUp();
		await ogidoc.start(board.host, { repo: "/work/greet", owner: OWNER });
		const plan = board.page(OWNER, BOARD, PLAN_PAGE)!.html;
		const revision = board.board(OWNER, BOARD)!.revision;
		server.change((held) => ({ ...held, working: true, activity: ["editing greet.js"] }));
		await until(() => board.page(OWNER, BOARD, TURN_PAGE)!.html!.includes("The agent is taking turn 1"), "the agent's turn");
		expect(board.page(OWNER, BOARD, TURN_PAGE)!.html).toContain("editing greet.js");
		expect(board.page(OWNER, BOARD, PLAN_PAGE)!.html).toBe(plan);
		expect(board.board(OWNER, BOARD)!.revision).toBe(revision + 1);
	});

	test("hand to the agent while its turn runs says the agent's turn is running", async () => {
		const { board, ogidoc, server } = await setUp();
		await ogidoc.start(board.host, { repo: "/work/greet", owner: OWNER });
		expect(await ogidoc.handToAgent("greet")).toEqual({ text: "The agent takes the turn on greet." });
		server.refuse("/api/pass", 409, "It's already the agent's turn.");
		await expect(ogidoc.handToAgent("greet")).rejects.toThrow("The agent's turn is running.");
	});

	test("a comment on a plan line opens an Ogidoc thread there; replies, the agent's answers and resolves cross both ways", async () => {
		const { board, ogidoc, server } = await setUp();
		await ogidoc.start(board.host, { repo: "/work/greet", owner: OWNER });
		const comment = board.comment(OWNER, BOARD, PLAN_PAGE, "line-1", "What about an empty name?");
		await ogidoc.tick(board.host);
		expect(server.posts).toContainEqual({ path: "/api/comment", body: { line: 1, text: "What about an empty name?" } });
		server.change((held) => ({ ...held, threads: held.threads.map((thread) => ({ ...thread, messages: [...thread.messages, { by: "a", text: "It says hello world.", turn: 1 }] })) }));
		await until(() => (board.commentOn(OWNER, BOARD, comment)?.replies ?? []).some((reply) => reply.body === "Agent: It says hello world."), "the agent's answer under the comment");
		board.replyAsPerson(OWNER, BOARD, comment, "Good.");
		board.resolveAsPerson(OWNER, BOARD, comment);
		await ogidoc.tick(board.host);
		expect(server.posts).toContainEqual({ path: "/api/reply", body: { thread: "t1", text: "Good." } });
		expect(server.posts).toContainEqual({ path: "/api/resolve", body: { thread: "t1" } });
		await ogidoc.tick(board.host);
		expect(server.posts.filter((post) => post.path === "/api/reply")).toHaveLength(1);
		expect(board.page(OWNER, BOARD, "ogidoc-threads")?.html).toContain("It says hello world.");
	});

	test("when the server goes away and stays down, the board says Ogidoc stopped and the station offers Start again", async () => {
		const { board, ogidoc, server } = await setUp();
		await ogidoc.start(board.host, { repo: "/work/greet", owner: OWNER });
		server.stop();
		await until(() => board.page(OWNER, BOARD, TURN_PAGE)!.html!.includes("Ogidoc stopped"), "the stopped turn bar");
		expect(board.page(OWNER, BOARD, TURN_PAGE)!.html).toContain("Start again");
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		await until(() => board.draws.at(-1)?.sessions[0]?.stopped === true, "the station's page to show it stopped");
		expect(board.draws.at(-1)?.sessions[0]).toMatchObject({ name: "greet", turn: "Ogidoc stopped: Its server stopped answering." });
	});

	test("a reload re-attaches to a recorded session whose server still answers", async () => {
		const { board, io, server } = await setUp();
		const first = createOgidoc(io);
		await first.start(board.host, { repo: "/work/greet", owner: OWNER });
		first.release();
		const reloaded = createOgidoc(io);
		cleanups.push(() => reloaded.release());
		await reloaded.tick(board.host);
		expect(board.draws.at(-1)?.sessions[0]).toMatchObject({ name: "greet", stopped: false, turn: "Your turn · turn 1" });
		server.change((held) => ({ ...held, lines: [...held.lines, { text: "  and wave", kind: null, status: null, by: "a" }] }));
		await until(() => board.leaf(OWNER, BOARD, PLAN_PAGE, "line-2") === "  and wave", "the reloaded station's redraw");
	});

	test("a reload with the server gone marks the board stopped", async () => {
		const { board, io, server } = await setUp();
		const first = createOgidoc(io);
		await first.start(board.host, { repo: "/work/greet", owner: OWNER });
		first.release();
		server.stop();
		const reloaded = createOgidoc(io);
		cleanups.push(() => reloaded.release());
		await reloaded.tick(board.host);
		expect(board.page(OWNER, BOARD, TURN_PAGE)!.html).toContain("Ogidoc stopped");
		expect(board.leaf(OWNER, BOARD, PLAN_PAGE, "line-1")).toBe("  say hello to name");
	});
});
