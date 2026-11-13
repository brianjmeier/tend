
import { describe, expect, test } from "bun:test";

import { requestTestKit } from "tend/testing";

import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ADOPT_TRIES, createPrBabysitting, NO_HANDBACK, reasonsBySession, registerBabysitter, type Advance, type Babysitter, type Handoff, type HandbackWords } from "./babysit";
import type { HandedClone } from "./clone-transfer";
import { repositoriesOf } from "./managed-repositories";
import { createWorkerRoster } from "./worker-roster";
import { legacyQueue, type LegacyQueue } from "./legacy-requests";
import type { RequestPass } from "./request-pass";

type Session = { id: string; alive: boolean; conversation?: { status: string } };
const CLONE: HandedClone = { namespace: "workers", slot: "w1", cwd: "/clones/w1", repository: "example-org/tend", branch: "main" };
const idle = (id: string): Session => ({ id, alive: true, conversation: { status: "idle" } });
const busy = (id: string): Session => ({ id, alive: true, conversation: { status: "streaming" } });
const dead = (id: string): Session => ({ id, alive: false });

const world = () => {
	const kit = requestTestKit({ stations: ["workers", "fixers", "elsewhere"] });
	const pass = (stationId: string): RequestPass => ({
		tend: { requests: kit.handle(stationId) },
		ctx: { id: stationId, ...kit.props(stationId) },
	});
	const seen = (stationId: "workers" | "fixers") => {
		const props = kit.props(stationId);
		return [...(stationId === "fixers" ? props.requests : []), ...props.asked.filter((request) => stationId !== "fixers" || !props.requests.some((waiting) => waiting.id === request.id))]
			.filter((request) => request.to === "fixers" && request.kind === "babysit");
	};
	const inbox = (stationId: "workers" | "fixers" = "workers") => ({
		pending: (_kind: "babysit") => seen(stationId).filter((request) => request.outcome.state === "pending"),
		status: (pr: number) => seen(stationId).find((request) => (request.input as Handoff).pr === pr) ?? null,
	});
	const failures = new Map<string, number>();
	const during = <T>(stationId: string, run: (babysitting: ReturnType<typeof createPrBabysitting>, pass: RequestPass) => Promise<T>): Promise<T> =>
		run(createPrBabysitting("fixers", failures), pass(stationId));
	const spoken: string[] = [];
	const watched: Handoff[] = [];
	const watchedUnder: string[] = [];
	let watchFails = false;
	let compactRefusal: string | null = null;
	const verbs = (stationId: string): Omit<Advance, "pass" | "sessions" | "stationId" | "destination"> => ({
		compact: async (id) => {
			if (compactRefusal !== null) throw new Error(compactRefusal);
			spoken.push(`${stationId} compacts ${id}`);
		},
		move: async (id) => { spoken.push(`${stationId} moves ${id}`); },
		revive: async (id) => { spoken.push(`${stationId} revives ${id}`); },
		watch: async (item, requestId) => {
			if (watchFails) throw new Error("the roster would not take it");
			watchedUnder.push(requestId);
			spoken.push(`${stationId} watches #${item.pr} from ${item.sessionId}`);
			watched.push(item);
		},
	});
	const babysitter = (sessionId: string): Babysitter => ({ sessionId, slot: "w1", checkout: "/clones/w1", clones: [CLONE] });
	return {
		kit,
		babysitter,
		standing: () => kit.standing.map((request) => [request.kind, (request.input as Handoff).pr, request.outcome.state]),
		inbox,
		during,
		spoken,
		watched,
		watchedUnder,
		failWatch: (fails: boolean) => { watchFails = fails; },
		refuseCompact: (refusal: string | null) => { compactRefusal = refusal; },
		withdraw: (stationId: "workers" | "fixers", sessionId: string) => during(stationId, (babysitting, pass) => babysitting.withdraw(pass, sessionId)),
		ask: (source: "workers" | "fixers", pr: number, sessionId: string, prepare = async () => babysitter(sessionId), words: HandbackWords = NO_HANDBACK) =>
			during(source, (babysitting, pass) => babysitting.request({ pass, pr, sessionId, source, words, prepare })),
		workersTick: (sessions: Session[], legacy?: LegacyQueue) => during("workers", (babysitting, pass) => babysitting.advance({ ...verbs("workers"), pass, sessions, stationId: "workers", destination: "fixers", ...(legacy === undefined ? {} : { legacy }) })),
		prsTick: (sessions: Session[], legacy?: LegacyQueue) => during("fixers", (babysitting, pass) => babysitting.advance({ ...verbs("fixers"), pass, sessions, stationId: "fixers", destination: "fixers", ...(legacy === undefined ? {} : { legacy }) })),
	};
};

describe("a Worker hands its session to PRs", () => {
	test("the ask is accepted and stands for PRs as a babysit request from Workers", async () => {
		const w = world();
		const answer = await w.ask("workers", 42, "s-fix");
		expect(answer).toEqual({ pr: 42, sessionId: "s-fix", status: "accepted", message: "Handoff saved. End your turn so Tend can compact this session and start watching; do not launch another worker or polling loop." });
		expect(w.inbox().pending("babysit")).toHaveLength(1);
		expect(w.inbox().pending("babysit")[0]).toMatchObject({ from: { kind: "station", stationId: "workers" }, to: "fixers", input: { pr: 42, sessionId: "s-fix", slot: "w1", checkout: "/clones/w1", clones: [CLONE], source: "workers" } });
	});

	test("Workers' tick compacts and moves the idle session; PRs' tick binds the watch once it has arrived, and the request is settled", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");

		await w.prsTick([]);
		expect(w.spoken).toEqual([]);

		await w.workersTick([idle("s-fix")]);
		expect(w.spoken).toEqual(["workers compacts s-fix", "workers moves s-fix"]);
		expect(w.inbox().pending("babysit")).toHaveLength(1);

		await w.workersTick([]);
		await w.prsTick([idle("s-fix")]);
		expect(w.spoken.slice(2)).toEqual(["fixers watches #42 from s-fix"]);
		expect(w.watched[0]).toMatchObject({ pr: 42, sessionId: "s-fix", checkout: "/clones/w1" });
		expect(w.inbox().status(42)?.outcome).toMatchObject({ state: "settled", result: { sessionId: "s-fix" } });
		expect(w.standing()).toEqual([["babysit", 42, "settled"], ["babysitting", 42, "pending"]]);

		await w.prsTick([idle("s-fix")]);
		expect(w.spoken).toHaveLength(3);

		await w.workersTick([]);
		expect(w.standing()).toEqual([["babysitting", 42, "pending"]]);
		await w.prsTick([idle("s-fix")]);
		expect(w.standing()).toEqual([["babysitting", 42, "pending"]]);

		await w.prsTick([]);
		expect(w.standing()).toEqual([["babysitting", 42, "settled"]]);
		await w.prsTick([]);
		expect(w.standing()).toEqual([]);
	});

	test("a Worker's summary and body ride the handoff, and PRs watches it under the handoff's own request", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix", undefined, { summary: "Split the loop.", body: "## What" });
		const [request] = w.inbox().pending("babysit");
		await w.workersTick([idle("s-fix")]);
		await w.prsTick([idle("s-fix")]);
		expect(w.watched[0]).toMatchObject({ pr: 42, summary: "Split the loop.", body: "## What" });
		expect(w.watchedUnder).toEqual([request!.id]);
	});

	test("a worker born in PRs is compacted and watched in place, without a move", async () => {
		const w = world();
		await w.ask("fixers", 7, "s-own");
		await w.prsTick([idle("s-own")]);
		expect(w.spoken).toEqual(["fixers compacts s-own", "fixers watches #7 from s-own"]);
		expect(w.inbox("fixers").pending("babysit")).toEqual([]);
		await w.prsTick([idle("s-own")]);
		expect(w.standing()).toEqual([["babysitting", 7, "pending"]]);
	});

	test("a busy session waits for its turn to end; a dead one is revived first", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		await w.workersTick([busy("s-fix")]);
		expect(w.spoken).toEqual([]);
		expect(await w.workersTick([busy("s-fix")])).toEqual([{ pr: 42, error: "its turn has not ended" }]);
		await w.workersTick([dead("s-fix")]);
		expect(w.spoken).toEqual(["workers revives s-fix"]);
		await w.workersTick([idle("s-fix")]);
		expect(w.spoken.slice(1)).toEqual(["workers compacts s-fix", "workers moves s-fix"]);
	});

	test("a reported handoff failure is handed back keyed by the session that is waiting, and a pr nobody holds is dropped", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		const asks = w.kit.props("workers").asked;
		expect(reasonsBySession([{ pr: 42, error: "its turn has not ended" }, { pr: 99, error: "nothing holds this" }], asks)).toEqual(new Map([["s-fix", "waiting for Fixers: its turn has not ended"]]));
	});

	test("a watch that fails is reported and tried again next tick; the request stays pending until it binds", async () => {
		const w = world();
		await w.ask("fixers", 7, "s-own");
		w.failWatch(true);
		expect(await w.prsTick([idle("s-own")])).toEqual([{ pr: 7, error: "the roster would not take it" }]);
		expect(w.inbox("fixers").pending("babysit")).toHaveLength(1);
		w.failWatch(false);
		expect(await w.prsTick([idle("s-own")])).toEqual([]);
		expect(w.watched.map((item) => item.pr)).toEqual([7]);
	});

	test("a watch that keeps failing is refused with its reason within a bounded number of passes, and nothing stays pending", async () => {
		const w = world();
		await w.ask("fixers", 7, "s-own");
		w.failWatch(true);
		for (let pass = 0; pass < ADOPT_TRIES; pass += 1) await w.prsTick([idle("s-own")]);
		expect(w.inbox("fixers").pending("babysit")).toEqual([]);
		expect(w.inbox("fixers").status(7)?.outcome).toMatchObject({ state: "refused", refusal: expect.stringContaining("the roster would not take it") });
		await w.prsTick([idle("s-own")]);
		expect(w.watched).toEqual([]);
	});

	test("a handoff body that is only an unexpanded shell command is refused at intake, and nothing is opened", async () => {
		const w = world();
		await expect(w.ask("workers", 42, "s-fix", undefined, { summary: null, body: "$(cat /tmp/x.md)" })).rejects.toThrow("pass the file's contents, not a shell command; tool arguments are not run through a shell.");
		expect(w.inbox().pending("babysit")).toEqual([]);
		await w.ask("workers", 42, "s-fix", undefined, { summary: null, body: "use `$(pwd)` here\nmore of the description." });
		expect(w.inbox().pending("babysit")).toHaveLength(1);
	});

	test("a pending handoff already holding a shell-command body is refused on the next pass, and nothing is watched", async () => {
		const w = world();
		const input: Handoff = { ...w.babysitter("s-fix"), pr: 42, source: "workers", summary: null, body: "$(cat /tmp/pr-A-body.md)" };
		await w.kit.handle("workers").open({ to: "fixers", kind: "babysit", input });
		await w.prsTick([idle("s-fix")]);
		expect(w.inbox().status(42)?.outcome).toMatchObject({ state: "refused", refusal: expect.stringContaining("tool arguments are not run through a shell") });
		expect(w.watched).toEqual([]);
	});

	test("a compaction pi refuses does not hold the handoff: the session moves and is watched uncompacted, and the refusal is reported", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		w.refuseCompact("pi refused the compact: Nothing to compact (session too small).");
		expect(await w.workersTick([idle("s-fix")])).toEqual([{ pr: 42, error: "The session goes on uncompacted: pi refused the compact: Nothing to compact (session too small)." }]);
		expect(w.spoken).toEqual(["workers moves s-fix"]);
		expect(await w.prsTick([idle("s-fix")])).toEqual([]);
		expect(w.spoken.slice(1)).toEqual(["fixers watches #42 from s-fix"]);
		expect(w.inbox().pending("babysit")).toEqual([]);

		await w.ask("fixers", 7, "s-own");
		expect(await w.prsTick([idle("s-own")])).toEqual([{ pr: 7, error: "The session goes on uncompacted: pi refused the compact: Nothing to compact (session too small)." }]);
		expect(w.spoken.slice(2)).toEqual(["fixers watches #7 from s-own"]);
	});

	test("a PR keeps one babysitter and a session keeps one PR; asking again answers what stands", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		await expect(w.ask("workers", 42, "s-other")).rejects.toThrow("This PR already has another babysitting session.");
		await expect(w.ask("workers", 43, "s-fix")).rejects.toThrow("This session already babysits another PR.");
		expect((await w.ask("workers", 42, "s-fix")).status).toBe("accepted");

		await w.workersTick([idle("s-fix")]);
		await w.prsTick([idle("s-fix")]);
		await w.workersTick([]);
		expect(await w.ask("fixers", 42, "s-fix")).toMatchObject({ status: "watching", message: "This session is already babysitting the PR." });
		await expect(w.ask("workers", 42, "s-other")).rejects.toThrow("This PR already has another babysitting session.");
		await expect(w.ask("fixers", 43, "s-fix")).rejects.toThrow("This session already babysits another PR.");
	});

	test("an ask that lands while another prepares wins, and the other is told who holds the PR — never that it was accepted", async () => {
		const w = world();
		let release = () => {};
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const slow = w.ask("workers", 42, "s-fix", async () => { await gate; return w.babysitter("s-fix"); });
		expect((await w.ask("workers", 42, "s-other")).status).toBe("accepted");
		release();
		await expect(slow).rejects.toThrow("This PR already has another babysitting session.");
		expect(w.inbox().pending("babysit").map((request) => (request.input as Handoff).sessionId)).toEqual(["s-other"]);
	});

	test("two asks whose checks both pass before either opens: the daemon keeps the first, and the second is told who holds the PR", async () => {
		const w = world();
		let release = () => {};
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const first = w.ask("workers", 42, "s-fix", async () => { await gate; return w.babysitter("s-fix"); });
		const second = w.ask("workers", 42, "s-other", async () => { await gate; return w.babysitter("s-other"); });
		release();
		const outcomes = await Promise.allSettled([first, second]);
		expect(outcomes.map((outcome) => outcome.status)).toEqual(["fulfilled", "rejected"]);
		expect((outcomes[1] as PromiseRejectedResult).reason.message).toBe("This PR already has another babysitting session.");
		await w.prsTick([]);
		expect(w.inbox().pending("babysit").map((request) => (request.input as Handoff).sessionId)).toEqual(["s-fix"]);
		expect(await w.workersTick([])).toEqual([{ pr: 42, error: "PR #42 already has another babysitting session." }]);
		expect(w.standing()).toEqual([["babysit", 42, "pending"]]);
	});

	test("nothing piles up: more PRs than a sender may hold are handed over, watched and let go, and no request is left standing", async () => {
		const w = world();
		for (let pr = 1; pr <= 300; pr += 1) {
			const session = `s-${pr}`;
			await w.ask("workers", pr, session);
			await w.workersTick([idle(session)]);
			await w.prsTick([idle(session)]);
			await w.workersTick([]);
			await w.prsTick([]);
		}
		await w.prsTick([]);
		expect(w.standing()).toEqual([]);
		expect(w.watched).toHaveLength(300);
	});

	test("the old on-disk queue is carried over once: a handoff still waiting goes on, a settled one whose session PRs holds is a standing watch, the rest were spent", async () => {
		const w = world();
		const root = mkdtempSync(join(tmpdir(), "tend-old-babysit-"));
		mkdirSync(join(root, "fixers"), { recursive: true });
		const file = (pr: number, from: string, outcome: object) => writeFileSync(join(root, "fixers", `babysit-${pr}.json`), JSON.stringify({
			id: `babysit-${pr}`, kind: "babysit", from, to: "fixers", openedAt: "2026-09-20T10:00:00.000Z", outcome,
			input: { sessionId: `s-${pr}`, slot: `w${pr}`, checkout: `/clones/w${pr}`, checkoutOwner: "workers", pr, source: from },
		}));
		file(5, "workers", { state: "pending" });
		file(6, "workers", { state: "settled", result: { sessionId: "s-6" }, at: "2026-09-20T10:05:00.000Z" });
		file(7, "workers", { state: "settled", result: { sessionId: "s-7" }, at: "2026-09-20T10:05:00.000Z" });
		const legacy = legacyQueue("fixers", root);

		await w.workersTick([], legacy);
		expect(w.standing()).toEqual([["babysit", 5, "pending"]]);
		expect(existsSync(join(root, "fixers", "babysit-5.json"))).toBe(false);
		await w.prsTick([idle("s-6")], legacy);
		expect(w.standing()).toEqual([["babysit", 5, "pending"], ["babysitting", 6, "pending"]]);
		expect(legacyQueue("fixers", root).list()).toEqual([]);
		await expect(w.ask("fixers", 60, "s-6")).rejects.toThrow("This session already babysits another PR.");
		await w.workersTick([idle("s-5")], legacy);
		expect(w.spoken).toEqual(["workers compacts s-5", "workers moves s-5"]);
	});

	test("a handoff the person refuses is reported once and forgotten", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		await w.kit.person().settle({ id: w.inbox().status(42)!.id, refusal: "Not this one." });
		expect(await w.workersTick([idle("s-fix")])).toEqual([{ pr: 42, error: "Not this one." }]);
		expect(w.spoken).toEqual([]);
		expect(await w.workersTick([idle("s-fix")])).toEqual([]);
		expect(w.standing()).toEqual([]);
	});

	test("the ask is refused before anything is prepared: a bad PR number, or a preparation that names another session", async () => {
		const w = world();
		await expect(w.ask("workers", 0, "s-fix")).rejects.toThrow("Supply a positive PR number.");
		await expect(w.ask("workers", 42, "s-fix", async () => ({ sessionId: "s-other", slot: "w2", checkout: "/clones/w2", clones: [] }))).rejects.toThrow("The babysitter must be the calling session.");
		expect(w.inbox().pending("babysit")).toEqual([]);
	});

	test("a session archived before it moves lets go of its PR: the owner withdraws the handoff, PRs refuses it, Workers says so once, and the PR is free again", async () => {
		const w = world();
		await w.ask("workers", 42, "s-gone");
		await w.withdraw("workers", "s-gone");
		await w.prsTick([]);
		expect(w.inbox().pending("babysit")).toEqual([]);
		expect(await w.workersTick([])).toEqual([{ pr: 42, error: "The session left before it was handed over." }]);
		expect(await w.workersTick([])).toEqual([]);
		expect(w.standing()).toEqual([]);
		expect((await w.ask("workers", 42, "s-new")).status).toBe("accepted");
		expect(w.spoken).toEqual([]);
	});

	test("a session archived after it moved and before PRs took it lets go of its PR too", async () => {
		const w = world();
		await w.ask("workers", 42, "s-gone");
		await w.workersTick([idle("s-gone")]);
		expect(w.spoken).toEqual(["workers compacts s-gone", "workers moves s-gone"]);
		await w.withdraw("workers", "s-gone");
		await w.prsTick([]);
		await w.workersTick([]);
		expect(w.standing()).toEqual([]);
		expect(w.watched).toEqual([]);
		expect((await w.ask("workers", 42, "s-new")).status).toBe("accepted");
	});

	test("a PRs-born session that leaves PRs' board before it is watched lets go of its PR, hook or no hook", async () => {
		const w = world();
		await w.ask("fixers", 7, "s-own");
		expect(await w.prsTick([])).toEqual([]);
		expect(w.standing()).toEqual([["babysit", 7, "refused"]]);
		expect(await w.prsTick([])).toEqual([{ pr: 7, error: "The session left before it was handed over." }]);
		expect(w.standing()).toEqual([]);

		await w.ask("fixers", 8, "s-own2");
		await w.withdraw("fixers", "s-own2");
		expect(w.standing()).toEqual([["babysit", 8, "refused"]]);
		expect(w.spoken).toEqual([]);
	});

	test("the stamp decides, never the input: a handoff or a watch another sender opens adopts nothing, holds no PR, and is refused", async () => {
		const w = world();
		const elsewhere = w.kit.handle("elsewhere");
		await elsewhere.open({ to: "fixers", kind: "babysit", input: { pr: 7, sessionId: "s-prs", slot: "x", checkout: "/anything", source: "fixers" } });
		await w.kit.person().open({ to: "fixers", kind: "babysit", input: { pr: 8, sessionId: "s-prs2", slot: "x", checkout: "/anything", source: "workers" } });
		await elsewhere.open({ to: "fixers", kind: "babysitting", input: { pr: 9, sessionId: "s-x", slot: "x", checkout: "/anything", source: "fixers" } });

		expect((await w.ask("workers", 9, "s-fix")).status).toBe("accepted");
		await elsewhere.open({ to: "fixers", kind: "babysit-withdrawn", input: { handoff: w.inbox().status(9)!.id } });

		expect(await w.prsTick([idle("s-prs"), idle("s-prs2"), idle("s-x")])).toEqual([]);
		expect(w.spoken).toEqual([]);
		expect(w.watched).toEqual([]);
		expect(w.kit.props("elsewhere").asked.map((request) => [request.kind, request.outcome])).toEqual([
			["babysit", { state: "refused", refusal: "A babysit handoff is opened by the station its session leaves (fixers), not by its sender.", at: expect.any(String), by: { kind: "station", stationId: "fixers" } }],
			["babysitting", { state: "refused", refusal: "A babysitting watch is opened by Fixers itself.", at: expect.any(String), by: { kind: "station", stationId: "fixers" } }],
			["babysit-withdrawn", { state: "settled", result: { withdrawn: false }, at: expect.any(String), by: { kind: "station", stationId: "fixers" } }],
		]);
		expect(w.kit.standing.find((request) => request.from.kind === "user")?.outcome).toMatchObject({ state: "refused", refusal: "A babysit handoff is opened by the station its session leaves (workers), not by its sender." });
		expect(w.inbox().status(9)?.outcome).toEqual({ state: "pending" });
	});

	test("no key a stranger takes first blocks a PR: squatted ids that will not decode are refused, and the handoff and its watch go through", async () => {
		const w = world();
		const elsewhere = w.kit.handle("elsewhere");
		await elsewhere.open({ to: "fixers", kind: "babysit", id: "babysit-9", input: { junk: true } });
		await elsewhere.open({ to: "fixers", kind: "babysitting", id: "babysitting-9", input: { junk: true } });
		expect((await w.ask("workers", 9, "s-fix")).status).toBe("accepted");
		await w.workersTick([idle("s-fix")]);
		await w.prsTick([idle("s-fix")]);
		expect(w.watched.map((item) => item.pr)).toEqual([9]);
		expect(w.kit.props("elsewhere").asked.map((request) => [request.id, request.outcome.state, request.outcome.state === "refused" ? request.outcome.refusal : null])).toEqual([
			["babysit-9", "refused", "Fixers cannot read this babysit request."],
			["babysitting-9", "refused", "Fixers cannot read this babysitting request."],
		]);
		await w.workersTick([]);
		expect(w.standing().filter((row) => row[1] === 9)).toEqual([["babysitting", 9, "pending"]]);
	});

	test("a request opened by one pass is worked by the next, from what the daemon holds: the handoff survives a restart", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		const spoken: string[] = [];
		await w.during("workers", (later, pass) => later.advance({
			pass, stationId: "workers", destination: "fixers", sessions: [idle("s-fix")],
			compact: async (id) => { spoken.push(`compacts ${id}`); }, move: async (id) => { spoken.push(`moves ${id}`); },
			revive: async () => {}, watch: async () => {},
		}));
		expect(spoken).toEqual(["compacts s-fix", "moves s-fix"]);
	});
});

describe("PRs takes the handed-over session in (ADR 2026-10-01, one owner per clone)", () => {
	test("the babysitter's record owns the Worker's clone where it lives; a session that brought no clone works in its checkout; a handoff from before clones were carried brings none", async () => {
		const roster = createWorkerRoster({ root: mkdtempSync(join(tmpdir(), "tend-babysitter-")), catalog: repositoriesOf(["example-org/tend"]), upkeep: { now: () => 0, warn: () => {} } });
		await registerBabysitter(roster, { sessionId: "s-1", slot: "w1", checkout: "/clones/w1", clones: [CLONE], pr: 7, source: "workers" }, "fixers");
		await registerBabysitter(roster, { sessionId: "s-2", slot: "w2", checkout: "/shared/tend", clones: [], pr: 8, source: "workers" }, "fixers");
		expect((await roster.entries()).map((entry) => entry.workspace)).toEqual([
			{ mode: "inherited", cwd: "/clones/w1", repository: "example-org/tend", branch: "main", clone: { namespace: "workers", slot: "w1" } },
			{ mode: "shared", cwd: "/shared/tend" },
		]);
	});
});

describe("PRs gives a babysitter back the record it lost", () => {
	test("a held session with a standing watch is listed for repair, and registering it again brings its record back once", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		await w.workersTick([idle("s-fix")]);
		await w.workersTick([]);
		await w.prsTick([idle("s-fix")]);
		const roster = createWorkerRoster({ root: mkdtempSync(join(tmpdir(), "tend-babysitter-")), catalog: repositoriesOf(["example-org/tend"]), upkeep: { now: () => 0, warn: () => {} } });
		const standing = w.during("fixers", async (babysitting, pass) => babysitting.standing(pass, [idle("s-fix")]));
		const [item] = await standing;
		expect(item).toMatchObject({ pr: 42, sessionId: "s-fix" });
		await registerBabysitter(roster, item!, "fixers");
		await registerBabysitter(roster, item!, "fixers");
		expect((await roster.entries()).map((entry) => entry.sessionId)).toEqual(["s-fix"]);
		expect(await w.during("fixers", async (babysitting, pass) => babysitting.standing(pass, [idle("s-other")]))).toEqual([]);
	});
});
