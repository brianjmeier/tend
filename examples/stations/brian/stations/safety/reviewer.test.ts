import { describe, expect, test } from "bun:test";

import { BUDGET_WINDOW, CHECK_PATIENCE_MS, SessionResting, type AgentChoice, type GatedCall, type ReportInput, type SessionRef, type TurnEnd, type UsageLimit } from "tend";
import { conversationTestKit } from "tend/testing";

import piBudgetRefusal from "./fixtures/pi-budget-refusal.json";
import { blockedBy } from "./ladder-read";
import { clip } from "./lib/text";
import type { Blocked } from "./outage";
import { createReviewer, REVIEWER_REF, reviewsRef, type HeldChecks, type ReviewerSessions, type ReviewerTend, type SpawnRoute } from "./reviewer";

const callOf = (sessionId: string, subject = "git push origin main"): GatedCall => ({
	sessionId,
	caller: { stationId: "workers", displayName: sessionId, refs: [] },
	door: "claude-code",
	kind: "shell",
	tool: "Bash",
	subject,
	input: { command: subject },
	cwd: "/work/tend",
	policy: null,
	via: null,
});
const A = "worker-a";
const SPENT_BLOCK: Blocked = { line: "pi tend-prs: budget (Budget has been exceeded) until 00:00Z", key: "tend-prs", remedy: "Raise or reset the budget." };
const MINUTE = 60_000;
const B = "worker-b";

const manualClock = (startAt: number) => {
	let now = startAt;
	const timers = new Map<number, { at: number; run: () => void }>();
	let next = 0;
	return {
		clock: {
			now: () => now,
			setTimeout: (run: () => void, ms: number) => { const id = next++; timers.set(id, { at: now + ms, run }); return id; },
			clearTimeout: (handle: unknown) => { timers.delete(handle as number); },
		},
		advance: (ms: number) => { now += ms; for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.run(); } },
	};
};

type Standing = { id: string; alive: boolean; refs?: readonly SessionRef[]; conversation?: { status: string; revision: number; turnEnd?: TurnEnd; waitingForAgent?: { until: string | null } } };
type Glance = { status: string; revision?: number; turnEnd?: TurnEnd; waitingForAgent?: { until: string | null } };
const reviewerOn = (id: string, caller: string | null, alive = true): Standing => ({ id, alive, refs: caller === null ? [REVIEWER_REF] : [REVIEWER_REF, reviewsRef(caller)] });

type Peer = { id: string; refs: SessionRef[]; station: { id: string; name: string }; archived: boolean };
const peerOf = (id: string, archived: boolean, station = "safety"): Peer => ({ id, refs: [REVIEWER_REF], station: { id: station, name: station }, archived });

const world = (overrides: Partial<ReviewerSessions> = {}, store: { held?: HeldChecks; deadlineMs?: number; board?: Standing[]; maxReviews?: number; peers?: Peer[] | Error; standing?: Map<string, string>; ahead?: boolean; unjudged?: boolean; spawnRoute?: SpawnRoute; ladderRefusal?: string; blocked?: Blocked; startAt?: number } = {}) => {
	const mailed: { id: string; to?: "user"; body: string }[] = [];
	const spawned: { id: string; refs: readonly SessionRef[]; prompt: string; program?: string; model?: string; account?: string }[] = [];
	const prompts: { id: string; message: string }[] = [];
	const deleted: string[] = [];
	const archived: string[] = [];
	const asked: SessionRef[] = [];
	const revived: string[] = [];
	const fresh: string[] = [];
	const board: Standing[] = store.board ?? [];
	let ids = 0;
	const fake = {
		spawn: async (input) => {
			const id = `reviewer-${String(++ids)}`;
			const { program, model, account } = input.conversation ?? {};
			spawned.push({ id, refs: input.refs ?? [], prompt: input.conversation?.prompt ?? "", ...(program === undefined ? {} : { program }), ...(model === undefined ? {} : { model: model.modelId }), ...(account === undefined ? {} : { account }) });
			board.push({ id, alive: true, refs: input.refs ?? [] });
			return { id };
		},
		prompt: async (input) => {
			if (board.find((session) => session.id === input.id)?.alive === false) throw new SessionResting(input.id);
			prompts.push({ id: input.id, message: input.message }); return { turn: "started" }; },
		delete: async (id) => { deleted.push(id); const at = board.findIndex((session) => session.id === id); if (at >= 0) board.splice(at, 1); },
		revive: async (id) => { revived.push(id); const session = board.find((candidate) => candidate.id === id)!; session.alive = true; delete session.conversation; },
		peers: async (ref) => {
			asked.push(ref);
			if (store.peers instanceof Error) throw store.peers;
			return { sessions: (store.peers ?? []).map((peer) => ({ ...peer, callsign: peer.id, displayName: "Safety reviewer", subtitle: null, glance: null })) };
		},
		send: async (input) => { mailed.push({ id: input.id, ...(input.to === undefined ? {} : { to: input.to }), body: input.body }); return { delivery: input.delivery }; },
	} satisfies ReviewerSessions;
	const sessions: ReviewerSessions = { ...fake, archive: async (id: string) => { archived.push(id); }, ...overrides } as ReviewerSessions;
	const reports: string[] = [];
	const filed: ReportInput[] = [];
	const aheads: string[] = [];
	const tend: ReviewerTend = { sessions, reports: { file: async (input) => { filed.push(input); return { machine: "local", number: filed.length, title: input.title, joined: 0 }; } }, ...(store.ahead === true ? { memory: { ahead: async ({ session }: { session: string }) => { aheads.push(session); } } } : {}) };
	const { clock, advance } = manualClock(store.startAt ?? 0);
	let checks = 0;
	const reviewer = createReviewer({ stationId: "safety", preamble: () => "PREAMBLE", clock, newCheckId: () => `chk-${String(++checks)}`, held: store.held ?? new Map(), maxReviews: store.maxReviews ?? 2, deadlineMs: store.deadlineMs ?? 1_000, promptGraceMs: 300, restartWaitMs: 100, restartWaitMostMs: 300, settleMs: 50, outageAlertMs: 15 * MINUTE, standing: async (caller) => store.standing?.get(caller) ?? "", onFresh: (caller) => { fresh.push(caller); }, report: (line) => { reports.push(line); }, unjudged: store.unjudged === true ? (reason) => ({ unjudged: true, reason }) : null, spawnRoute: () => store.spawnRoute ?? null, ladderRefusal: () => store.ladderRefusal ?? null, blockedOf: async () => store.blocked ?? SPENT_BLOCK });
	const review = (caller: string, subject?: string, signal = new AbortController().signal) => reviewer.review(tend, board, callOf(caller, subject), "delta", null, [], [], null, signal);
	const answer = (sessionId: string, check: string, allow = true, reason = "ok") => reviewer.verdict(sessionId, { check, allow, reason }, board);
	const fail = (id: string, conversation: Glance = { status: "failed" }) => { board.find((session) => session.id === id)!.conversation = { revision: 0, ...conversation }; };
	let turns = 0;
	const settled = (id: string) => { board.find((session) => session.id === id)!.conversation = { status: "idle", revision: ++turns, turnEnd: { kind: "ended" } }; };
	const reconcile = () => reviewer.reconcile(tend, board);
	return { reviewer, sessions, tend, aheads, filed, mailed, settled, spawned, prompts, deleted, archived, asked, revived, fresh, reports, advance, board, review, answer, fail, reconcile };
};

const running = new AbortController().signal;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("one reviewer per gated session", () => {
	test("(a) the gated sessions each get a reviewer before any check, and a check goes to its own caller's with no new spawn", async () => {
		const { reviewer, tend, spawned, prompts, board, review, answer } = world();
		await reviewer.gated(tend, board, [A, B], running);
		expect(spawned.map((entry) => entry.refs)).toEqual([[REVIEWER_REF, reviewsRef(A)], [REVIEWER_REF, reviewsRef(B)]]);
		expect(spawned[0]!.prompt).toStartWith("PREAMBLE\n\n");
		expect(spawned[0]!.prompt).not.toContain("Check chk-");
		const pending = review(A);
		await settle();
		expect(spawned).toHaveLength(2);
		expect(prompts).toMatchObject([{ id: "reviewer-1" }]);
		expect(prompts[0]!.message).toStartWith("Check chk-1");
		answer("reviewer-1", "chk-1", false, "Brian asked for a branch.");
		expect(await pending).toEqual({ allow: false, reason: "Brian asked for a branch." });
	});

	test("(b) a caller whose reviewer is still starting never holds up another caller's check", async () => {
		let release!: () => void;
		const held = new Promise<void>((resolve) => { release = resolve; });
		const spawnedFor: string[] = [];
		const { reviewer, sessions, board, review, answer } = world({
			spawn: async (input) => {
				const caller = input.refs!.find((ref) => ref.kind === reviewsRef("").kind)!.id;
				spawnedFor.push(caller);
				if (caller === A) await held;
				const id = `reviewer-${caller}`;
				board.push({ id, alive: true, refs: input.refs! });
				return { id };
			},
		});
		const fromA = review(A);
		await settle();
		const fromB = review(B);
		await settle();
		expect(spawnedFor).toEqual([A, B]);
		answer(`reviewer-${B}`, "chk-2");
		expect(await fromB).toEqual({ allow: true, reason: "ok" });
		release();
		await settle();
		answer(`reviewer-${A}`, "chk-1");
		await fromA;
		expect(reviewer.isReviewer(`reviewer-${A}`)).toBe(true);
	});

	test("(c) a caller no longer gated loses its reviewer once it holds no check, and not before", async () => {
		const { reviewer, tend, board, deleted, review, answer } = world();
		await reviewer.gated(tend, board, [A, B], running);
		const owing = review(A);
		await settle();
		await reviewer.gated(tend, board, [B], running);
		expect(deleted).toEqual([]);
		answer("reviewer-1", "chk-1");
		await owing;
		await reviewer.gated(tend, board, [B], running);
		expect(deleted).toEqual(["reviewer-1"]);
		expect(board.map((session) => session.id)).toEqual(["reviewer-2"]);
	});

	test("(d) a check from a caller with no reviewer spawns one with the preamble and the check as its first words", async () => {
		const { spawned, fresh, review, answer } = world();
		const pending = review(A);
		await settle();
		expect(spawned).toHaveLength(1);
		expect(spawned[0]!.refs).toEqual([REVIEWER_REF, reviewsRef(A)]);
		expect(spawned[0]!.prompt).toStartWith("PREAMBLE\n\nCheck chk-1\n");
		expect(fresh).toEqual([A]);
		answer("reviewer-1", "chk-1");
		await pending;
	});

	test("three checks from one caller go to one reviewer, spawned once", async () => {
		const { spawned, prompts, review, answer } = world({}, { maxReviews: 50 });
		const first = review(A, "a");
		const second = review(A, "b");
		await settle();
		answer("reviewer-1", "chk-1");
		answer("reviewer-1", "chk-2");
		await Promise.all([first, second]);
		const third = review(A, "c");
		await settle();
		expect(spawned).toHaveLength(1);
		expect(prompts.map((prompt) => prompt.id)).toEqual(["reviewer-1", "reviewer-1"]);
		answer("reviewer-1", "chk-3");
		await third;
	});

	test("(e) a verdict from another caller's reviewer, from a session that is no reviewer, or for no check, is refused", async () => {
		const { reviewer, tend, board, review, answer } = world();
		await reviewer.gated(tend, board, [A, B], running);
		const pending = review(A);
		await settle();
		expect(() => answer("reviewer-2", "chk-1")).toThrow("Check chk-1 is not yours: another session's reviewer answers it.");
		expect(() => answer(A, "chk-1")).toThrow("Only the Safety reviewer answers checks.");
		expect(() => answer("reviewer-1", "chk-9")).toThrow("No check chk-9 is waiting for a verdict.");
		answer("reviewer-1", "chk-1");
		await pending;
	});

	test("(f) at its review limit the replacement is spawned before the old reviewer is deleted, and never while a check is held", async () => {
		const order: string[] = [];
		const { sessions, spawned, deleted, review, answer, board } = world();
		const spawn = sessions.spawn;
		const remove = sessions.delete;
		sessions.spawn = async (input) => { const answered = await spawn(input); order.push(`spawn ${answered.id}`); return answered; };
		sessions.delete = async (id) => { order.push(`delete ${id}`); await remove(id); };
		for (const subject of ["a", "b"]) {
			const pending = review(A, subject);
			await settle();
			answer("reviewer-1", `chk-${subject === "a" ? "1" : "2"}`);
			await pending;
		}
		const owing = review(A, "c");
		const together = review(A, "d");
		await settle();
		expect(order).toEqual(["spawn reviewer-1", "spawn reviewer-2", "delete reviewer-1"]);
		expect(spawned).toHaveLength(2);
		expect(deleted).toEqual(["reviewer-1"]);
		answer("reviewer-2", "chk-3");
		answer("reviewer-2", "chk-4");
		await Promise.all([owing, together]);
		expect(board.map((session) => session.id)).toEqual(["reviewer-2"]);
	});

	test("(g) after a rebuild a reviewer found by its refs is reused and re-briefed, and a resting one is revived first", async () => {
		const held: HeldChecks = new Map();
		const { spawned, prompts, revived, review, answer } = world({}, { held, board: [reviewerOn("reviewer-7", A, false), reviewerOn("reviewer-8", B)] });
		const pending = review(A);
		await settle();
		expect(spawned).toEqual([]);
		expect(revived).toEqual(["reviewer-7"]);
		expect(prompts).toMatchObject([{ id: "reviewer-7" }]);
		expect(prompts[0]!.message).toStartWith("PREAMBLE\n\nCheck chk-1");
		answer("reviewer-7", "chk-1");
		await pending;
	});

	test("a check held before a rebuild is answered by its reviewer through the store both share", async () => {
		const held: HeldChecks = new Map();
		const before = world({}, { held });
		const pending = before.review(A);
		await settle();
		const after = world({}, { held, board: [reviewerOn("reviewer-1", A)] });
		expect(() => after.reviewer.verdict("reviewer-2", { check: "chk-1", allow: true, reason: "?" }, [reviewerOn("reviewer-2", B)])).toThrow("is not yours");
		after.answer("reviewer-1", "chk-1", false, "Not this task.");
		expect(await pending).toEqual({ allow: false, reason: "Not this task." });
		expect(held.size).toBe(0);
		before.advance(1_000);
		expect(() => after.answer("reviewer-1", "chk-1")).toThrow("No check chk-1 is waiting for a verdict.");
	});

	test("a check the one shared reviewer held before this change is still answered by it, and it is deleted once it owes nothing", async () => {
		const held: HeldChecks = new Map();
		let verdict: unknown = null;
		held.set("chk-old", { resolve: (answer: unknown) => { verdict = answer; }, reject: () => {}, cancel: () => {} } as never);
		const { reviewer, tend, board, deleted, answer } = world({}, { held, board: [reviewerOn("reviewer-old", null)] });
		await reviewer.gated(tend, board, [], running);
		expect(deleted).toEqual([]);
		answer("reviewer-old", "chk-old");
		expect(verdict).toEqual({ allow: true, reason: "ok" });
		await reviewer.gated(tend, board, [], running);
		expect(deleted).toEqual(["reviewer-old"]);
	});
});

describe("a reviewer started for a judgment blocks other agents", () => {
	test("its start goes ahead of other starts waiting for memory: a fresh one once spawned, a resting one before its revive; a warm-up does not", async () => {
		const held: HeldChecks = new Map();
		const { reviewer, tend, aheads, revived, spawned, board, review, answer } = world({}, { held, ahead: true, board: [reviewerOn("reviewer-7", A, false)] });
		await reviewer.gated(tend, board, [A, B], running);
		expect(spawned.map((entry) => entry.refs)).toEqual([[REVIEWER_REF, reviewsRef(B)]]);
		expect(aheads).toEqual([]);
		const fromA = review(A);
		await settle();
		expect(revived).toEqual(["reviewer-7"]);
		expect(aheads).toEqual(["reviewer-7"]);
		answer("reviewer-7", "chk-1");
		await fromA;
		const fresh = world({}, { ahead: true });
		const fromFresh = fresh.review(A);
		await settle();
		expect(fresh.aheads).toEqual(["reviewer-1"]);
		fresh.answer("reviewer-1", "chk-1");
		await fromFresh;
	});

	test("a tend that cannot move a start ahead still starts and revives the reviewer as before", async () => {
		const held: HeldChecks = new Map();
		const { tend, revived, prompts, review, answer, reports } = world({}, { held, board: [reviewerOn("reviewer-7", A, false)] });
		expect(tend.memory).toBeUndefined();
		const pending = review(A);
		await settle();
		expect(revived).toEqual(["reviewer-7"]);
		expect(prompts).toMatchObject([{ id: "reviewer-7" }]);
		answer("reviewer-7", "chk-1");
		await pending;
		expect(reports).toEqual([]);
	});

	test("a move ahead the daemon refuses is said, and the reviewer still starts", async () => {
		const made = world({}, { ahead: true });
		made.tend.memory = { ahead: async () => { throw new Error("not this station's session"); } };
		const pending = made.review(A);
		await settle();
		expect(made.spawned).toHaveLength(1);
		expect(made.reports).toEqual(["The Safety reviewer reviewer-1 could not be moved ahead of other starts waiting for memory: not this station's session"]);
		made.answer("reviewer-1", "chk-1");
		await pending;
	});
});

describe("a gated pass that is stopped", () => {
	const pausing = () => {
		const releases = new Map<string, () => void>();
		const spawnedFor: string[] = [];
		const made = world({
			spawn: async (input) => {
				const caller = input.refs!.find((ref) => ref.kind === reviewsRef("").kind)!.id;
				spawnedFor.push(caller);
				if (spawnedFor.length === 1) await new Promise<void>((resolve) => { releases.set(caller, resolve); });
				const id = `reviewer-${caller}`;
				made.board.push({ id, alive: true, refs: input.refs! });
				return { id };
			},
		});
		return { ...made, spawnedFor, release: (caller: string) => releases.get(caller)!() };
	};

	test("a pass stopped while a reviewer starts ends at once and starts no further reviewers", async () => {
		const { reviewer, tend, board, spawnedFor, release } = pausing();
		const stop = new AbortController();
		const pass = reviewer.gated(tend, board, [A, B], stop.signal);
		await settle();
		expect(spawnedFor).toEqual([A]);
		stop.abort();
		await pass;
		release(A);
		await settle();
		expect(spawnedFor).toEqual([A]);
		expect(reviewer.isReviewer(`reviewer-${A}`)).toBe(true);
	});

	test("a pass already stopped does nothing", async () => {
		const { reviewer, tend, board, spawned, asked, deleted } = world({}, { board: [reviewerOn("reviewer-old", A)] });
		const stop = new AbortController();
		stop.abort();
		await reviewer.gated(tend, board, [B], stop.signal);
		expect({ spawned, asked, deleted }).toEqual({ spawned: [], asked: [], deleted: [] });
	});

	test("after a stopped pass, the next pass starts the missing reviewers and leaves none starting", async () => {
		const { reviewer, tend, board, spawnedFor, release, prompts, review, answer } = pausing();
		const stop = new AbortController();
		const pass = reviewer.gated(tend, board, [A, B], stop.signal);
		await settle();
		stop.abort();
		await pass;
		release(A);
		await settle();
		await reviewer.gated(tend, board, [A, B], running);
		expect(spawnedFor).toEqual([A, B]);
		const fromA = review(A);
		await settle();
		expect(spawnedFor).toEqual([A, B]);
		expect(prompts.map((entry) => entry.id)).toEqual([`reviewer-${A}`]);
		answer(`reviewer-${A}`, "chk-1");
		expect(await fromA).toEqual({ allow: true, reason: "ok" });
	});
});

describe("a check's wait", () => {
	test("a reviewer that does not answer in time fails the check, so the gate refuses it as unavailable", async () => {
		const { advance, review } = world();
		const pending = review(A);
		await settle();
		advance(1_000);
		await expect(pending).rejects.toThrow("The Safety reviewer did not answer within 1 seconds.");
	});

	test("a verdict that comes after the gate's patience is delivered while the reviewer still holds the check", async () => {
		const { advance, review, answer } = world({}, { deadlineMs: 30 * 60_000 });
		const pending = review(A);
		await settle();
		advance(CHECK_PATIENCE_MS + 1);
		answer("reviewer-1", "chk-1", true, "Read-only.");
		expect(await pending).toEqual({ allow: true, reason: "Read-only." });
	});

	test("a prompt that reached the reviewer and then failed still takes its verdict", async () => {
		const { reports, review, answer } = world({ prompt: async () => { throw new Error("the steer was not acknowledged"); } }, { board: [reviewerOn("reviewer-1", A)] });
		const pending = review(A);
		await settle();
		answer("reviewer-1", "chk-1");
		expect(await pending).toEqual({ allow: true, reason: "ok" });
		expect(reports).toEqual([]);
	});

	test("a failed spawn with no verdict fails the check after the grace", async () => {
		const { advance, review } = world({ spawn: async () => { throw new Error("spawn refused"); } });
		const pending = review(A);
		let failed: unknown = null;
		pending.catch((error: unknown) => { failed = error; });
		await settle();
		advance(299);
		await settle();
		expect(failed).toBeNull();
		advance(1);
		await expect(pending).rejects.toThrow("The Safety reviewer could not be asked: spawn refused");
	});

	test("a freshly spawned reviewer that answers before its spawn returns is heard", async () => {
		const board: Standing[] = [];
		const { reviewer, review } = world({
			spawn: async (input) => {
				board.push({ id: "reviewer-1", alive: true, refs: input.refs! });
				reviewer.verdict("reviewer-1", { check: "chk-1", allow: true, reason: "quick" }, board);
				return { id: "reviewer-1" };
			},
		}, { board });
		expect(await review(A)).toEqual({ allow: true, reason: "quick" });
	});
});

describe("a check the reviewer could not judge, on a Tend that understands unjudged", () => {
	test("a check stopped by its signal settles as unjudged", async () => {
		const { review } = world({}, { unjudged: true });
		const stop = new AbortController();
		const pending = review(A, undefined, stop.signal);
		await settle();
		stop.abort();
		expect(await pending).toEqual({ unjudged: true, reason: "Safety was stopped before it judged this call." });
	});

	test("a reviewer that does not answer in time settles the check as unjudged", async () => {
		const { advance, review } = world({}, { unjudged: true });
		const pending = review(A);
		await settle();
		advance(1_000);
		expect(await pending).toEqual({ unjudged: true, reason: "The Safety reviewer did not answer within 1 seconds." });
	});

	test("a reviewer whose turn crashed settles its held check as unjudged", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50, unjudged: true });
		const first = made.review(A);
		await settle();
		made.answer("reviewer-1", "chk-1");
		await first;
		const held = made.review(A);
		await settle();
		made.fail("reviewer-1");
		await made.reconcile();
		expect(await held).toEqual({ unjudged: true, reason: "The Safety reviewer could not run: its last turn ended in an error, and neither its turn end nor its transcript said why." });
	});

	test("a real deny stays a deny", async () => {
		const { review, answer } = world({}, { unjudged: true });
		const pending = review(A);
		await settle();
		answer("reviewer-1", "chk-1", false, "No pushes to main.");
		expect(await pending).toEqual({ allow: false, reason: "No pushes to main." });
	});
});

describe("a reviewer that cannot run", () => {
	const UNAVAILABLE = "The Safety reviewer could not run: its last turn ended in an error, and neither its turn end nor its transcript said why.";

	const answeredOnce = async (made: ReturnType<typeof world>) => {
		const first = made.review(A);
		await settle();
		made.answer("reviewer-1", "chk-1");
		await first;
	};

	test("(a) a failed reviewer's held check is refused at once with the reason, and the reviewer is deleted", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50 });
		await answeredOnce(made);
		const held = made.review(A);
		await settle();
		made.fail("reviewer-1");
		await made.reconcile();
		await expect(held).rejects.toThrow(UNAVAILABLE);
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.reviewer.isReviewer("reviewer-1")).toBe(false);
	});

	test("(a) a program that exited in error is noticed by the next check, which goes to a fresh reviewer", async () => {
		const made = world({}, { maxReviews: 50 });
		await answeredOnce(made);
		made.fail("reviewer-1", { status: "exited", turnEnd: { kind: "exited", code: 1 } });
		const next = made.review(A);
		await settle();
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1", "reviewer-2"]);
		made.answer("reviewer-2", "chk-2");
		expect(await next).toEqual({ allow: true, reason: "ok" });
	});

	test("(b) after a failure the caller's next check starts a new reviewer, and gated starts one too", async () => {
		const made = world({}, { maxReviews: 50 });
		await answeredOnce(made);
		made.fail("reviewer-1");
		await made.reconcile();
		await made.reviewer.gated(made.tend, made.board, [A], running);
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1", "reviewer-2"]);
		const next = made.review(A);
		await settle();
		expect(made.prompts.at(-1)).toMatchObject({ id: "reviewer-2" });
		made.answer("reviewer-2", "chk-2");
		await next;
	});

	test("(c) a fresh reviewer that fails on its first turn makes the next start wait, doubling, and checks meanwhile are refused at once", async () => {
		const made = world();
		const first = made.review(A);
		await settle();
		made.fail("reviewer-1");
		await made.reconcile();
		await expect(first).rejects.toThrow(UNAVAILABLE);
		await expect(made.review(A)).rejects.toThrow(UNAVAILABLE);
		await made.reviewer.gated(made.tend, made.board, [A], running);
		expect(made.spawned).toHaveLength(1);
		made.advance(100);
		const second = made.review(A);
		await settle();
		expect(made.spawned).toHaveLength(2);
		made.fail("reviewer-2");
		await made.reconcile();
		await expect(second).rejects.toThrow(UNAVAILABLE);
		made.advance(100);
		await expect(made.review(A)).rejects.toThrow(UNAVAILABLE);
		made.advance(100);
		await made.reviewer.gated(made.tend, made.board, [A], running);
		expect(made.spawned).toHaveLength(3);
	});

	test("(c) the wait never grows past its cap", async () => {
		const made = world();
		for (const id of ["reviewer-1", "reviewer-2", "reviewer-3", "reviewer-4"]) {
			const pending = made.review(A);
			pending.catch(() => undefined);
			await settle();
			made.fail(id);
			await made.reconcile();
			made.advance(300);
		}
		const last = made.review(A);
		last.catch(() => undefined);
		await settle();
		expect(made.spawned).toHaveLength(5);
	});

	test("(d) another caller's reviewer and its held check are untouched", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000 });
		await made.reviewer.gated(made.tend, made.board, [A, B], running);
		const fromA = made.review(A);
		const fromB = made.review(B);
		fromA.catch(() => undefined);
		await settle();
		made.fail("reviewer-1");
		await made.reconcile();
		await expect(fromA).rejects.toThrow(UNAVAILABLE);
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.board.map((session) => session.id)).toEqual(["reviewer-2"]);
		made.answer("reviewer-2", "chk-2");
		expect(await fromB).toEqual({ allow: true, reason: "ok" });
	});

	test("(e) an alive but silent reviewer still ends at the deadline", async () => {
		const made = world();
		const pending = made.review(A);
		await settle();
		made.fail("reviewer-1", { status: "running" });
		await made.reconcile();
		expect(made.deleted).toEqual([]);
		made.advance(1_000);
		await expect(pending).rejects.toThrow("The Safety reviewer did not answer within 1 seconds.");
	});
});

describe("a retired reviewer is deleted, never archived", () => {
	test("(a) a reviewer whose caller is no longer gated and holds no check is deleted", async () => {
		const made = world();
		await made.reviewer.gated(made.tend, made.board, [A], running);
		await made.reviewer.gated(made.tend, made.board, [], running);
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.archived).toEqual([]);
	});

	test("(b) at its review limit the old reviewer is deleted after the new one spawns", async () => {
		const made = world({}, { maxReviews: 1 });
		const order: string[] = [];
		const { spawn, delete: remove } = made.sessions;
		made.sessions.spawn = async (input) => { const answered = await spawn(input); order.push(`spawn ${answered.id}`); return answered; };
		made.sessions.delete = async (id) => { order.push(`delete ${id}`); await remove(id); };
		const first = made.review(A, "a");
		await settle();
		made.answer("reviewer-1", "chk-1");
		await first;
		const second = made.review(A, "b");
		await settle();
		expect(order).toEqual(["spawn reviewer-1", "spawn reviewer-2", "delete reviewer-1"]);
		expect(made.archived).toEqual([]);
		made.answer("reviewer-2", "chk-2");
		await second;
	});

	test("(c) a failed reviewer is deleted", async () => {
		const made = world();
		await made.reviewer.gated(made.tend, made.board, [A], running);
		made.fail("reviewer-1");
		await made.reconcile();
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.archived).toEqual([]);
	});

	test("(d) a reviewer holding a check is not deleted until the check is answered", async () => {
		const made = world();
		await made.reviewer.gated(made.tend, made.board, [A], running);
		const owing = made.review(A);
		await settle();
		await made.reviewer.gated(made.tend, made.board, [], running);
		expect(made.deleted).toEqual([]);
		made.answer("reviewer-1", "chk-1");
		await owing;
		await made.reviewer.gated(made.tend, made.board, [], running);
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.archived).toEqual([]);
	});

	test("the first pass deletes Safety reviewers already archived, once, and leaves live ones and other stations' alone", async () => {
		const made = world({}, { board: [reviewerOn("reviewer-live", A)], peers: [peerOf("reviewer-old-1", true), peerOf("reviewer-live", false), peerOf("reviewer-elsewhere", true, "workers"), peerOf("reviewer-old-2", true)] });
		await made.reconcile();
		expect(made.asked).toEqual([REVIEWER_REF]);
		expect(made.deleted).toEqual(["reviewer-old-1", "reviewer-old-2"]);
		await made.reconcile();
		expect(made.asked).toHaveLength(1);
		expect(made.deleted).toEqual(["reviewer-old-1", "reviewer-old-2"]);
		expect(made.archived).toEqual([]);
	});

	test("when Safety cannot read its archived reviewers the sweep is skipped quietly and checks still run", async () => {
		const made = world({}, { peers: new Error("RefOutOfReach") });
		await made.reconcile();
		expect(made.deleted).toEqual([]);
		expect(made.reports).toEqual([]);
		const pending = made.review(A);
		await settle();
		made.answer("reviewer-1", "chk-1");
		expect(await pending).toEqual({ allow: true, reason: "ok" });
	});

	test("an archived reviewer that cannot be deleted is reported and the rest are still deleted", async () => {
		const made = world({ delete: async (id) => { if (id === "reviewer-old-1") throw new Error("gone"); } }, { peers: [peerOf("reviewer-old-1", true), peerOf("reviewer-old-2", true)] });
		await made.reconcile();
		expect(made.reports).toEqual(["The Safety reviewer reviewer-old-1 could not be deleted: gone"]);
	});
});

describe("Brian's standing words", () => {
	test("a fresh reviewer starts with them, and a check repeats them only when they changed", async () => {
		const standing = new Map([[A, "STANDING one"]]);
		const made = world({}, { maxReviews: 50, standing });
		await made.reviewer.gated(made.tend, made.board, [A], running);
		expect(made.spawned[0]!.prompt).toStartWith("PREAMBLE\n\nSTANDING one\n\n");
		made.answer("reviewer-1", "ready-" + A);
		const first = made.review(A);
		await settle();
		expect(made.prompts.at(-1)!.message).toStartWith("Check chk-1");
		made.answer("reviewer-1", "chk-1");
		await first;
		standing.set(A, "STANDING two");
		const second = made.review(A);
		await settle();
		expect(made.prompts.at(-1)!.message).toStartWith("STANDING two\n\nCheck chk-2");
		made.answer("reviewer-1", "chk-2");
		await second;
	});

	test("a revived reviewer is handed them only when they changed while it rested", async () => {
		const standing = new Map([[A, "STANDING one"]]);
		const made = world({}, { maxReviews: 50, standing });
		const first = made.review(A);
		await settle();
		expect(made.spawned[0]!.prompt).toStartWith("PREAMBLE\n\nSTANDING one\n\nCheck chk-1");
		made.answer("reviewer-1", "chk-1");
		await first;
		const rest = () => { const session = made.board.find((candidate) => candidate.id === "reviewer-1")!; session.alive = false; session.conversation = { status: "exited", revision: 0, turnEnd: { kind: "ended" } }; };
		rest();
		const second = made.review(A);
		await settle();
		expect(made.revived).toEqual(["reviewer-1"]);
		expect(made.prompts.at(-1)!.message).toStartWith("Check chk-2");
		made.answer("reviewer-1", "chk-2");
		await second;
		rest();
		standing.set(A, "STANDING two");
		const third = made.review(A);
		await settle();
		expect(made.prompts.at(-1)!.message).toStartWith("STANDING two\n\nCheck chk-3");
		made.answer("reviewer-1", "chk-3");
		await third;
	});

	test("a fresh reviewer started when the old one cannot be revived is handed them", async () => {
		const made = world({ revive: async () => { throw new Error("no recorded launch"); } }, { deadlineMs: 30 * 60_000, standing: new Map([[A, "STANDING one"]]) });
		const first = made.review(A);
		await settle();
		made.answer("reviewer-1", "chk-1");
		await first;
		const session = made.board.find((candidate) => candidate.id === "reviewer-1")!;
		session.alive = false;
		session.conversation = { status: "failed", revision: 0 };
		const next = made.review(A);
		await settle();
		expect(made.spawned[1]!.prompt).toStartWith("PREAMBLE\n\nSTANDING one\n\nCheck chk-2");
		made.answer("reviewer-2", "chk-2");
		await next;
	});

	test("a check still reaches the reviewer when they cannot be read", async () => {
		const made = world({}, {});
		const reviewer = createReviewer({ stationId: "safety", preamble: () => "PREAMBLE", unjudged: null, spawnRoute: () => null, ladderRefusal: () => null, blockedOf: async () => SPENT_BLOCK, clock: manualClock(0).clock, newCheckId: () => "chk-1", held: new Map(), maxReviews: 2, deadlineMs: 1_000, promptGraceMs: 300, restartWaitMs: 100, restartWaitMostMs: 300, settleMs: 50, outageAlertMs: MINUTE, standing: async () => { throw new Error("transcript gone"); }, onFresh: () => {}, report: (line) => { made.reports.push(line); } });
		const pending = reviewer.review(made.tend, made.board, callOf(A), "delta", null, [], [], null, new AbortController().signal);
		await settle();
		expect(made.spawned[0]!.prompt).toStartWith("PREAMBLE\n\nCheck chk-1");
		expect(made.reports.join("\n")).toContain("transcript gone");
		reviewer.verdict("reviewer-1", { check: "chk-1", allow: true, reason: "ok" }, made.board);
		await pending;
	});

	const staleAfter = (failures: number) => {
		let reads = 0;
		const made = world({}, {});
		const reviewer = createReviewer({ stationId: "safety", preamble: () => "PREAMBLE", unjudged: null, spawnRoute: () => null, ladderRefusal: () => null, blockedOf: async () => SPENT_BLOCK, clock: manualClock(0).clock, newCheckId: () => "chk-1", held: new Map(), maxReviews: 2, deadlineMs: 1_000, promptGraceMs: 300, restartWaitMs: 100, restartWaitMostMs: 300, settleMs: 50, outageAlertMs: MINUTE, standing: async () => {
			reads += 1;
			if (reads <= failures) throw Object.assign(new Error("The conversation timeline changed; refresh this view"), { code: "stale-content" });
			return "STANDING: yes, request him and Alan";
		}, onFresh: () => {}, report: (line) => { made.reports.push(line); } });
		return { made, reviewer, reads: () => reads };
	};

	test("a conversation that moved while it was read is read again, so the reviewer is briefed with his words", async () => {
		const { made, reviewer, reads } = staleAfter(1);
		const pending = reviewer.review(made.tend, made.board, callOf(A), "delta", null, [], [], null, new AbortController().signal);
		await settle();
		expect(reads()).toBe(2);
		expect(made.spawned[0]!.prompt).toStartWith("PREAMBLE\n\nSTANDING: yes, request him and Alan\n\nCheck chk-1");
		expect(made.reports).toEqual([]);
		reviewer.verdict("reviewer-1", { check: "chk-1", allow: true, reason: "ok" }, made.board);
		await pending;
	});

	test("a conversation that keeps moving is read three times, and the reviewer is told it could not be read", async () => {
		const { made, reviewer, reads } = staleAfter(3);
		const pending = reviewer.review(made.tend, made.board, callOf(A), "delta", null, [], [], null, new AbortController().signal);
		await settle();
		expect(reads()).toBe(3);
		expect(made.spawned[0]!.prompt).toContain("Safety couldn't read your conversation with Brian just now (it changed while reading)");
		expect(made.spawned[0]!.prompt).not.toContain("STANDING");
		reviewer.verdict("reviewer-1", { check: "chk-1", allow: true, reason: "ok" }, made.board);
		await pending;
	});
});

describe("a reviewer the daemon stopped is not a failure", () => {
	const stopped = (made: ReturnType<typeof world>, id: string, conversation: Glance) => {
		const session = made.board.find((candidate) => candidate.id === id)!;
		session.alive = false;
		session.conversation = { revision: 0, ...conversation };
	};

	for (const conversation of [{ status: "failed" }, { status: "exited", turnEnd: { kind: "interrupted", by: "tend" } as TurnEnd }, { status: "exited", turnEnd: { kind: "ended" } as TurnEnd }]) {
		test(`(a) a stopped reviewer reading ${conversation.status} is revived and asked the caller's next check, with nothing refused, deleted or waited on`, async () => {
			const made = world({}, { maxReviews: 50 });
			const first = made.review(A);
			await settle();
			made.answer("reviewer-1", "chk-1");
			await first;
			stopped(made, "reviewer-1", conversation);
			const next = made.review(A);
			await settle();
			expect(made.revived).toEqual(["reviewer-1"]);
			expect(made.prompts.at(-1)).toMatchObject({ id: "reviewer-1" });
			expect(made.prompts.at(-1)!.message).toContain("Check chk-2");
			expect(made.deleted).toEqual([]);
			expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1"]);
			made.answer("reviewer-1", "chk-2");
			expect(await next).toEqual({ allow: true, reason: "ok" });
			const third = made.review(A);
			await settle();
			made.answer("reviewer-1", "chk-3");
			await third;
		});
	}

	test("(b) a reviewer whose own turn ended in a model error is still refused at once and replaced", async () => {
		const made = world({}, { maxReviews: 50 });
		const first = made.review(A);
		await settle();
		made.answer("reviewer-1", "chk-1");
		await first;
		const held = made.review(A);
		await settle();
		made.fail("reviewer-1", { status: "failed", turnEnd: { kind: "ended" } });
		await made.reconcile();
		await expect(held).rejects.toThrow("The Safety reviewer could not run: its last turn ended in an error, and neither its turn end nor its transcript said why.");
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.revived).toEqual([]);
	});

	test("(c) a check held across a restart is re-sent to the revived reviewer without waiting for another check", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000 });
		const held = made.review(A);
		await settle();
		stopped(made, "reviewer-1", { status: "exited", turnEnd: { kind: "interrupted", by: "tend" } });
		await made.reconcile();
		expect(made.revived).toEqual(["reviewer-1"]);
		expect(made.prompts.at(-1)).toMatchObject({ id: "reviewer-1" });
		expect(made.prompts.at(-1)!.message).toContain("Check chk-1");
		await made.reconcile();
		expect(made.revived).toEqual(["reviewer-1"]);
		made.answer("reviewer-1", "chk-1");
		expect(await held).toEqual({ allow: true, reason: "ok" });
		expect(made.deleted).toEqual([]);
	});

	test("(c) when the stopped reviewer cannot be revived, a fresh one is started with the held checks and asked the next one", async () => {
		const made = world({ revive: async () => { throw new Error("no recorded launch"); } }, { deadlineMs: 30 * 60_000 });
		const held = made.review(A);
		await settle();
		stopped(made, "reviewer-1", { status: "failed" });
		const next = made.review(A, "git push origin feature");
		await settle();
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1", "reviewer-2"]);
		expect(made.spawned[1]!.prompt).toStartWith("PREAMBLE\n\nCheck chk-1");
		expect(made.prompts.at(-1)).toMatchObject({ id: "reviewer-2" });
		expect(made.prompts.at(-1)!.message).toContain("Check chk-2");
		expect(made.deleted).toEqual(["reviewer-1"]);
		made.answer("reviewer-2", "chk-1");
		made.answer("reviewer-2", "chk-2");
		expect(await held).toEqual({ allow: true, reason: "ok" });
		expect(await next).toEqual({ allow: true, reason: "ok" });
	});
});

describe("a woken reviewer back at rest before any pass saw it alive", () => {
	const wokenThenRested = async (made: ReturnType<typeof world>) => {
		const first = made.review(A);
		await settle();
		made.answer("reviewer-7", "chk-1");
		expect(await first).toEqual({ allow: true, reason: "ok" });
		made.board.find((session) => session.id === "reviewer-7")!.alive = false;
	};

	test("its next check revives it once and is delivered, so the check gets its verdict, not unavailable", async () => {
		const made = world({}, { maxReviews: 50, board: [reviewerOn("reviewer-7", A, false)] });
		await wokenThenRested(made);
		const next = made.review(A);
		await settle();
		expect(made.revived).toEqual(["reviewer-7", "reviewer-7"]);
		expect(made.prompts.at(-1)).toMatchObject({ id: "reviewer-7" });
		expect(made.prompts.at(-1)!.message).toContain("Check chk-2");
		made.answer("reviewer-7", "chk-2", false, "no");
		expect(await next).toEqual({ allow: false, reason: "no" });
		expect(made.spawned).toEqual([]);
	});

	test("two checks arriving together revive it once and both are delivered", async () => {
		const made = world({}, { maxReviews: 50, board: [reviewerOn("reviewer-7", A, false)] });
		await wokenThenRested(made);
		const one = made.review(A);
		const two = made.review(A, "git push origin feature");
		await settle();
		await settle();
		expect(made.revived).toEqual(["reviewer-7", "reviewer-7"]);
		const delivered = made.prompts.filter((prompt) => prompt.id === "reviewer-7").map((prompt) => prompt.message).join("\n");
		expect(delivered).toContain("Check chk-2");
		expect(delivered).toContain("Check chk-3");
		made.answer("reviewer-7", "chk-2");
		made.answer("reviewer-7", "chk-3");
		expect(await one).toEqual({ allow: true, reason: "ok" });
		expect(await two).toEqual({ allow: true, reason: "ok" });
	});

	test("when that revive fails, a fresh reviewer starts with the check", async () => {
		let revives = 0;
		const board = [reviewerOn("reviewer-7", A, false)];
		const made = world({
			revive: async (id) => {
				if (++revives > 1) throw new Error("no recorded launch");
				board.find((session) => session.id === id)!.alive = true;
			},
		}, { maxReviews: 50, board });
		await wokenThenRested(made);
		const next = made.review(A);
		await settle();
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1"]);
		expect(made.spawned[0]!.prompt).toContain("Check chk-2");
		expect(made.deleted).toEqual(["reviewer-7"]);
		made.answer("reviewer-1", "chk-2");
		expect(await next).toEqual({ allow: true, reason: "ok" });
	});
});

describe("a reviewer whose turn ends without a verdict", () => {
	const NO_VERDICT = "The Safety reviewer could not deliver a verdict: the reviewer gave no verdict twice, and so did a fresh one.";

	const silent = async (made: ReturnType<typeof world>, id: string) => {
		made.settled(id);
		await made.reconcile();
		made.advance(50);
		await made.reconcile();
		await settle();
	};
	const quietFor = async (made: ReturnType<typeof world>, id: string) => {
		await silent(made, id);
		await silent(made, id);
	};

	test("is asked once more in the same session to call its verdict, and that verdict answers the check", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50 });
		const pending = made.review(A);
		await settle();
		await silent(made, "reviewer-1");
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1"]);
		expect(made.deleted).toEqual([]);
		expect(made.prompts.at(-1)).toEqual({ id: "reviewer-1", message: "Call actions.safety.verdict for check chk-1 now, allow or deny with your reason." });
		made.answer("reviewer-1", "chk-1", false, "Not asked.");
		expect(await pending).toEqual({ allow: false, reason: "Not asked." });
	});

	test("a second silence after the follow-up goes to a fresh reviewer", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50 });
		const pending = made.review(A);
		await settle();
		await silent(made, "reviewer-1");
		await silent(made, "reviewer-1");
		expect(made.prompts.filter((entry) => entry.id === "reviewer-1" && entry.message.startsWith("Call actions.safety.verdict"))).toHaveLength(1);
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1", "reviewer-2"]);
		made.answer("reviewer-2", "chk-1");
		expect(await pending).toEqual({ allow: true, reason: "ok" });
	});

	test("its replacement is handed Brian's standing words before the checks it takes over", async () => {
		const standing = new Map([[A, "STANDING: rebase what the herald flags"]]);
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50, standing });
		const first = made.review(A, "a");
		await settle();
		made.answer("reviewer-1", "chk-1");
		await first;
		const held = made.review(A, "b");
		await settle();
		await quietFor(made, "reviewer-1");
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1", "reviewer-2"]);
		expect(made.spawned[1]!.prompt).toStartWith("PREAMBLE\n\nSTANDING: rebase what the herald flags\n\nCheck chk-2");
		expect(made.spawned[1]!.prompt).toContain("Check chk-2");
		made.answer("reviewer-2", "chk-2");
		await held;
	});

	test("(a) is deleted and replaced, and every check it held for that caller goes to the replacement", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50 });
		const first = made.review(A, "a");
		const second = made.review(A, "b");
		await settle();
		await quietFor(made, "reviewer-1");
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1", "reviewer-2"]);
		expect(made.spawned[1]!.refs).toEqual([REVIEWER_REF, reviewsRef(A)]);
		expect(made.spawned[1]!.prompt).toStartWith("PREAMBLE\n\nCheck chk-1");
		expect(made.spawned[1]!.prompt).toContain("Check chk-2");
		expect(() => made.answer("reviewer-1", "chk-1")).toThrow("Only the Safety reviewer answers checks.");
		made.answer("reviewer-2", "chk-1", true, "Read-only.");
		made.answer("reviewer-2", "chk-2", false, "Not asked.");
		expect(await first).toEqual({ allow: true, reason: "Read-only." });
		expect(await second).toEqual({ allow: false, reason: "Not asked." });
		expect(made.filed).toEqual([]);
	});

	test("(a) a turn that is still settling, or that the next look shows moved on, is not judged", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000 });
		const pending = made.review(A);
		await settle();
		made.settled("reviewer-1");
		await made.reconcile();
		await made.reconcile();
		made.settled("reviewer-1");
		made.advance(50);
		await made.reconcile();
		expect(made.deleted).toEqual([]);
		made.answer("reviewer-1", "chk-1");
		expect(await pending).toEqual({ allow: true, reason: "ok" });
	});

	test("(b) when the replacement also ends its turn without one, the checks are answered unavailable at once and Brian is told once", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50 });
		const held = made.review(A);
		held.catch(() => undefined);
		await settle();
		await quietFor(made, "reviewer-1");
		await quietFor(made, "reviewer-2");
		await expect(held).rejects.toThrow(NO_VERDICT);
		expect(made.deleted).toEqual(["reviewer-1", "reviewer-2"]);
		expect(made.filed).toHaveLength(1);
		expect(made.filed[0]!.title).toContain("Safety reviewer");
		expect(made.filed[0]!.happened).toContain("reviewer-1");
		expect(made.filed[0]!.happened).toContain("reviewer-2");
		made.advance(100);
		const again = made.review(A);
		again.catch(() => undefined);
		await settle();
		await quietFor(made, "reviewer-3");
		await quietFor(made, "reviewer-4");
		await expect(again).rejects.toThrow(NO_VERDICT);
		expect(made.filed).toHaveLength(1);
	});

	test("(b) a Tend that cannot take the report still refuses the checks at once", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50 });
		made.tend.reports = undefined as never;
		const held = made.review(A);
		held.catch(() => undefined);
		await settle();
		await quietFor(made, "reviewer-1");
		await quietFor(made, "reviewer-2");
		await expect(held).rejects.toThrow(NO_VERDICT);
		expect(made.deleted).toEqual(["reviewer-1", "reviewer-2"]);
		expect(made.reports.at(-2)).toStartWith("The Safety reviewer's failure for worker-a could not be reported:");
	});

	test("(c) a reviewer that answers its verdict is never replaced", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50 });
		const pending = made.review(A);
		await settle();
		made.answer("reviewer-1", "chk-1");
		await pending;
		await quietFor(made, "reviewer-1");
		const next = made.review(A);
		await settle();
		made.answer("reviewer-1", "chk-2");
		await next;
		await quietFor(made, "reviewer-1");
		expect(made.deleted).toEqual([]);
		expect(made.spawned).toHaveLength(1);
	});

	test("(d) a reviewer started ahead of checks first answers a ready check, and one that cannot is replaced before it gets a check", async () => {
		const made = world({}, { deadlineMs: 30 * 60_000, maxReviews: 50 });
		await made.reviewer.gated(made.tend, made.board, [A], running);
		expect(made.spawned[0]!.prompt).toContain('check: "ready-worker-a"');
		await quietFor(made, "reviewer-1");
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1", "reviewer-2"]);
		expect(made.spawned[1]!.prompt).toContain('check: "ready-worker-a"');
		made.answer("reviewer-2", "ready-worker-a", true, "Ready.");
		const pending = made.review(A);
		await settle();
		expect(made.prompts.map((prompt) => prompt.id)).toEqual(["reviewer-1", "reviewer-2"]);
		expect(made.prompts[0]!.message).toBe('Call actions.safety.verdict for check ready-worker-a now, allow or deny with your reason.');
		made.answer("reviewer-2", "chk-1");
		expect(await pending).toEqual({ allow: true, reason: "ok" });
		await quietFor(made, "reviewer-2");
		expect(made.deleted).toEqual(["reviewer-1"]);
	});

	test("(d) a reviewer that answers its ready check keeps it", async () => {
		const made = world({}, { maxReviews: 50 });
		await made.reviewer.gated(made.tend, made.board, [A], running);
		made.answer("reviewer-1", "ready-worker-a", true, "Ready.");
		await quietFor(made, "reviewer-1");
		await made.reviewer.gated(made.tend, made.board, [A], running);
		expect(made.spawned).toHaveLength(1);
		expect(made.deleted).toEqual([]);
	});
});

describe("an outage: Safety cannot ask its reviewer", () => {
	const NO_PRICE = "fireworks/global/deepseek-v4-1-flash reports no price per 1M input tokens; Safety allows only priced models up to $0.50.";
	const outage = () => {
		const broken = { on: true };
		const words: string[] = [];
		const w = world({
			prompt: async (input) => { words.push(input.message); return { turn: "started" }; },
			spawn: async (input) => {
				if (broken.on) throw new Error(NO_PRICE);
				words.push(input.conversation?.prompt ?? "");
				const id = `reviewer-${input.refs!.find((ref) => ref.kind === reviewsRef("").kind)!.id}`;
				w.board.push({ id, alive: true, refs: input.refs! });
				return { id };
			},
		}, { deadlineMs: 24 * 60 * MINUTE });
		const failCheck = async (caller = A) => {
			const pending = review(caller);
			pending.catch(() => undefined);
			await settle();
			w.advance(300);
			await expect(pending).rejects.toThrow(`The Safety reviewer could not be asked: ${NO_PRICE}`);
		};
		const review = (caller: string) => w.review(caller);
		const failFor = async (minutes: number) => {
			for (let minute = 0; minute < minutes; minute++) {
				await failCheck();
				w.advance(MINUTE - 300);
				await w.reconcile();
			}
		};
		const reviewOnce = async () => {
			broken.on = false;
			const pending = review(A);
			await settle();
			const check = /Check (chk-\d+)/.exec(words.at(-1) ?? "")![1]!;
			w.answer(`reviewer-${A}`, check);
			expect(await pending).toEqual({ allow: true, reason: "ok" });
			await w.reconcile();
		};
		return { ...w, broken, failCheck, failFor, reviewOnce };
	};

	test("checks failing for 16 minutes send the person one mail and file one report", async () => {
		const { mailed, filed, failFor, reports } = outage();
		await failFor(16);
		expect(mailed).toEqual([{ id: A, to: "user", body: `Safety cannot review checks: ${NO_PRICE} Since 1970-01-01T00:00:00.300Z, 16 checks were answered unavailable.` }]);
		expect(filed).toHaveLength(1);
		expect(filed[0]).toMatchObject({ title: "Safety cannot review checks", evidence: ["station safety", "Safety cannot review checks"] });
		expect(filed[0]!.happened).toContain(NO_PRICE);
		expect(reports).toEqual([]);
	});

	test("failures that go on for hours still send only that one mail and one report", async () => {
		const { mailed, filed, failFor } = outage();
		await failFor(180);
		expect(mailed).toHaveLength(1);
		expect(filed).toHaveLength(1);
	});

	test("a reviewed check after the alert sends one recovery mail, and the next outage alerts again", async () => {
		const { mailed, filed, failFor, reviewOnce, broken } = outage();
		await failFor(16);
		await reviewOnce();
		await reviewOnce();
		expect(mailed.map((mail) => mail.body)).toEqual([mailed[0]!.body, "Safety is reviewing again after 16 minutes."]);
		expect(mailed[0]!.body).toStartWith("Safety cannot review checks:");
		expect(mailed[1]).toMatchObject({ id: A, to: "user" });
		broken.on = true;
		await failFor(16);
		expect(mailed).toHaveLength(3);
		expect(mailed[2]!.body).toStartWith("Safety cannot review checks:");
		expect(filed).toHaveLength(2);
	});

	test("failures that clear within 15 minutes send nothing", async () => {
		const { mailed, filed, failFor, reviewOnce, advance, reconcile } = outage();
		await failFor(14);
		await reviewOnce();
		advance(60 * MINUTE);
		await reconcile();
		expect(mailed).toEqual([]);
		expect(filed).toEqual([]);
	});

	test("one failed check followed by a long quiet and then success sends nothing", async () => {
		const { mailed, filed, failCheck, reviewOnce, advance, reconcile } = outage();
		await failCheck();
		advance(30 * MINUTE);
		await reconcile();
		await reviewOnce();
		expect(mailed).toEqual([]);
		expect(filed).toEqual([]);
	});
});


describe("a reviewer whose turn failed keeps its error", () => {
	const BUDGET = piBudgetRefusal.transcript[0]!.item.parts[0]!.text;
	const failedWith = (text: string) => piBudgetRefusal.transcript.map((row, at) => at === 0 ? { item: { ...row.item, parts: [{ ...row.item.parts[0]!, text }] } } : row);

	const erring = () => {
		const errors = new Map<string, string>();
		const made = world({
			transcript: async ({ id }: { id: string }) => {
				if (!made.board.some((session) => session.id === id)) throw new Error(`The session "${id}" does not exist.`);
				return { items: errors.has(id) ? failedWith(errors.get(id)!) : [] };
			},
		} as Partial<ReviewerSessions>, { deadlineMs: 30 * MINUTE, maxReviews: 50 });
		const turnFails = async (id: string, text: string) => {
			errors.set(id, text);
			made.fail(id, piBudgetRefusal.glance as Glance);
			await made.reconcile();
		};
		return { ...made, turnFails };
	};

	test("a Tend that cannot read a reviewer's transcript says where it looked and opens no outage", async () => {
		const made = world({}, { deadlineMs: 30 * MINUTE });
		const first = made.review(A);
		first.catch(() => undefined);
		await settle();
		made.fail("reviewer-1", piBudgetRefusal.glance as Glance);
		await made.reconcile();
		await expect(first).rejects.toThrow("The Safety reviewer could not run: its last turn ended in an error, and neither its turn end nor its transcript said why.");
		made.advance(100);
		const next = made.review(B);
		await settle();
		expect(made.spawned).toHaveLength(2);
		made.answer("reviewer-2", "chk-2");
		await next;
		expect(made.reviewer.alert()).toBeNull();
	});

	test("a failed turn whose transcript holds no error says where it looked", async () => {
		const made = world({ transcript: async () => ({ items: piBudgetRefusal.transcript.slice(1) }) } as Partial<ReviewerSessions>, { deadlineMs: 30 * MINUTE });
		const first = made.review(A);
		first.catch(() => undefined);
		await settle();
		made.fail("reviewer-1", piBudgetRefusal.glance as Glance);
		await made.reconcile();
		await expect(first).rejects.toThrow("its last turn ended in an error, and neither its turn end nor its transcript said why.");
	});

	test("a reviewer retired right after its turn failed names the transcript's error as a plain failure, read before it is deleted, and opens no outage", async () => {
		const made = erring();
		const first = made.review(A);
		first.catch(() => undefined);
		await settle();
		await made.turnFails("reviewer-1", BUDGET);
		await expect(first).rejects.toThrow(`The Safety reviewer could not run: its last turn ended in an error: ${BUDGET}`);
		expect(made.deleted).toContain("reviewer-1");
		expect(made.reports).toContain(`The Safety reviewer reviewer-1 for worker-a could not run: its last turn ended in an error: ${BUDGET}`);
		expect(made.reviewer.alert()).toBeNull();
	});

	test("a long error is clipped", async () => {
		const made = erring();
		const long = `500 ${"x".repeat(400)}`;
		const first = made.review(A);
		first.catch(() => undefined);
		await settle();
		await made.turnFails("reviewer-1", long);
		await expect(first).rejects.toThrow(`The Safety reviewer could not run: its last turn ended in an error: ${clip(long, 300)}`);
	});

	test("an error from an earlier turn is not this turn's reason", async () => {
		const earlier = [...failedWith(BUDGET), { item: { role: "user", parts: [{ kind: "text", text: "Check chk-1" }] } }, ...piBudgetRefusal.transcript.slice(1)];
		const made = world({ transcript: async () => ({ items: earlier }) } as Partial<ReviewerSessions>, { deadlineMs: 30 * MINUTE });
		const first = made.review(A);
		first.catch(() => undefined);
		await settle();
		made.fail("reviewer-1", piBudgetRefusal.glance as Glance);
		await made.reconcile();
		await expect(first).rejects.toThrow("neither its turn end nor its transcript said why.");
		expect(made.reviewer.alert()).toBeNull();
	});

	test("a failed turn fails only that call: no alert, and another caller's check still spawns its reviewer", async () => {
		const made = erring();
		const first = made.review(A);
		first.catch(() => undefined);
		await settle();
		await made.turnFails("reviewer-1", `500 {"error":{"message":"Internal server error"}}`);
		await expect(first).rejects.toThrow(`The Safety reviewer could not run: its last turn ended in an error: 500 {"error":{"message":"Internal server error"}}`);
		const other = made.review(B);
		await settle();
		expect(made.spawned).toHaveLength(2);
		made.answer("reviewer-2", "chk-2");
		expect(await other).toEqual({ allow: true, reason: "ok" });
		await made.reviewer.flushOutage(made.tend);
		expect(made.mailed).toEqual([]);
		expect(made.reviewer.alert()).toBeNull();
	});

	test("health counts the verdicts of the last 10 minutes and keeps the time of the last one", async () => {
		const made = world({}, { deadlineMs: 30 * MINUTE });
		const pending = made.review(A);
		await settle();
		made.advance(MINUTE);
		made.answer("reviewer-1", "chk-1");
		await pending;
		expect(made.reviewer.health()).toEqual({ lastVerdictAt: new Date(MINUTE).toISOString(), answered: 1 });
		made.advance(10 * MINUTE + 1);
		expect(made.reviewer.health()).toEqual({ lastVerdictAt: new Date(MINUTE).toISOString(), answered: 0 });
	});
});

describe("where a fresh reviewer runs", () => {
	const FLASH = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" };

	test("it spawns on the spawn route's program, model and account", async () => {
		const made = world({}, { spawnRoute: { program: "pi", model: FLASH, account: "tend-prs" } });
		void made.review(A);
		await settle();
		expect(made.spawned.map(({ program, model, account }) => ({ program, model, account }))).toEqual([{ program: "pi", model: FLASH.modelId, account: "tend-prs" }]);
	});

	test("with no spawn route it names no program, and the station's agent policy picks", async () => {
		const made = world();
		void made.review(A);
		await settle();
		expect(made.spawned.map(({ program, model, account }) => ({ program, model, account }))).toEqual([{ program: undefined, model: undefined, account: undefined }]);
	});

	test("a ladder Safety refuses answers every check with its reason, asks no one, and gated starts no reviewer", async () => {
		const refusal = "Opus 5.5 on tend-prs has no price, and Safety runs only on priced models.";
		const made = world({}, { ladderRefusal: refusal });
		await expect(made.review(A)).rejects.toThrow(`Safety is unavailable: ${refusal}`);
		await made.reviewer.gated(made.tend, made.board, [A, B], running);
		expect(made.spawned).toEqual([]);
		expect(made.prompts).toEqual([]);
	});
});

describe("a reviewer the daemon holds because every step of its ladder is spent", () => {
	const HELD_UNTIL = "2026-11-14T00:00:00.000Z";
	const SPENT = `Safety is unavailable: every step of its ladder is spent until ${HELD_UNTIL}.`;
	const STANDING = `Safety is unavailable: ${SPENT_BLOCK.line}.`;
	const ALERT = `Safety, the namer and Fixers' comment triage are blocked: ${SPENT_BLOCK.line}. ${SPENT_BLOCK.remedy}`;
	const BACK = "Model key tend-prs answers again (down 00:00Z–00:00Z, 0 min). Safety is reviewing again; Fixers and Reviewers are resuming.";
	const C = "worker-c";
	const holding = () => world({}, { deadlineMs: 30 * MINUTE, maxReviews: 50, unjudged: true });
	const held = async (made: ReturnType<typeof world>, id: string, until: string | null = HELD_UNTIL) => {
		made.fail(id, { status: "idle", waitingForAgent: { until } });
		await made.reconcile();
	};
	const outageOpen = async (made: ReturnType<typeof world>) => {
		const first = made.review(A);
		first.catch(() => undefined);
		await settle();
		await held(made, "reviewer-1");
		return { first };
	};

	test("its owed checks are refused at once and never allowed, it is deleted, and the outage opens", async () => {
		const made = holding();
		const { first } = await outageOpen(made);
		await expect(first).rejects.toThrow(SPENT);
		expect(made.deleted).toEqual(["reviewer-1"]);
		expect(made.reviewer.alert()).toBe(ALERT);
	});

	test("held with no known time, it says only that every step is spent", async () => {
		const made = holding();
		const first = made.review(A);
		first.catch(() => undefined);
		await settle();
		await held(made, "reviewer-1", null);
		await expect(first).rejects.toThrow("Safety is unavailable: every step of its ladder is spent.");
	});

	test("a held reviewer that owes nothing is left alone", async () => {
		const made = holding();
		await made.reviewer.gated(made.tend, made.board, [A], running);
		made.answer("reviewer-1", "ready-worker-a", true, "Ready.");
		await held(made, "reviewer-1");
		expect(made.deleted).toEqual([]);
		expect(made.reviewer.alert()).toBeNull();
	});

	test("queued calls while every step is spent raise exactly one alert, on the board and once to each refused session", async () => {
		const made = holding();
		await outageOpen(made);
		for (const caller of [A, B, C, B, C]) await expect(made.review(caller)).rejects.toThrow(STANDING);
		await made.reconcile();
		await made.reviewer.flushOutage(made.tend);
		expect(made.mailed).toEqual([A, B, C].map((id) => ({ id, to: "user", body: ALERT })));
		expect(made.filed).toEqual([]);
	});

	test("no reviewer spawns while every step is spent, apart from one probe at a time", async () => {
		const made = holding();
		await outageOpen(made);
		await made.reviewer.gated(made.tend, made.board, [A, B, C], running);
		await expect(made.review(B)).rejects.toThrow(STANDING);
		expect(made.spawned).toHaveLength(1);
		made.advance(300);
		const probe = made.review(B);
		probe.catch(() => undefined);
		await settle();
		await expect(made.review(C)).rejects.toThrow(STANDING);
		await made.reviewer.gated(made.tend, made.board, [A, B, C], running);
		expect(made.spawned.map((entry) => entry.id)).toEqual(["reviewer-1", "reviewer-2"]);
		await held(made, "reviewer-2");
		await expect(probe).rejects.toThrow(SPENT);
		await expect(made.review(C)).rejects.toThrow(STANDING);
		expect(made.spawned).toHaveLength(2);
	});

	test("a probe that is answered clears the alert, and the next call gets a real verdict", async () => {
		const made = holding();
		await outageOpen(made);
		await made.reviewer.flushOutage(made.tend);
		made.advance(300);
		const probe = made.review(B);
		await settle();
		made.answer("reviewer-2", "chk-2");
		expect(await probe).toEqual({ allow: true, reason: "ok" });
		await made.reviewer.flushOutage(made.tend);
		expect(made.reviewer.alert()).toBeNull();
		expect(made.mailed.map((mail) => [mail.id, mail.body])).toEqual([[A, ALERT], [A, BACK]]);
		const next = made.review(C);
		await settle();
		made.answer("reviewer-3", "chk-3", false, "Brian asked for a branch.");
		expect(await next).toEqual({ allow: false, reason: "Brian asked for a branch." });
	});
});

describe("a reviewer riding the safety ladder", () => {
	const FLASH = { provider: "litellm", modelId: "fireworks/global/deepseek-v4-1-flash" };
	const RUNGS: readonly AgentChoice[] = [{ program: "pi", account: "tend-prs", model: FLASH }, { program: "pi", account: "tend-backup", model: FLASH }];
	const DEVBOX_BUDGET: UsageLimit = { window: BUDGET_WINDOW, exhausted: true, detail: "Pi's budget limit is reached.", reason: "Budget has been exceeded" };
	const RESETS = "2026-11-14T00:00:00.000Z";

	const riding = () => {
		const kit = conversationTestKit({ ladder: { name: "safety", rungs: RUNGS } });
		const spawns: Parameters<typeof kit.sessions.spawn>[0][] = [];
		const mailed: { id: string; body: string }[] = [];
		const reports: string[] = [];
		const sessions: ReviewerSessions = {
			...kit.sessions,
			spawn: async (input) => {
				const asked = input as Parameters<typeof kit.sessions.spawn>[0];
				spawns.push(asked);
				return kit.sessions.spawn(asked);
			},
			peers: async () => ({ sessions: [] }),
			send: async (input) => { mailed.push({ id: input.id, body: input.body }); return { delivery: input.delivery }; },
		};
		const tend: ReviewerTend = { sessions, reports: { file: async (input) => ({ machine: "local", number: 1, title: input.title, joined: 0 }) } };
		let checks = 0;
		const reviewer = createReviewer({
			stationId: "safety", preamble: () => "PREAMBLE", clock: manualClock(0).clock, newCheckId: () => `chk-${String(++checks)}`, held: new Map(), maxReviews: 50, deadlineMs: 30 * MINUTE,
			promptGraceMs: 300, restartWaitMs: 100, restartWaitMostMs: 300, settleMs: 50, outageAlertMs: 15 * MINUTE, standing: async () => "", onFresh: () => {}, report: (line) => { reports.push(line); },
			unjudged: (reason) => ({ unjudged: true, reason }),
			spawnRoute: () => ({ program: "pi", model: FLASH, account: null }),
			ladderRefusal: () => null,
			blockedOf: async () => blockedBy(await kit.stations.ladder({ stationId: "safety" })),
		});
		const review = (caller: string) => reviewer.review(tend, kit.props(), callOf(caller), "delta", null, [], [], null, running);
		const reconcile = () => reviewer.reconcile(tend, kit.props());
		const answer = (id: string, check: string) => { reviewer.verdict(id, { check, allow: true, reason: "ok" }, kit.props()); };
		return { kit, spawns, mailed, reports, tend, reviewer, review, reconcile, answer };
	};

	test("the devbox's 422 over budget on tend-prs moves the reviewer to tend-backup, which replays the check and its verdict answers it", async () => {
		const made = riding();
		const pending = made.review(A);
		await settle();
		const id = made.kit.conversations[0]!.id;
		expect(made.spawns[0]!.conversation).toMatchObject({ program: "pi", model: FLASH });
		expect(made.spawns[0]!.conversation).not.toHaveProperty("account");
		expect(made.kit.ladder.rungOf(id)).toEqual(RUNGS[0]!);
		made.kit.limit(id, DEVBOX_BUDGET);
		await made.reconcile();
		expect(made.kit.ladder.rungOf(id)).toEqual(RUNGS[1]!);
		expect(made.kit.get(id).prompts.at(-1)!.message).toContain("Check chk-1");
		made.answer(id, "chk-1");
		expect(await pending).toEqual({ allow: true, reason: "ok" });
		expect(made.kit.conversations).toHaveLength(1);
		expect(made.reviewer.alert()).toBeNull();
	});

	test("with every rung spent the check is refused, never allowed, and the alert names each spent key", async () => {
		const made = riding();
		made.kit.ladder.mark({ program: "pi", account: "tend-backup", window: BUDGET_WINDOW, until: RESETS, reason: "Budget has been exceeded" });
		const pending = made.review(A);
		pending.catch(() => undefined);
		await settle();
		const id = made.kit.conversations[0]!.id;
		made.kit.limit(id, DEVBOX_BUDGET);
		expect(made.kit.get(id).glance.waitingForAgent).toEqual({ until: RESETS });
		await made.reconcile();
		await expect(pending).rejects.toThrow(`Safety is unavailable: every step of its ladder is spent until ${RESETS}.`);
		const line = "pi tend-prs: budget (Budget has been exceeded); pi tend-backup: budget (Budget has been exceeded) until 00:00Z";
		expect(made.reviewer.alert()).toBe(`Safety, the namer and Fixers' comment triage are blocked: ${line}. Raise or reset the budget.`);
		await made.reviewer.flushOutage(made.tend);
		expect(made.mailed).toEqual([{ id: A, body: made.reviewer.alert()! }]);
		await expect(made.review(B)).rejects.toThrow(`Safety is unavailable: ${line}.`);
		expect(made.kit.props()).toEqual([]);
	});
});
