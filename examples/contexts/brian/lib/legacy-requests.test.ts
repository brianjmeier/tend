/**
 * The old on-disk request queue is carried into the daemon once (SDK-08):
 * a sender re-opens what it still waits on, a receiver answers through the
 * verb what the old queue already answered, and each file goes once the
 * daemon holds what it said. The daemon is tend/testing's request kit (the
 * daemon's own rules); the old queue is real files under a temporary root,
 * written in the shape the old lib/requests wrote them.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { requestTestKit, type RequestTestKit } from "tend/testing";

import { afterCarry, answerCarried, carryAsked, legacyQueue, type LegacyRequest } from "./legacy-requests";
import type { RequestPass } from "./request-pass";

const oldQueue = () => {
	const root = mkdtempSync(join(tmpdir(), "tend-old-requests-"));
	const write = (file: LegacyRequest) => {
		mkdirSync(join(root, file.to), { recursive: true });
		writeFileSync(join(root, file.to, `${file.id}.json`), `${JSON.stringify(file, null, 2)}\n`);
	};
	const has = (to: string, id: string) => existsSync(join(root, to, `${id}.json`));
	return { root, write, has };
};

const pass = (kit: RequestTestKit, contextId: string): RequestPass => ({
	tend: { requests: kit.handle(contextId) },
	ctx: { id: contextId, ...kit.props(contextId) },
});

const delegation = (id: string, outcome: LegacyRequest["outcome"]): LegacyRequest => ({
	id, kind: "delegate", from: "backlog", to: "workers", input: { role: "frontline", goal: id }, openedAt: `2026-09-20T10:00:0${id.length % 10}.000Z`, outcome,
});

describe("carrying the old queue into the daemon", () => {
	test("a request still waiting is re-opened by its sender under its id, and its file goes", async () => {
		const disk = oldQueue();
		disk.write(delegation("start-ten-1", { state: "pending" }));
		const kit = requestTestKit({ contexts: ["backlog", "workers"] });
		/* The props were read before the carry: the pass after it counts what it re-opened among what this context asked. */
		const before = pass(kit, "backlog");
		const carried = await carryAsked(before, legacyQueue("workers", disk.root), ["delegate"], { answered: true });
		expect(kit.props("workers").requests.map((request) => [request.id, request.from, request.input])).toEqual([
			["start-ten-1", { kind: "context", contextId: "backlog" }, { role: "frontline", goal: "start-ten-1" }],
		]);
		expect(carried).toEqual({ opened: kit.props("backlog").asked, refusal: null });
		expect(afterCarry(before.ctx, carried).asked).toEqual(kit.props("backlog").asked);
		expect(disk.has("workers", "start-ten-1")).toBe(false);
		/* A second pass has nothing left to carry. */
		expect(await carryAsked(pass(kit, "backlog"), legacyQueue("workers", disk.root), ["delegate"], { answered: true })).toEqual({ opened: [], refusal: null });
		expect(kit.standing).toHaveLength(1);
	});

	test("an answered request is re-opened by its sender and answered by its receiver as the file says; the receiver launches nothing again", async () => {
		const disk = oldQueue();
		disk.write(delegation("start-ten-2", { state: "settled", result: { slot: "w-7" }, at: "2026-09-20T10:05:00.000Z" }));
		disk.write(delegation("start-ten-3", { state: "refused", refusal: "No machine\nis free.", at: "2026-09-20T10:06:00.000Z" }));
		const kit = requestTestKit({ contexts: ["backlog", "workers"] });
		const queue = legacyQueue("workers", disk.root);

		/* Workers passes first: nothing is re-opened yet, so nothing is answered. */
		expect([...(await answerCarried(pass(kit, "workers"), queue, ["delegate"]))]).toEqual([]);
		await carryAsked(pass(kit, "backlog"), queue, ["delegate"], { answered: true });
		expect(disk.has("workers", "start-ten-2")).toBe(true);
		const answered = await answerCarried(pass(kit, "workers"), queue, ["delegate"]);
		expect([...answered].sort()).toEqual(["start-ten-2", "start-ten-3"]);
		expect(kit.props("backlog").asked.map((request) => [request.id, request.outcome])).toEqual([
			["start-ten-2", { state: "settled", result: { slot: "w-7" }, at: expect.any(String), by: { kind: "context", contextId: "workers" } }],
			/* The verb takes one line; the old file's may run to two. */
			["start-ten-3", { state: "refused", refusal: "No machine is free.", at: expect.any(String), by: { kind: "context", contextId: "workers" } }],
		]);
		expect(disk.has("workers", "start-ten-2") || disk.has("workers", "start-ten-3")).toBe(false);
	});

	test("a file the daemon refuses holds back none after it: the rest are carried, it stays on disk, and the refusal names it", async () => {
		const disk = oldQueue();
		/* The old queue had no size bound; the verb takes at most 16 KiB of input. */
		disk.write({ ...delegation("start-ten-5", { state: "pending" }), openedAt: "2026-09-20T09:00:00.000Z", input: { role: "frontline", goal: "x".repeat(20 * 1024) } });
		disk.write({ ...delegation("start-ten-6", { state: "pending" }), openedAt: "2026-09-20T09:30:00.000Z" });
		const kit = requestTestKit({ contexts: ["backlog", "workers"] });
		const queue = legacyQueue("workers", disk.root);
		const carried = await carryAsked(pass(kit, "backlog"), queue, ["delegate"], { answered: true });
		expect(carried.refusal).toMatch(/^The old request queue's request could not be carried over — start-ten-5: A request's input is at most 16 KiB; this one is \d+ bytes\.$/);
		expect(carried.opened.map((request) => request.id)).toEqual(["start-ten-6"]);
		expect(kit.props("workers").requests.map((request) => request.id)).toEqual(["start-ten-6"]);
		expect(disk.has("workers", "start-ten-6")).toBe(false);
		expect(disk.has("workers", "start-ten-5")).toBe(true);
	});

	test("a sender carries only its own, of the kinds it names; a file that does not read as a request is left alone", async () => {
		const disk = oldQueue();
		disk.write({ ...delegation("start-ten-4", { state: "pending" }), from: "planner" });
		disk.write({ ...delegation("line-1", { state: "pending" }), kind: "traversed" });
		mkdirSync(join(disk.root, "workers"), { recursive: true });
		writeFileSync(join(disk.root, "workers", "torn.json"), "{ not json");
		const kit = requestTestKit({ contexts: ["backlog", "workers", "planner"] });
		await carryAsked(pass(kit, "backlog"), legacyQueue("workers", disk.root), ["delegate"], { answered: true });
		expect(kit.standing).toEqual([]);
		expect(legacyQueue("workers", disk.root).list().map((file) => file.id).sort()).toEqual(["line-1", "start-ten-4"]);
	});

	test("a sender that no longer cares for old answers carries only what still waits", async () => {
		const disk = oldQueue();
		disk.write({ ...delegation("babysit-9", { state: "settled", result: {}, at: "2026-09-20T10:05:00.000Z" }), kind: "babysit" });
		const kit = requestTestKit({ contexts: ["backlog", "workers"] });
		await carryAsked(pass(kit, "backlog"), legacyQueue("workers", disk.root), ["babysit"], { answered: false });
		expect(kit.standing).toEqual([]);
		expect(disk.has("workers", "babysit-9")).toBe(true);
	});
});
