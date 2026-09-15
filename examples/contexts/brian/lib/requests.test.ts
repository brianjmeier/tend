/**
 * How one context asks another for work: Backlog opens a request in
 * Workers' inbox, Workers' tick sees it pending and settles it, Backlog's
 * tick reads the answer back and forgets it — across restarts, idempotent
 * by id, never a call from one context into the other.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { requests, requestsRoot } from "./requests";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});
const root = (): string => {
	const path = mkdtempSync(join(tmpdir(), "tend-requests-"));
	garbage.push(path);
	return path;
};

/** A clock that ticks one second per reading, so order is never a race. */
const clock = () => {
	let seconds = 0;
	return () => new Date(Date.UTC(2026, 8, 15, 12, 0, seconds++)).toISOString();
};

describe("a request from one context to another", () => {
	test("Backlog opens a delegate request in Workers' inbox; Workers' tick sees it pending, oldest first", () => {
		const state = root();
		const backlog = requests("workers", { root: state, now: clock() });
		backlog.open("delegate", { goal: "Build LIN-2" }, { id: "start-LIN-2", from: "backlog" });
		backlog.open("delegate", { goal: "Build LIN-3" }, { id: "start-LIN-3", from: "backlog" });

		const workers = requests("workers", { root: state });
		expect(workers.pending("delegate").map((request) => request.input)).toEqual([{ goal: "Build LIN-2" }, { goal: "Build LIN-3" }]);
		expect(workers.pending("delegate")[0]).toMatchObject({ id: "start-LIN-2", kind: "delegate", from: "backlog", to: "workers", outcome: { state: "pending" } });
		expect(workers.pending("update")).toEqual([]);
	});

	test("Workers settles it; Backlog reads the session id back and forgets the request", () => {
		const state = root();
		const backlog = requests("workers", { root: state });
		const opened = backlog.open("delegate", { goal: "Build LIN-2" }, { id: "start-LIN-2", from: "backlog" });

		const workers = requests("workers", { root: state });
		workers.settle(opened.id, { result: { sessionId: "s-builder" } });

		expect(workers.pending("delegate")).toEqual([]);
		expect(backlog.status<{ goal: string }, { sessionId: string }>("start-LIN-2")?.outcome).toMatchObject({ state: "settled", result: { sessionId: "s-builder" } });
		backlog.forget("start-LIN-2");
		expect(backlog.status("start-LIN-2")).toBeNull();
		expect(readdirSync(join(state, "workers"))).toEqual([]);
	});

	test("a refusal reads back with its reason", () => {
		const state = root();
		const prs = requests("backlog", { root: state });
		prs.open("update", { id: "LIN-2", patch: { status: "done" } }, { id: "done-LIN-2", from: "prs" });
		requests("backlog", { root: state }).settle("done-LIN-2", { refusal: "LIN-2 is not a ticket Linear knows." });
		expect(prs.status("done-LIN-2")?.outcome).toMatchObject({ state: "refused", refusal: "LIN-2 is not a ticket Linear knows." });
	});

	test("a request survives a restart: a fresh inbox over the same directory reads what the old one wrote", () => {
		const state = root();
		requests("workers", { root: state }).open("delegate", { goal: "Build LIN-2" }, { id: "start-LIN-2", from: "backlog" });
		expect(requests("workers", { root: state }).pending("delegate").map((request) => request.id)).toEqual(["start-LIN-2"]);
	});

	test("opening the same id again answers the request that stands, unchanged — a retried tick opens nothing twice", () => {
		const state = root();
		const backlog = requests("workers", { root: state, now: clock() });
		const first = backlog.open("delegate", { goal: "Build LIN-2" }, { id: "start-LIN-2", from: "backlog" });
		const again = backlog.open("delegate", { goal: "Build LIN-2, again" }, { id: "start-LIN-2", from: "backlog" });
		expect(again).toEqual(first);
		expect(backlog.pending("delegate")).toHaveLength(1);
		requests("workers", { root: state }).settle("start-LIN-2", { result: {} });
		expect(backlog.open("delegate", { goal: "Build LIN-2" }, { id: "start-LIN-2", from: "backlog" }).outcome.state).toBe("settled");
	});

	test("an id is one request: reused for another kind it is refused, and an answered request is answered once", () => {
		const state = root();
		const inbox = requests("workers", { root: state });
		inbox.open("delegate", {}, { id: "start-LIN-2", from: "backlog" });
		expect(() => inbox.open("update", {}, { id: "start-LIN-2", from: "backlog" })).toThrow('Request "start-LIN-2" in workers\'s inbox is a delegate, not a update.');
		inbox.settle("start-LIN-2", { result: {} });
		expect(() => inbox.settle("start-LIN-2", { result: {} })).toThrow('already settled');
		expect(() => inbox.settle("start-LIN-9", { result: {} })).toThrow('No request "start-LIN-9" stands in workers\'s inbox.');
	});

	test("every inbox is its own directory under the state root, one JSON per request", () => {
		const state = root();
		requests("workers", { root: state }).open("delegate", {}, { id: "start-LIN-2", from: "backlog" });
		requests("backlog", { root: state }).open("update", {}, { id: "done-LIN-2", from: "prs" });
		expect(readdirSync(join(state, "workers"))).toEqual(["start-LIN-2.json"]);
		expect(readdirSync(join(state, "backlog"))).toEqual(["done-LIN-2.json"]);
		expect(requests("workers", { root: state }).pending("update")).toEqual([]);
		expect(requestsRoot({ XDG_STATE_HOME: "/state" })).toBe("/state/tend/requests");
	});

	test("names are contexts' ids and ids are file-safe; anything else is refused before it touches disk", () => {
		const state = root();
		const inbox = requests("workers", { root: state });
		expect(() => requests("Workers!", { root: state })).toThrow('"Workers!" is not one');
		expect(() => inbox.open("Delegate", {}, { id: "x", from: "backlog" })).toThrow('"Delegate" is not a request kind.');
		expect(() => inbox.open("delegate", {}, { id: "../x", from: "backlog" })).toThrow('"../x" is not a request id.');
		expect(() => inbox.open("delegate", {}, { id: "x", from: "the backlog" })).toThrow('"the backlog" is not one');
		expect(inbox.status("../x")).toBeNull();
		expect(inbox.pending("delegate")).toEqual([]);
	});

	test("a file in the inbox that does not read as a request is refused by name, never skipped in silence", () => {
		const state = root();
		const inbox = requests("workers", { root: state });
		inbox.open("delegate", {}, { id: "good", from: "backlog" });
		writeFileSync(join(state, "workers", "bad.json"), JSON.stringify({ id: "bad", kind: "delegate" }));
		expect(() => inbox.pending("delegate")).toThrow(`The request at ${join(state, "workers", "bad.json")} does not read as one.`);
	});

	test("opened lists a kind whatever its state, so a reservation can be read off a settled request", () => {
		const state = root();
		const inbox = requests("prs", { root: state, now: clock() });
		inbox.open("babysit", { pr: 42 }, { id: "babysit-42", from: "workers" });
		inbox.open("babysit", { pr: 43 }, { id: "babysit-43", from: "workers" });
		inbox.settle("babysit-42", { result: {} });
		expect(inbox.opened("babysit").map((request) => [request.id, request.outcome.state])).toEqual([["babysit-42", "settled"], ["babysit-43", "pending"]]);
		expect(inbox.pending("babysit").map((request) => request.id)).toEqual(["babysit-43"]);
	});
});
