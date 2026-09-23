/**
 * A Worker that opened PR #42 hands its session to the PRs context. What is
 * proven, in the world's terms: the request stands for PRs; Workers' pass
 * compacts and moves the session once it is idle; PRs' pass binds the watch
 * on the session that arrived and settles the request; a PRs-born worker is
 * compacted and watched in place; a busy session waits and a dead one is
 * revived; a watch that fails is tried again next pass; a PR keeps one
 * babysitter and a session keeps one PR; a repeated ask answers what stands;
 * all of it across a restart. The requests are Tend's (tend/testing's
 * request kit stands for the daemon), opened and settled through the verb and
 * read off each pass's props.
 */

import { describe, expect, test } from "bun:test";

import { requestTestKit } from "tend/testing";

import { createPrBabysitting, type Advance, type Babysitter, type Handoff } from "./babysit";
import type { RequestPass } from "./request-pass";

type Session = { id: string; alive: boolean; conversation?: { status: string } };
const idle = (id: string): Session => ({ id, alive: true, conversation: { status: "idle" } });
const busy = (id: string): Session => ({ id, alive: true, conversation: { status: "streaming" } });
const dead = (id: string): Session => ({ id, alive: false });

/** The two contexts over one daemon's requests, each pass recorded as the verbs it spoke. */
const world = () => {
	const kit = requestTestKit({ contexts: ["workers", "prs"] });
	const pass = (contextId: string): RequestPass => ({
		tend: { requests: kit.handle(contextId) },
		ctx: { id: contextId, ...kit.props(contextId) },
	});
	/** The babysit requests `contextId` sees this moment: what waits for PRs, and what it asked of PRs. */
	const seen = (contextId: "workers" | "prs") => {
		const props = kit.props(contextId);
		return [...(contextId === "prs" ? props.requests : []), ...props.asked.filter((request) => contextId !== "prs" || !props.requests.some((waiting) => waiting.id === request.id))]
			.filter((request) => request.to === "prs" && request.kind === "babysit");
	};
	const inbox = (contextId: "workers" | "prs" = "workers") => ({
		pending: (_kind: "babysit") => seen(contextId).filter((request) => request.outcome.state === "pending"),
		status: (id: string) => seen(contextId).find((request) => request.id === id) ?? null,
	});
	/** One pass of `contextId`: the protocol over its props. */
	const during = <T>(contextId: string, run: (babysitting: ReturnType<typeof createPrBabysitting>, pass: RequestPass) => Promise<T>): Promise<T> =>
		run(createPrBabysitting("prs"), pass(contextId));
	const spoken: string[] = [];
	const watched: Handoff[] = [];
	let watchFails = false;
	let compactRefusal: string | null = null;
	const verbs = (contextId: string): Omit<Advance, "pass" | "sessions" | "contextId" | "destination"> => ({
		compact: async (id) => {
			if (compactRefusal !== null) throw new Error(compactRefusal);
			spoken.push(`${contextId} compacts ${id}`);
		},
		move: async (id) => { spoken.push(`${contextId} moves ${id}`); },
		revive: async (id) => { spoken.push(`${contextId} revives ${id}`); },
		watch: async (item) => {
			if (watchFails) throw new Error("the roster would not take it");
			spoken.push(`${contextId} watches #${item.pr} from ${item.sessionId}`);
			watched.push(item);
		},
	});
	const babysitter = (sessionId: string): Babysitter => ({ sessionId, slot: "w1", checkout: "/clones/w1", checkoutOwner: "workers" });
	return {
		inbox,
		during,
		spoken,
		watched,
		failWatch: (fails: boolean) => { watchFails = fails; },
		refuseCompact: (refusal: string | null) => { compactRefusal = refusal; },
		ask: (source: "workers" | "prs", pr: number, sessionId: string, prepare = async () => babysitter(sessionId)) =>
			during(source, (babysitting, pass) => babysitting.request({ pass, pr, sessionId, source, prepare })),
		workersTick: (sessions: Session[]) => during("workers", (babysitting, pass) => babysitting.advance({ ...verbs("workers"), pass, sessions, contextId: "workers", destination: "prs" })),
		prsTick: (sessions: Session[]) => during("prs", (babysitting, pass) => babysitting.advance({ ...verbs("prs"), pass, sessions, contextId: "prs", destination: "prs" })),
	};
};

describe("a Worker hands its session to PRs", () => {
	test("the ask is accepted and stands for PRs as a babysit request from Workers", async () => {
		const w = world();
		const answer = await w.ask("workers", 42, "s-fix");
		expect(answer).toEqual({ pr: 42, sessionId: "s-fix", status: "accepted", message: "Handoff saved. End your turn so Tend can compact this session and start watching; do not launch another worker or polling loop." });
		expect(w.inbox().pending("babysit")).toHaveLength(1);
		expect(w.inbox().pending("babysit")[0]).toMatchObject({ id: "babysit-42", from: { kind: "context", contextId: "workers" }, to: "prs", input: { pr: 42, sessionId: "s-fix", slot: "w1", checkout: "/clones/w1", checkoutOwner: "workers", source: "workers" } });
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
		expect(w.spoken.slice(2)).toEqual(["prs watches #42 from s-fix"]);
		expect(w.watched[0]).toMatchObject({ pr: 42, sessionId: "s-fix", checkout: "/clones/w1" });
		expect(w.inbox().status("babysit-42")?.outcome).toMatchObject({ state: "settled", result: { sessionId: "s-fix" } });

		await w.prsTick([idle("s-fix")]);
		expect(w.spoken).toHaveLength(3);
	});

	test("a worker born in PRs is compacted and watched in place, without a move", async () => {
		const w = world();
		await w.ask("prs", 7, "s-own");
		await w.prsTick([idle("s-own")]);
		expect(w.spoken).toEqual(["prs compacts s-own", "prs watches #7 from s-own"]);
		expect(w.inbox("prs").pending("babysit")).toEqual([]);
	});

	test("a busy session waits for its turn to end; a dead one is revived first", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		await w.workersTick([busy("s-fix")]);
		expect(w.spoken).toEqual([]);
		await w.workersTick([dead("s-fix")]);
		expect(w.spoken).toEqual(["workers revives s-fix"]);
		await w.workersTick([idle("s-fix")]);
		expect(w.spoken.slice(1)).toEqual(["workers compacts s-fix", "workers moves s-fix"]);
	});

	test("a watch that fails is reported and tried again next tick; the request stays pending until it binds", async () => {
		const w = world();
		await w.ask("prs", 7, "s-own");
		w.failWatch(true);
		expect(await w.prsTick([idle("s-own")])).toEqual([{ pr: 7, error: "the roster would not take it" }]);
		expect(w.inbox("prs").pending("babysit")).toHaveLength(1);
		w.failWatch(false);
		expect(await w.prsTick([idle("s-own")])).toEqual([]);
		expect(w.watched.map((item) => item.pr)).toEqual([7]);
	});

	test("a compaction pi refuses does not hold the handoff: the session moves and is watched uncompacted, and the refusal is reported", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		w.refuseCompact("pi refused the compact: Nothing to compact (session too small).");
		expect(await w.workersTick([idle("s-fix")])).toEqual([{ pr: 42, error: "The session goes on uncompacted: pi refused the compact: Nothing to compact (session too small)." }]);
		expect(w.spoken).toEqual(["workers moves s-fix"]);
		expect(await w.prsTick([idle("s-fix")])).toEqual([]);
		expect(w.spoken.slice(1)).toEqual(["prs watches #42 from s-fix"]);
		expect(w.inbox().pending("babysit")).toEqual([]);

		await w.ask("prs", 7, "s-own");
		expect(await w.prsTick([idle("s-own")])).toEqual([{ pr: 7, error: "The session goes on uncompacted: pi refused the compact: Nothing to compact (session too small)." }]);
		expect(w.spoken.slice(2)).toEqual(["prs watches #7 from s-own"]);
	});

	test("a PR keeps one babysitter and a session keeps one PR; asking again answers what stands", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		await expect(w.ask("workers", 42, "s-other")).rejects.toThrow("This PR already has another babysitting session.");
		await expect(w.ask("workers", 43, "s-fix")).rejects.toThrow("This session already babysits another PR.");
		expect((await w.ask("workers", 42, "s-fix")).status).toBe("accepted");

		await w.workersTick([idle("s-fix")]);
		await w.prsTick([idle("s-fix")]);
		expect(await w.ask("workers", 42, "s-fix")).toMatchObject({ status: "watching", message: "This session is already babysitting the PR." });
		await expect(w.ask("workers", 42, "s-other")).rejects.toThrow("This PR already has another babysitting session.");
	});

	test("the ask is refused before anything is prepared: a bad PR number, or a preparation that names another session", async () => {
		const w = world();
		await expect(w.ask("workers", 0, "s-fix")).rejects.toThrow("Supply a positive PR number.");
		await expect(w.ask("workers", 42, "s-fix", async () => ({ sessionId: "s-other", slot: "w2", checkout: "/clones/w2" }))).rejects.toThrow("The babysitter must be the calling session.");
		expect(w.inbox().pending("babysit")).toEqual([]);
	});

	test("a request opened by one pass is worked by the next, from what the daemon holds: the handoff survives a restart", async () => {
		const w = world();
		await w.ask("workers", 42, "s-fix");
		const spoken: string[] = [];
		await w.during("workers", (later, pass) => later.advance({
			pass, contextId: "workers", destination: "prs", sessions: [idle("s-fix")],
			compact: async (id) => { spoken.push(`compacts ${id}`); }, move: async (id) => { spoken.push(`moves ${id}`); },
			revive: async () => {}, watch: async () => {},
		}));
		expect(spoken).toEqual(["compacts s-fix", "moves s-fix"]);
	});
});
