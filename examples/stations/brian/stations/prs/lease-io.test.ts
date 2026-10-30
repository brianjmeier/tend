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
