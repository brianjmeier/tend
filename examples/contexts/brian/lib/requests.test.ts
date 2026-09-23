/**
 * How one context asks another for work, through the adapter over Tend's
 * durable requests: Backlog opens a request to Workers, Workers' pass sees it
 * pending and settles it, Backlog's pass reads the answer back and forgets
 * it. The daemon's rules stand behind it (tend/testing's request kit); the
 * adapter keeps the API the protocols were written against, answers each
 * write at once and commits it when the pass flushes, and carries the old
 * on-disk queue over to the verb once.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { requestTestKit, type RequestTestKit } from "tend/testing";

import { requests, requestsRoot, withRequests, type RequestSource } from "./requests";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});
const emptyRoot = (): string => {
	const path = mkdtempSync(join(tmpdir(), "tend-requests-"));
	garbage.push(path);
	return path;
};

/** One pass of a context: its hand on the verbs and the props as of now. */
const pass = (kit: RequestTestKit, contextId: string, root = emptyRoot()): RequestSource => ({
	tend: { requests: kit.handle(contextId) },
	ctx: { id: contextId, ...kit.props(contextId) },
	root,
});

describe("a request from one context to another, through the adapter", () => {
	test("Backlog opens delegate requests to Workers; Workers' next pass sees them pending, oldest first", async () => {
		const kit = requestTestKit({ contexts: ["backlog", "workers"] });
		const backlog = requests("workers", pass(kit, "backlog"));
		backlog.open("delegate", { goal: "Build LIN-2" }, { id: "start-LIN-2", from: "backlog" });
		backlog.open("delegate", { goal: "Build LIN-3" }, { id: "start-LIN-3", from: "backlog" });
		/* Answered at once, committed at the flush. */
		expect(backlog.pending("delegate").map((request) => request.id)).toEqual(["start-LIN-2", "start-LIN-3"]);
		expect(kit.standing).toEqual([]);
		await backlog.flush();

		const workers = requests("workers", pass(kit, "workers"));
		expect(workers.pending("delegate").map((request) => request.input)).toEqual([{ goal: "Build LIN-2" }, { goal: "Build LIN-3" }]);
		expect(workers.pending("delegate")[0]).toMatchObject({ id: "start-LIN-2", kind: "delegate", from: "backlog", to: "workers", outcome: { state: "pending" } });
		expect(workers.pending("update")).toEqual([]);
	});

	test("Workers settles it; Backlog reads the answer back and forgets it, and the daemon holds nothing more", async () => {
		const kit = requestTestKit();
		const backlog = requests("workers", pass(kit, "backlog"));
		backlog.open("delegate", { goal: "Build LIN-2" }, { id: "start-LIN-2", from: "backlog" });
		await backlog.flush();

		const workers = requests("workers", pass(kit, "workers"));
		workers.settle("start-LIN-2", { result: { sessionId: "s-builder" } });
		expect(workers.pending("delegate")).toEqual([]);
		await workers.flush();

		const later = requests("workers", pass(kit, "backlog"));
		expect(later.status<{ goal: string }, { sessionId: string }>("start-LIN-2")?.outcome).toMatchObject({ state: "settled", result: { sessionId: "s-builder" } });
		later.forget("start-LIN-2");
		expect(later.status("start-LIN-2")).toBeNull();
		await later.flush();
		expect(kit.standing).toEqual([]);
	});

	test("a refusal reads back with its reason, made one line for the verb", async () => {
		const kit = requestTestKit();
		const prs = requests("backlog", pass(kit, "prs"));
		prs.open("update", { id: "LIN-2" }, { id: "done-LIN-2", from: "prs" });
		await prs.flush();
		const backlog = requests("backlog", pass(kit, "backlog"));
		backlog.settle("done-LIN-2", { refusal: "LIN-2 is not a ticket\nLinear knows." });
		await backlog.flush();
		expect(requests("backlog", pass(kit, "prs")).status("done-LIN-2")?.outcome).toMatchObject({ state: "refused", refusal: "LIN-2 is not a ticket Linear knows." });
	});

	test("opening the same id again answers the request that stands — a retried pass opens nothing twice", async () => {
		const kit = requestTestKit();
		const backlog = requests("workers", pass(kit, "backlog"));
		const first = backlog.open("delegate", { goal: "Build LIN-2" }, { id: "start-LIN-2", from: "backlog" });
		expect(backlog.open("delegate", { goal: "again" }, { id: "start-LIN-2", from: "backlog" })).toEqual(first);
		await backlog.flush();
		const retried = requests("workers", pass(kit, "backlog"));
		expect(retried.open("delegate", { goal: "again" }, { id: "start-LIN-2", from: "backlog" }).input).toEqual({ goal: "Build LIN-2" });
		await retried.flush();
		expect(kit.standing.map((request) => request.input)).toEqual([{ goal: "Build LIN-2" }]);
	});

	test("an id is one request: reused for another kind it is refused, an answer is given once, and a missing one is named", async () => {
		const kit = requestTestKit();
		const backlog = requests("workers", pass(kit, "backlog"));
		backlog.open("delegate", {}, { id: "start-LIN-2", from: "backlog" });
		expect(() => backlog.open("update", {}, { id: "start-LIN-2", from: "backlog" })).toThrow('Request "start-LIN-2" in workers\'s inbox is a delegate, not a update.');
		await backlog.flush();
		const workers = requests("workers", pass(kit, "workers"));
		workers.settle("start-LIN-2", { result: {} });
		expect(() => workers.settle("start-LIN-2", { result: {} })).toThrow("already settled");
		expect(() => workers.settle("start-LIN-9", { result: {} })).toThrow('No request "start-LIN-9" stands in workers\'s inbox.');
	});

	test("names are contexts' ids and ids are well-formed; anything else is refused before any verb", () => {
		const kit = requestTestKit();
		const inbox = requests("workers", pass(kit, "backlog"));
		expect(() => requests("Workers!", pass(kit, "backlog"))).toThrow('"Workers!" is not one');
		expect(() => inbox.open("Delegate", {}, { id: "x", from: "backlog" })).toThrow('"Delegate" is not a request kind.');
		expect(() => inbox.open("delegate", {}, { id: "../x", from: "backlog" })).toThrow('"../x" is not a request id.');
		expect(inbox.status("../x")).toBeNull();
		expect(requestsRoot({ XDG_STATE_HOME: "/state" })).toBe("/state/tend/requests");
	});

	test("opened lists a kind whatever its state, so a reservation reads off a settled request", async () => {
		const kit = requestTestKit();
		const workers = requests("prs", pass(kit, "workers"));
		workers.open("babysit", { pr: 42 }, { id: "babysit-42", from: "workers" });
		workers.open("babysit", { pr: 43 }, { id: "babysit-43", from: "workers" });
		await workers.flush();
		const prs = requests("prs", pass(kit, "prs"));
		prs.settle("babysit-42", { result: {} });
		await prs.flush();
		const again = requests("prs", pass(kit, "workers"));
		expect(again.opened("babysit").map((request) => [request.id, request.outcome.state])).toEqual([["babysit-42", "settled"], ["babysit-43", "pending"]]);
		expect(again.pending("babysit").map((request) => request.id)).toEqual(["babysit-43"]);
	});

	test("a receiver's forget drops an answer from its own view; only the sender's reaches the daemon", async () => {
		const kit = requestTestKit();
		const node = requests("workers", pass(kit, "node"));
		node.open("left", { at: 1 }, { id: "left-1", from: "node" });
		await node.flush();
		const workers = requests("workers", pass(kit, "workers"));
		workers.settle("left-1", { result: {} });
		workers.forget("left-1");
		expect(workers.status("left-1")).toBeNull();
		await workers.flush();
		expect(kit.props("node").asked.map((request) => request.outcome.state)).toEqual(["settled"]);
	});

	test("inside withRequests the pass is bound for every inbox, and its writes are committed when it ends — a failed pass's too", async () => {
		const kit = requestTestKit();
		expect(() => requests("workers").pending("delegate")).toThrow("The requests to workers are read inside withRequests({ tend, ctx }, …); nothing binds them here.");
		const failed = withRequests(pass(kit, "backlog"), async () => {
			requests("workers").open("delegate", { n: 1 }, { id: "d-1", from: "backlog" });
			throw new Error("the rest of the pass failed");
		});
		await expect(failed).rejects.toThrow("the rest of the pass failed");
		expect(kit.standing.map((request) => request.id)).toEqual(["d-1"]);
		const seen = await withRequests(pass(kit, "workers"), async () => requests("workers").pending("delegate").map((request) => request.id));
		expect(seen).toEqual(["d-1"]);
	});
});

describe("the old on-disk queue carries over once", () => {
	const file = (root: string, to: string, request: Record<string, unknown>) => {
		mkdirSync(join(root, to), { recursive: true });
		writeFileSync(join(root, to, `${request.id}.json`), JSON.stringify(request));
	};
	const line = (id: string, from: string, to: string, outcome: Record<string, unknown>) => ({ id, kind: "delegate", from, to, input: { goal: id }, openedAt: "2026-09-20T10:00:00.000Z", outcome });

	test("the sender re-opens its pending files through the verb under the same id and removes them", async () => {
		const kit = requestTestKit();
		const root = emptyRoot();
		file(root, "workers", line("start-a", "backlog", "workers", { state: "pending" }));
		file(root, "workers", line("start-z", "prs", "workers", { state: "pending" }));
		const backlog = requests("workers", pass(kit, "backlog", root));
		expect(backlog.opened("delegate").map((request) => request.id)).toEqual(["start-a"]);
		await backlog.flush();
		expect(kit.props("workers").requests.map((request) => [request.id, request.from, request.input])).toEqual([
			["start-a", { kind: "context", contextId: "backlog" }, { goal: "start-a" }],
		]);
		/* Another sender's file waits for that sender. */
		expect(readdirSync(join(root, "workers"))).toEqual(["start-z.json"]);
	});

	test("an answered file is re-opened by its sender and answered by its receiver, so the outcome survives the move and nothing is acted on twice", async () => {
		const kit = requestTestKit();
		const root = emptyRoot();
		file(root, "workers", line("start-b", "backlog", "workers", { state: "settled", result: { slot: "slot-9" }, at: "2026-09-20T10:05:00.000Z" }));
		const backlog = requests("workers", pass(kit, "backlog", root));
		expect(backlog.status("start-b")?.outcome).toMatchObject({ state: "settled", result: { slot: "slot-9" } });
		await backlog.flush();
		expect(existsSync(join(root, "workers", "start-b.json"))).toBe(true);
		/* Until Workers answers it through the verb, Backlog still reads the answer the file holds. */
		expect(requests("workers", pass(kit, "backlog", root)).status("start-b")?.outcome.state).toBe("settled");

		/* Workers' pass sees it answered on disk, not pending: it launches nothing. */
		const workers = requests("workers", pass(kit, "workers", root));
		expect(workers.pending("delegate")).toEqual([]);
		await workers.flush();
		expect(readdirSync(join(root, "workers"))).toEqual([]);
		expect(kit.props("backlog").asked.map((request) => request.outcome)).toEqual([{ state: "settled", result: { slot: "slot-9" }, at: expect.any(String) }]);
	});

	test("a file that does not read as a request is refused by name, never skipped in silence", () => {
		const kit = requestTestKit();
		const root = emptyRoot();
		mkdirSync(join(root, "workers"), { recursive: true });
		writeFileSync(join(root, "workers", "bad.json"), JSON.stringify({ id: "bad", kind: "delegate" }));
		expect(() => requests("workers", pass(kit, "backlog", root)).pending("delegate")).toThrow(`The request at ${join(root, "workers", "bad.json")} does not read as one.`);
	});
});
