import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { REQUEST_ID_PATTERN } from "tend";
import type { PrHead } from "./monitor-kinds";
import { createSessionMonitors, type ArmingHeads, type MonitorActionCheck, type MonitorReach } from "./session-monitors";
import { createMonitorStore } from "./worker-monitors";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

const LEAD = "sess-lead";
const T = Date.parse("2026-10-23T16:00:00.000Z");
const A = "a".repeat(40);
const B = "b".repeat(40);

const world = () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "tend-session-monitors-")));
	garbage.push(root);
	let now = T - 60 * 60_000;
	const mail: { id: string; body: string; requestId: string }[] = [];
	const calls: { as: string; operation: string; input: Record<string, unknown> }[] = [];
	let ids = 0;
	const reach: MonitorReach = {
		send: async (input) => {
			if (!REQUEST_ID_PATTERN.test(input.requestId)) throw new Error(`bad request id ${input.requestId}`);
			mail.push(input);
		},
		invoke: async (as, operation, input) => {
			calls.push({ as, operation, input });
			return {};
		},
	};
	const checked: { as: string; operation: string; input: Record<string, unknown> }[] = [];
	const check: MonitorActionCheck = async (as, operation, input) => {
		checked.push({ as, operation, input });
		return operation === "actions.fixers.close" ? { ok: false, refusal: "close asks for confirmation" } : { ok: true };
	};
	let heads: ArmingHeads = { lastRead: async () => [], live: async () => new Map() };
	const open = () => {
		const monitors = createSessionMonitors({ store: createMonitorStore({ root }), now: () => now, newId: () => `monitor-${++ids}` });
		return {
			...monitors,
			watchPrs: (owner: { sessionId: string }, input: Parameters<typeof monitors.watchPrs>[1]) => monitors.watchPrs(owner, input, check, heads),
			pass: (live: readonly string[], prs?: readonly PrHead[]) => monitors.pass(reach, live, prs),
		};
	};
	return { open, mail, calls, checked, at: (instant: number) => { now = instant; }, heads: (next: ArmingHeads) => { heads = next; } };
};

const pr = (number: number, head: string, over: Partial<PrHead> = {}): PrHead =>
	({ number, head, isCiGreen: true, ciGap: "none", reviewBotVerdictAtHead: "APPROVED", ...over });

test("a timer at T sends nothing before T, one mail at T, none after, and survives the store being reopened", async () => {
	const w = world();
	await w.open().wakeAt({ sessionId: LEAD }, { name: "slack-update", at: new Date(T).toISOString(), description: "post the 09:00 #pr-market update" });
	const reopened = w.open();
	w.at(T - 1_000);
	await reopened.pass([LEAD]);
	expect(w.mail).toEqual([]);
	w.at(T);
	await reopened.pass([LEAD]);
	expect(w.mail.map((sent) => sent.body)).toEqual([`[monitor slack-update] it is ${new Date(T).toISOString()}: post the 09:00 #pr-market update`]);
	expect(w.mail[0]!.id).toBe(LEAD);
	w.at(T + 90_000);
	await w.open().pass([LEAD]);
	expect(w.mail).toHaveLength(1);
	expect(await reopened.listFor({ sessionId: LEAD })).toEqual([]);
});

test("everyMinutes 60 after a five hour gap fires once and is next due an interval later", async () => {
	const w = world();
	const monitors = w.open();
	w.at(T);
	await monitors.wakeAt({ sessionId: LEAD }, { name: "hourly", everyMinutes: 60 });
	w.at(T + 60 * 60_000 + 5 * 60 * 60_000);
	await monitors.pass([LEAD]);
	await monitors.pass([LEAD]);
	expect(w.mail).toHaveLength(1);
	const [held] = await monitors.listFor({ sessionId: LEAD });
	expect(held).toMatchObject({ kind: "timer", timer: { everyMinutes: 60, dueAt: new Date(T + 7 * 60 * 60_000).toISOString() } });
});

test("a timer whose owner left the board is let go without mail", async () => {
	const w = world();
	const monitors = w.open();
	await monitors.wakeAt({ sessionId: LEAD }, { name: "gone", at: new Date(T).toISOString() });
	w.at(T);
	await monitors.pass([]);
	expect(w.mail).toEqual([]);
	expect(await monitors.listFor({ sessionId: LEAD })).toEqual([]);
});

test("a time already past and a timer with no time are refused", async () => {
	const w = world();
	const monitors = w.open();
	await expect(monitors.wakeAt({ sessionId: LEAD }, { name: "late", at: new Date(T - 2 * 60 * 60_000).toISOString() })).rejects.toThrow("has passed");
	await expect(monitors.wakeAt({ sessionId: LEAD }, { name: "never" })).rejects.toThrow("at, everyMinutes or both");
});

test("a PR watch fires once per head, only when CI is green and the review bot approved that head", async () => {
	const w = world();
	const monitors = w.open();
	await monitors.watchPrs({ sessionId: LEAD }, { name: "ready-12", prs: ["12"], require: ["ci-green-at-head", "bot-approved-at-head"] });
	await monitors.pass([LEAD], [pr(12, A)]);
	expect(w.mail.map((sent) => sent.body)).toEqual([expect.stringContaining("#12 at aaaaaaa")]);
	await monitors.pass([LEAD], [pr(12, A)]);
	expect(w.mail).toHaveLength(1);
	await monitors.pass([LEAD], [pr(12, B, { reviewBotVerdictAtHead: null })]);
	expect(w.mail).toHaveLength(1);
	await monitors.pass([LEAD], [pr(12, B, { isCiGreen: false })]);
	expect(w.mail).toHaveLength(1);
	await monitors.pass([LEAD], [pr(12, B)]);
	expect(w.mail.map((sent) => sent.body)).toEqual([expect.stringContaining("#12 at aaaaaaa"), expect.stringContaining("#12 at bbbbbbb")]);
});

test("a PR watch on every open PR takes PRs opened after it was armed, one mail a pass for every PR newly met", async () => {
	const w = world();
	const monitors = w.open();
	await monitors.watchPrs({ sessionId: LEAD }, { name: "all-ready", prs: ["open"], require: ["ci-green-at-head", "bot-approved-at-head"] });
	await monitors.pass([LEAD], [pr(12, A, { isCiGreen: false })]);
	expect(w.mail).toEqual([]);
	await monitors.pass([LEAD], [pr(12, A), pr(13, B)]);
	expect(w.mail).toHaveLength(1);
	expect(w.mail[0]!.body).toContain("#12 at aaaaaaa");
	expect(w.mail[0]!.body).toContain("#13 at bbbbbbb");
});

test("a PR watch that acts runs the action as its owner for each PR newly met", async () => {
	const w = world();
	const monitors = w.open();
	await monitors.watchPrs({ sessionId: LEAD }, { name: "merge-12", prs: ["#12"], require: ["ci-green-at-head"], then: { kind: "act", action: "actions.fixers.auto-merge", input: { on: true } } });
	await monitors.pass([LEAD], [pr(12, A, { reviewBotVerdictAtHead: null }), pr(13, B)]);
	expect(w.calls).toEqual([{ as: LEAD, operation: "actions.fixers.auto-merge", input: { on: true, pr: 12 } }]);
	expect(w.mail[0]!.body).toContain("ran actions.fixers.auto-merge");
});

test("a new-head watch that asks CodeRabbit to resolve runs once for each head it has not fired for, before CI says anything", async () => {
	const w = world();
	const monitors = w.open();
	await monitors.watchPrs({ sessionId: LEAD }, { name: "resolve-1", prs: ["1"], require: ["new-head"], then: { kind: "act", action: "actions.fixers.resolveCodeRabbit", input: {} } });
	await monitors.pass([LEAD], [pr(1, A, { isCiGreen: false, reviewBotVerdictAtHead: null })]);
	expect(w.calls).toEqual([{ as: LEAD, operation: "actions.fixers.resolveCodeRabbit", input: { pr: 1 } }]);
	await monitors.pass([LEAD], [pr(1, A, { isCiGreen: false, reviewBotVerdictAtHead: null })]);
	expect(w.calls).toHaveLength(1);
	await monitors.pass([LEAD], [pr(1, B, { isCiGreen: false, reviewBotVerdictAtHead: null })]);
	expect(w.calls.map((call) => call.input)).toEqual([{ pr: 1 }, { pr: 1 }]);
});

test("new-head with ci-green-at-head fires only once CI is green at that head", async () => {
	const w = world();
	const monitors = w.open();
	await monitors.watchPrs({ sessionId: LEAD }, { name: "green-12", prs: ["12"], require: ["new-head", "ci-green-at-head"] });
	await monitors.pass([LEAD], [pr(12, A, { isCiGreen: false })]);
	expect(w.mail).toEqual([]);
	await monitors.pass([LEAD], [pr(12, A)]);
	expect(w.mail.map((sent) => sent.body)).toEqual([expect.stringContaining("#12 at aaaaaaa")]);
	await monitors.pass([LEAD], [pr(12, A)]);
	expect(w.mail).toHaveLength(1);
});

test("a PR watch names real PR numbers and known requirements", async () => {
	const w = world();
	const monitors = w.open();
	await expect(monitors.watchPrs({ sessionId: LEAD }, { name: "bad", prs: ["twelve"], require: ["ci-green-at-head"] })).rejects.toThrow("or [\"open\"] for every open pull request");
	await expect(monitors.watchPrs({ sessionId: LEAD }, { name: "bad", prs: ["12"], require: ["merged"] })).rejects.toThrow("ci-green-at-head");
});

test("every owner holds at most five monitors", async () => {
	const w = world();
	const monitors = w.open();
	for (const index of [1, 2, 3, 4, 5]) await monitors.wakeAt({ sessionId: LEAD }, { name: `tick-${index}`, everyMinutes: 60 });
	await expect(monitors.wakeAt({ sessionId: LEAD }, { name: "tick-6", everyMinutes: 60 })).rejects.toThrow("5 monitors");
	await monitors.wakeAt({ sessionId: "sess-other" }, { name: "tick-1", everyMinutes: 60 });
});

test("a PR watch that acts is checked for every PR it names when it is armed, and never acts on every open PR", async () => {
	const w = world();
	const monitors = w.open();
	await monitors.watchPrs({ sessionId: LEAD }, { name: "merge-both", prs: ["12", "13"], require: ["ci-green-at-head"], then: { kind: "act", action: "actions.fixers.auto-merge", input: { on: true } } });
	expect(w.checked).toEqual([
		{ as: LEAD, operation: "actions.fixers.auto-merge", input: { on: true, pr: 12 } },
		{ as: LEAD, operation: "actions.fixers.auto-merge", input: { on: true, pr: 13 } },
	]);
	await expect(monitors.watchPrs({ sessionId: LEAD }, { name: "close-12", prs: ["12"], require: ["ci-green-at-head"], then: { kind: "act", action: "actions.fixers.close", input: {} } })).rejects.toThrow("close asks for confirmation");
	await expect(monitors.watchPrs({ sessionId: LEAD }, { name: "merge-all", prs: ["open"], require: ["ci-green-at-head"], then: { kind: "act", action: "actions.fixers.auto-merge", input: { on: true } } })).rejects.toThrow("names its PRs");
	expect((await monitors.listFor({ sessionId: LEAD })).map((record) => record.name)).toEqual(["merge-both"]);
});

test("a watch armed while GitHub's heads cannot be read says so, and waits for a head other than the one last read", async () => {
	const w = world();
	w.heads({ lastRead: async () => [{ number: 12, head: A }], live: async () => { throw new Error("GitHub's rate limit is spent"); } });
	const monitors = w.open();
	const armed = await monitors.watchPrs({ sessionId: LEAD }, { name: "ready-12", prs: ["12"], require: ["ci-green-at-head"] });
	expect(armed.warning).toBe("GitHub's current heads could not be read (GitHub's rate limit is spent), so the heads last read (#12 at aaaaaaa) count as seen: the watch fires only once a PR's head changes.");
	await monitors.pass([LEAD], [pr(12, A)]);
	expect(w.mail).toEqual([]);
	await monitors.pass([LEAD], [pr(12, B)]);
	expect(w.mail.map((sent) => sent.body)).toEqual([expect.stringContaining("#12 at bbbbbbb")]);
});

test("a watch armed from saved state keeps its armed and superseded heads after the store is reopened", async () => {
	const w = world();
	w.heads({ lastRead: async () => [{ number: 12, head: A }], live: async () => new Map([[12, B]]) });
	await w.open().watchPrs({ sessionId: LEAD }, { name: "ready-12", prs: ["12"], require: ["ci-green-at-head"] });
	const reopened = w.open();
	expect((await reopened.listFor({ sessionId: LEAD }))[0]).toMatchObject({ pr: { armedHeads: { "12": B }, staleHeads: { "12": A } } });
	await reopened.pass([LEAD], [pr(12, A)]);
	expect(w.mail).toEqual([]);
});
