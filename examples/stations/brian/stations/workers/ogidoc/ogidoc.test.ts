import { afterEach, describe, expect, test } from "bun:test";
import type { BoardPatchInput } from "tend";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createOgidoc, type OgidocIo } from "./controller";
import { PLAN_PAGE, TURN_PAGE } from "./pages";
import { fileBindingStore } from "./store";
import { testHost } from "./test-host";
import { turnFiles } from "./turns";

const until = async (check: () => boolean | Promise<boolean>, what: string, waitMs = 8000): Promise<void> => {
	const started = performance.now();
	while (!(await check())) {
		if (performance.now() - started > waitMs) throw new Error(`Timed out waiting for ${what}.`);
		await Bun.sleep(20);
	}
};

type Line = { text: string; kind: string | null; status: string | null; by: string };
type Thread = { id: string; line: number; resolved: boolean; messages: { by: string; text: string; turn: number }[] };
type Last = { summary: string; commit: string | null; error: string | null };
type State = { name: string; planPath: string; agent: string; turn: number; lines: Line[]; boxes: unknown[]; threads: Thread[]; choices: unknown[]; last: Last | null; working: boolean; activity: string[]; canUndo: boolean; done: boolean; finished: boolean };

const stateOf = (lines: readonly string[]): State => ({
	name: "greet", planPath: "greet.plan", agent: "sh", turn: 1,
	lines: lines.map((text) => ({ text, kind: null, status: null, by: "h" })),
	boxes: [], threads: [], choices: [], last: null, working: false, activity: [], canUndo: false, done: false, finished: false,
});

const encoder = new TextEncoder();

/** Ogidoc's server as its HTTP API answers: state, the event stream, and the person's posts, recorded. */
const fakeOgidoc = (lines: readonly string[]) => {
	let state = stateOf(lines);
	let agentCommand = "";
	let cwd = "";
	const commits: string[] = [];
	const children: Bun.Subprocess[] = [];
	let stopped = false;
	const turnPrompt = (turn: number) => `Ogidoc turn ${turn} on greet.plan:\n${state.lines.map((line) => line.text).join("\n")}\nReply with the plan as JSON.`;
	const runTurn = async () => {
		const child = Bun.spawn(["sh", "-c", agentCommand], { cwd, stdin: new TextEncoder().encode(turnPrompt(state.turn)), stdout: "pipe", stderr: "pipe" });
		children.push(child);
		const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
		if (code === 0 && out.trim() !== "") {
			commits.push(out);
			state = { ...state, working: false, turn: state.turn + 1, canUndo: true, last: { summary: out.trim(), commit: `c0ffee${commits.length}`, error: null } };
		} else state = { ...state, working: false, last: { summary: "", commit: null, error: `the agent exited with code ${code}` } };
		push();
	};
	const posts: { path: string; body: Record<string, unknown> }[] = [];
	const clients = new Set<ReadableStreamDefaultController<Uint8Array>>();
	const refusals = new Map<string, { status: number; error: string }>();
	const push = () => {
		if (stopped) return;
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
			if (path === "/api/pass") {
				if (state.working) return Response.json({ error: "It's already the agent's turn." }, { status: 409 });
				state = { ...state, working: true };
				void runTurn();
			}
			if (path === "/api/resolve") state = { ...state, threads: state.threads.map((thread) => thread.id === body.thread ? { ...thread, resolved: true } : thread) };
			push();
			return Response.json({ ok: true }, { status: path === "/api/pass" ? 202 : 200 });
		},
	});
	return {
		port: server.port!,
		posts,
		commits,
		state: () => state,
		started: (command: string, at: string) => {
			agentCommand = command;
			cwd = at;
		},
		refuse: (path: string, status: number, error: string) => refusals.set(path, { status, error }),
		change: (next: (held: State) => State) => {
			state = next(state);
			push();
		},
		children,
		stop: async () => {
			stopped = true;
			await server.stop(true);
			for (const child of children) child.kill("SIGTERM");
			for (const child of children) {
				const ended = await Promise.race([child.exited.then(() => true), Bun.sleep(1000).then(() => false)]);
				if (!ended) child.kill("SIGKILL");
				await child.exited;
			}
		},
	};
};

const LEGACY_STYLE = `<style>
body{margin:0;font:13px/1.5 ui-sans-serif,system-ui,sans-serif;color:#1f2328}
.m{width:4.5em;flex:none;color:#6e7781;font-size:11px}
.prop{font-style:italic;color:#8250df}
</style>`;

const WORKER = "worker-1";
const BOARD = "ogidoc-greet";
const LINES = ["greet(name):", "  say hello to name"];
const REPLY = "actions.workers.ogidocReply";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const setUp = async (options: { installed?: boolean; lines?: readonly string[] } = {}) => {
	const server = fakeOgidoc(options.lines ?? LINES);
	const dir = await mkdtemp(join(tmpdir(), "ogidoc-workers-"));
	const checkout = join(dir, "greet");
	await Bun.$`mkdir -p ${checkout}`.quiet();
	const ran: { argv: readonly string[]; cwd: string }[] = [];
	const io: OgidocIo = {
		fetch,
		hasOgidoc: () => options.installed ?? true,
		ogidoc: async (argv, cwd) => {
			ran.push({ argv, cwd });
			if (argv[0] === "stop") return server.state().working ? { exitCode: 1, output: "The agent is taking a turn in greet. Stop it once the turn is over." } : { exitCode: 0, output: "Stopped greet." };
			server.started(argv[argv.indexOf("--agent-cmd") + 1]!, cwd);
			return { exitCode: 0, output: `Ogidoc session ${argv[0]?.startsWith("-") ? "greet" : argv[0]} is open at http://127.0.0.1:${server.port}\n` };
		},
		writeNewFile: (path, text) => writeFile(path, text, { flag: "wx" }),
		wait: (ms) => Bun.sleep(ms),
		retry: { attempts: 4, firstMs: 100 },
		store: fileBindingStore(join(dir, "ogidoc", "sessions.json")),
		turns: turnFiles(join(dir, "ogidoc")),
		replyAction: REPLY,
	};
	const board = testHost();
	const ogidoc = createOgidoc(io);
	cleanups.push(() => rm(dir, { recursive: true, force: true }), () => ogidoc.release(), () => server.stop());
	const start = () => ogidoc.start(board.host, { session: WORKER, checkout, name: "greet" });
	return { server, board, ogidoc, io, ran, checkout, start };
};

const turnWaits = async (io: OgidocIo) => (await io.turns.latest(WORKER)) !== null;

describe("an Ogidoc session on a Worker's own board", () => {
	test("ogidocStart runs Ogidoc in the Worker's checkout with the bridge as its agent, and draws the plan on the Worker's own board, drawn by ogidoc", async () => {
		const { board, ran, checkout, start } = await setUp();
		const started = await start();
		expect(started.board).toBe(BOARD);
		expect(ran[0]!.cwd).toBe(checkout);
		expect(ran[0]!.argv.slice(0, 5)).toEqual(["greet", "--detach", "--port", "0", "--agent-cmd"]);
		expect(ran[0]!.argv[5]).toMatch(/^sh '.*bridge\.sh' '.*worker-1'$/);
		await until(() => board.page(WORKER, BOARD, PLAN_PAGE) !== undefined, "the plan page");
		expect(board.leaf(WORKER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		expect(board.page(WORKER, BOARD, PLAN_PAGE)?.drawnBy).toBe("ogidoc");
		expect(board.page(WORKER, BOARD, TURN_PAGE)?.html).toContain("Your turn · turn 1");
		expect(board.board(WORKER, BOARD)?.name).toBe("Ogidoc · greet");
	});

	test("ogidocStart with a plan writes it as the session's plan file, and refuses to write over one that is there", async () => {
		const { checkout, ogidoc, board } = await setUp();
		await ogidoc.start(board.host, { session: WORKER, checkout, name: "greet", plan: "greet(name):" });
		expect(await Bun.file(join(checkout, "greet.plan")).text()).toBe("greet(name):\n");
		await ogidoc.stop(board.host, WORKER);
		await expect(ogidoc.start(board.host, { session: WORKER, checkout, name: "greet", plan: "other" })).rejects.toThrow("Leave plan out to open the plan that is there.");
	});

	test("a start without the ogidoc command says to install it", async () => {
		const { start } = await setUp({ installed: false });
		await expect(start()).rejects.toThrow("npm install -g ogidoc");
	});

	test("Hand to the agent: the Worker gets one message carrying Ogidoc's prompt, its ogidocReply is the bridge's reply, Ogidoc commits once and the board redraws", async () => {
		const { board, ogidoc, server, io, start } = await setUp();
		await start();
		expect(await ogidoc.handToAgent(WORKER)).toEqual({ text: "The Worker takes the next turn on greet." });
		await until(() => turnWaits(io), "the bridge's turn file");
		await until(() => board.page(WORKER, BOARD, TURN_PAGE)!.html!.includes("The Worker is taking turn 1"), "the turn bar showing the Worker's turn");
		await ogidoc.tick(board.host);
		await ogidoc.tick(board.host);
		expect(board.sent).toHaveLength(1);
		expect(board.sent[0]!.session).toBe(WORKER);
		expect(board.sent[0]!.body.startsWith("Ogidoc turn 1 on greet.plan:\ngreet(name):\n  say hello to name\nReply with the plan as JSON.")).toBe(true);
		expect(board.sent[0]!.body).toContain(`Take this turn in your checkout, then call \`${REPLY}({ reply })\``);
		expect(board.sent[0]!.body).toContain("end your turn");
		expect(await ogidoc.reply(WORKER, "Trimmed the name.")).toEqual({ text: expect.stringContaining("End your turn now.") });
		await until(() => server.commits.length === 1, "Ogidoc's commit");
		expect(server.commits).toEqual(["Trimmed the name."]);
		await until(() => board.page(WORKER, BOARD, TURN_PAGE)!.html!.includes("Last turn: commit c0ffee1 · Trimmed the name."), "the redrawn turn bar");
		expect(board.page(WORKER, BOARD, TURN_PAGE)!.html).toContain("Your turn · turn 2");
	});

	test("a second ogidocReply for one turn is refused", async () => {
		const { board, ogidoc, server, io, start } = await setUp();
		await start();
		await ogidoc.handToAgent(WORKER);
		await until(() => turnWaits(io), "the bridge's turn file");
		await ogidoc.reply(WORKER, "First.");
		await expect(ogidoc.reply(WORKER, "Second.")).rejects.toThrow("Ogidoc's prompt 1 on greet already has your reply.");
		await until(() => server.commits.length === 1, "Ogidoc's commit");
		await Bun.sleep(300);
		expect(server.commits).toEqual(["First."]);
	});

	test("an ogidocReply with no turn waiting is refused", async () => {
		const { ogidoc, start } = await setUp();
		await start();
		await expect(ogidoc.reply(WORKER, "Hello.")).rejects.toThrow("No Ogidoc turn on greet waits on you.");
	});

	test("ogidocStop during a turn withdraws it, Ogidoc keeps no commit, and a late ogidocReply is refused", async () => {
		const { board, ogidoc, server, io, start } = await setUp();
		await start();
		await ogidoc.handToAgent(WORKER);
		await until(() => turnWaits(io), "the bridge's turn file");
		expect((await ogidoc.stop(board.host, WORKER)).text).toBe("Stopped greet, withdrawing its waiting prompt 1. Its plan and board stay; ogidocStart brings it back.");
		expect(server.state().last?.error).toBe("the agent exited with code 1");
		await expect(ogidoc.reply(WORKER, "Too late.")).rejects.toThrow("Ogidoc's prompt 1 on greet was withdrawn, so your reply is not used.");
		expect(server.commits).toEqual([]);
		expect(board.page(WORKER, BOARD, TURN_PAGE)!.html).toContain("Ogidoc stopped");
	});

	test("a reload keeps the binding and a waiting turn: the Worker is told once, and its reply still reaches the bridge", async () => {
		const { board, io, server, start, ogidoc } = await setUp();
		await start();
		await ogidoc.handToAgent(WORKER);
		await until(() => turnWaits(io), "the bridge's turn file");
		ogidoc.release();
		const reloaded = createOgidoc(io);
		cleanups.push(() => reloaded.release());
		await reloaded.tick(board.host);
		await reloaded.tick(board.host);
		expect(board.sent).toHaveLength(1);
		const again = createOgidoc(io);
		cleanups.push(() => again.release());
		await again.tick(board.host);
		expect(board.sent).toHaveLength(1);
		await again.reply(WORKER, "Done after the reload.");
		await until(() => server.commits.length === 1, "Ogidoc's commit");
	});

	test("a plan page drawn with the old light-theme colours is redrawn once in the theme's colours after a reload, and the next sync draws nothing", async () => {
		const { board, io, start, ogidoc } = await setUp();
		await start();
		ogidoc.release();
		const themed = board.page(WORKER, BOARD, PLAN_PAGE)!.html!;
		expect(themed).not.toContain("#1f2328");
		const legacy = themed.replace(/<style>[\s\S]*?<\/style>/, LEGACY_STYLE);
		board.page(WORKER, BOARD, PLAN_PAGE)!.html = legacy;
		const [binding] = await io.store.load();
		await io.store.save([{ ...binding!, drawn: { ...binding!.drawn, [PLAN_PAGE]: legacy } }]);
		const patches: BoardPatchInput[] = [];
		const patch = board.host.board.patch;
		board.host.board.patch = (input) => {
			patches.push(input);
			return patch(input);
		};
		const reloaded = createOgidoc(io);
		cleanups.push(() => reloaded.release());
		await reloaded.tick(board.host);
		await until(() => board.page(WORKER, BOARD, PLAN_PAGE)!.html === themed, "the themed plan page");
		expect(patches.map((input) => input.ops)).toEqual([[{ op: "set", id: PLAN_PAGE, fields: { html: themed, drawnBy: "ogidoc" } }]]);
		await reloaded.tick(board.host);
		expect(patches).toHaveLength(1);
	});

	test("a line the person edits on the Worker's board reaches Ogidoc's /api/edit, and the board shows Ogidoc's plan after", async () => {
		const { board, ogidoc, server, start } = await setUp();
		await start();
		board.editLeaf(WORKER, BOARD, PLAN_PAGE, "line-1", "  say hello & wave to name");
		await ogidoc.tick(board.host);
		expect(server.posts).toContainEqual({ path: "/api/edit", body: { text: "greet(name):\n  say hello & wave to name" } });
		await until(() => board.leaf(WORKER, BOARD, PLAN_PAGE, "line-1") === "  say hello & wave to name", "the edited line");
		board.sendDrafts(WORKER, BOARD);
		await ogidoc.tick(board.host);
		expect(board.board(WORKER, BOARD)!.comments[0]!.state).toBe("resolved");
		expect(server.posts.filter((post) => post.path === "/api/edit")).toHaveLength(1);
	});

	test("an edit Ogidoc refuses is drawn back, and the turn bar says why", async () => {
		const { board, ogidoc, server, start } = await setUp();
		await start();
		server.refuse("/api/edit", 400, "It's the agent's turn.");
		board.editLeaf(WORKER, BOARD, PLAN_PAGE, "line-0", "hello(name):");
		await ogidoc.tick(board.host);
		expect(board.leaf(WORKER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		expect(board.page(WORKER, BOARD, TURN_PAGE)?.html).toContain("Ogidoc refused your edit, so it is drawn back: It's the agent's turn.");
	});

	test("a page deleted by hand that Ogidoc still holds is drawn back, and the turn bar says what it put back", async () => {
		const { board, ogidoc, start } = await setUp();
		await start();
		board.removePage(WORKER, BOARD, PLAN_PAGE);
		await ogidoc.tick(board.host);
		expect(board.leaf(WORKER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		expect(board.page(WORKER, BOARD, TURN_PAGE)?.html).toContain("Drew back the plan page: Ogidoc still holds it.");
	});

	test("Hand to the agent while the Worker's turn runs says that turn is running", async () => {
		const { ogidoc, start, io } = await setUp();
		await start();
		await ogidoc.handToAgent(WORKER);
		await until(() => turnWaits(io), "the bridge's turn file");
		await expect(ogidoc.handToAgent(WORKER)).rejects.toThrow("The Worker's turn is running.");
	});

	test("a comment on a plan line opens an Ogidoc thread there; replies, the Worker's answers and resolves cross both ways", async () => {
		const { board, ogidoc, server, start } = await setUp();
		await start();
		const comment = board.comment(WORKER, BOARD, PLAN_PAGE, "line-1", "What about an empty name?");
		await ogidoc.tick(board.host);
		expect(server.posts).toContainEqual({ path: "/api/comment", body: { line: 1, text: "What about an empty name?" } });
		server.change((held) => ({ ...held, threads: held.threads.map((thread) => ({ ...thread, messages: [...thread.messages, { by: "a", text: "It says hello world.", turn: 1 }] })) }));
		await until(() => (board.commentOn(WORKER, BOARD, comment)?.replies ?? []).some((reply) => reply.body === "Worker: It says hello world."), "the Worker's answer under the comment");
		board.replyAsPerson(WORKER, BOARD, comment, "Good.");
		board.resolveAsPerson(WORKER, BOARD, comment);
		await ogidoc.tick(board.host);
		expect(server.posts).toContainEqual({ path: "/api/reply", body: { thread: "t1", text: "Good." } });
		expect(server.posts).toContainEqual({ path: "/api/resolve", body: { thread: "t1" } });
	});

	test("undo and finish reach Ogidoc's API", async () => {
		const { ogidoc, server, start } = await setUp();
		await start();
		await ogidoc.undo(WORKER);
		await ogidoc.finish(WORKER);
		expect(server.posts.map((post) => post.path)).toEqual(["/api/undo", "/api/finish"]);
	});

	test("when the server goes away and stays down, the Worker's board says Ogidoc stopped", async () => {
		const { board, ogidoc, server, start } = await setUp();
		await start();
		server.stop();
		await until(() => board.page(WORKER, BOARD, TURN_PAGE)!.html!.includes("Ogidoc stopped"), "the stopped turn bar");
		expect(board.page(WORKER, BOARD, TURN_PAGE)!.html).toContain("The Worker calls ogidocStart to bring it back.");
		expect(board.leaf(WORKER, BOARD, PLAN_PAGE, "line-0")).toBe("greet(name):");
		await expect(ogidoc.handToAgent(WORKER)).rejects.toThrow("greet is stopped. Call ogidocStart to start it again.");
	});

	test("a follower stopped with the pass that started it is followed again by a later live tick", async () => {
		const { board, ogidoc, server, checkout } = await setUp();
		const teardowns: (() => unknown)[] = [];
		const pass = { ...board.host, manage: <T>(start: () => { result: Promise<T>; teardown(): unknown }): Promise<T> => {
			const work = start();
			teardowns.push(() => work.teardown());
			return work.result;
		} };
		await ogidoc.start(pass, { session: WORKER, checkout, name: "greet" });
		for (const teardown of teardowns) await teardown();
		server.change((held) => ({ ...held, lines: [...held.lines, { text: "  wave", kind: null, status: null, by: "h" }] }));

		await until(async () => {
			await ogidoc.tick(board.host);
			return board.leaf(WORKER, BOARD, PLAN_PAGE, "line-2") === "  wave";
		}, "the followed plan line");
	});

	test("a reload with the server gone marks the board stopped", async () => {
		const { board, io, server, start, ogidoc } = await setUp();
		await start();
		ogidoc.release();
		server.stop();
		const reloaded = createOgidoc(io);
		cleanups.push(() => reloaded.release());
		await reloaded.tick(board.host);
		expect(board.page(WORKER, BOARD, TURN_PAGE)!.html).toContain("Ogidoc stopped");
		expect(board.leaf(WORKER, BOARD, PLAN_PAGE, "line-1")).toBe("  say hello to name");
	});

	test("after a turn is handed to the Worker and the test cleans up, no process the fake Ogidoc started is still running", async () => {
		const { ogidoc, server, io, start } = await setUp();
		await start();
		await ogidoc.handToAgent(WORKER);
		await until(() => turnWaits(io), "the bridge's turn file");
		expect(server.children).toHaveLength(1);
		expect(server.children[0]!.exitCode).toBeNull();
		for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
		expect(server.children.every((child) => child.exitCode !== null || child.signalCode !== null)).toBe(true);
		expect(() => process.kill(server.children[0]!.pid, 0)).toThrow();
	});
});
