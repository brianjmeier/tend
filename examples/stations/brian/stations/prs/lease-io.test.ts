import { describe, expect, test } from "bun:test";

import { leaseIoOf, type WorkerLife } from "./lease-io";
import { EXITED_GRACE_MS } from "./lib/session-life";
import type { RosterEntry } from "./lib/roster-entry";

const HERON = "sess-heron";
const PLANNER: RosterEntry = { slot: "humble-heron", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "humble-heron", goal: "plan the RLS stack", sessionId: HERON };

const judged = (life: WorkerLife) => {
	let nowMs = 0;
	const leases = leaseIoOf({
		station: "prs",
		environment: { HOME: "/home/dev" },
		files: { read: async () => null, write: async () => {}, append: async () => {}, list: async () => [] },
		workers: async () => [PLANNER],
		life: async () => life,
		now: () => nowMs,
		own: () => [],
		send: async () => {},
		wakeKeeper: async (project) => `sess-keeper-${project}`,
		git: async () => ({ exitCode: 0, stdout: "0\n" }),
	});
	return { leases, wait: (ms: number) => { nowMs += ms; } };
};

describe("how long a resting holder stands", () => {
	test("a conversation Tend parked between turns is idle past the grace, not exited", async () => {
		const { leases, wait } = judged({ alive: false, conversation: { status: "exited", turnEnd: { kind: "ended" } } });
		await leases.sessions();
		wait(EXITED_GRACE_MS + 60_000);
		const lives = await leases.sessions();
		expect(lives.exited).toEqual([]);
		expect(lives.idle.map((idle) => idle.session.id)).toEqual([HERON]);
	});

	test("a conversation whose program exited is exited once the grace has passed", async () => {
		const { leases, wait } = judged({ alive: false, conversation: { status: "exited", turnEnd: { kind: "exited", code: 0 } } });
		await leases.sessions();
		wait(EXITED_GRACE_MS + 60_000);
		expect((await leases.sessions()).exited.map((holder) => holder.session.id)).toEqual([HERON]);
	});

	test("a failed conversation is exited once the grace has passed", async () => {
		const { leases, wait } = judged({ alive: false, conversation: { status: "failed" } });
		await leases.sessions();
		wait(EXITED_GRACE_MS + 60_000);
		expect((await leases.sessions()).exited.map((holder) => holder.session.id)).toEqual([HERON]);
	});
});

describe("whose state decides a holder's lease", () => {
	const bookHeldBy = (holder: { id: string; name: string }) => JSON.stringify({ version: 1, leases: [{ pr: 3605, branch: "brian/pack-2", project: "packs", holder: { kind: "session", ...holder }, since: "2026-10-30T13:00:00.000Z", head: "b".repeat(40), headAt: "2026-10-30T13:00:00.000Z", delegated: [], gates: [], pending: null }] });
	const leasesOver = (book: string, workers: readonly RosterEntry[], life: (sessionId: string) => WorkerLife) => {
		const files = new Map<string, string>();
		const leases = leaseIoOf({
			station: "prs",
			environment: { HOME: "/home/dev" },
			files: { read: async (path) => files.get(path) ?? (path.endsWith("book.json") ? book : null), write: async (path, text) => { files.set(path, text); }, append: async () => {}, list: async () => [] },
			workers: async () => workers,
			life: async (sessionId) => life(sessionId),
			now: () => 0,
			own: () => [],
			send: async () => {},
			wakeKeeper: async (project) => `sess-keeper-${project}`,
			git: async () => ({ exitCode: 0, stdout: "0\n" }),
		});
		return leases;
	};

	test("a holder absent from every roster that Tend answers gone is archived", async () => {
		const leases = leasesOver(bookHeldBy({ id: "sess-2a786581-a62f", name: "bf6f1418" }), [], () => null);
		const lives = await leases.sessions();
		expect(lives.archived).toEqual([{ session: { kind: "session", id: "sess-2a786581-a62f", name: "bf6f1418" }, supervisor: null }]);
		expect(lives.alive).toEqual([]);
	});

	test("a rostered holder Tend answers gone is archived under its supervisor", async () => {
		const supervised: RosterEntry = { ...PLANNER, role: "background", supervisor: "sess-egret" };
		const egret: RosterEntry = { slot: "gilded-egret", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "gilded-egret", goal: "consolidate pack 2", sessionId: "sess-egret" };
		const leases = leasesOver(bookHeldBy({ id: HERON, name: "humble-heron" }), [supervised, egret], (sessionId) => (sessionId === HERON ? null : { alive: true, conversation: { status: "running" } }));
		expect((await leases.sessions()).archived).toEqual([{ session: { kind: "session", id: HERON, name: "humble-heron" }, supervisor: { kind: "session", id: "sess-egret", name: "gilded-egret" } }]);
	});

	test("a holder recorded by its Worker id resolves to its session", async () => {
		const leases = leasesOver(bookHeldBy({ id: "humble-heron", name: "humble-heron" }), [PLANNER], () => ({ alive: true, conversation: { status: "running" } }));
		const lives = await leases.sessions();
		expect((await leases.book()).leases[0]!.holder).toEqual({ kind: "session", id: HERON, name: "humble-heron" });
		expect(lives.alive.map((holder) => holder.id)).toEqual([HERON]);
		expect(lives.archived).toEqual([]);
	});

	test("a running holder outside every roster keeps standing", async () => {
		const leases = leasesOver(bookHeldBy({ id: HERON, name: "humble-heron" }), [], () => ({ alive: true, conversation: { status: "running" } }));
		const lives = await leases.sessions();
		expect(lives.archived).toEqual([]);
		expect(lives.alive.map((holder) => holder.id)).toEqual([HERON]);
	});
});
