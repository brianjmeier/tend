import { afterEach, describe, expect, test } from "bun:test";

import type { ActionCaller } from "tend";
import { agentCaller } from "tend/testing";

import { BLOCKED_LABEL, gateRefusal } from "../pr-gates";
import { blockingOf } from "./leases";
import { tendOf, type Tend } from "./testing/tend";
import { headOf, ME, type World, type WorldPull } from "./testing/world";

const BRANCH = "brian/the-4451";
const PUFFIN = "sess-puffin";
const LEAD = { kind: "lead", id: "sess-sandy", name: "sandy-bear" } as const;
const BRIAN = { kind: "brian" } as const;
const NAMING = { reason: "waits on Brian's GC naming decision", waitsOn: { kind: "ask" as const, id: "ask-naming" } };
const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const unheld = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world);
	stands.push(tend);
	return tend;
};
const owned = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world, { workers: [{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead: 1 }] });
	stands.push(tend);
	return tend;
};
const draft4451 = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 4451, author: ME, ci: "green", isDraft: true, branch: BRANCH, remembered: {}, ...over });
const readies = (tend: Tend) => tend.happened.filter((event) => event.kind === "setDraft" && !event.draft);
const labels = (tend: Tend) => tend.happened.filter((event) => event.kind === "label");
const reviewers = (tend: Tend) => tend.happened.filter((event) => event.kind === "started");
const actionError = (tend: Tend) => tend.store().listed().find((each) => each.gh.number === 4451)!.memory.actionError;
const blockersIn = async (tend: Tend) => (await tend.leases.book()).leases[0]!.gates.filter((gate) => gate.until.kind === "blocker");

const selfReviewApproves = async (tend: Tend) => {
	await tend.tick();
	const reviewer = reviewers(tend)[0]!.session;
	await tend.reports.review(reviewer, { pr: 4451, event: "APPROVE", why: "clean and small" });
	tend.worker(reviewer, "resting");
	await tend.tick();
	return reviewer;
};

describe("readied: a self-review approval takes a draft out of draft only with CI green and no blocker open", () => {
	test("pending CI leaves it a draft and says so; CI turning green undrafts it without a new self-review", async () => {
		const tend = await unheld({ prs: [draft4451({ ci: "running" })] });
		await selfReviewApproves(tend);
		expect(readies(tend)).toEqual([]);
		expect(actionError(tend)).toBe(`held: required CI is not green at ${headOf(4451).slice(0, 7)}`);

		tend.github(4451, { ci: "green" });
		await tend.refresh();
		await tend.tick();
		expect(readies(tend)).toEqual([{ kind: "setDraft", pr: 4451, draft: false }]);
		expect(reviewers(tend)).toHaveLength(1);
		expect(actionError(tend)).toBeNull();
	});

	test("failing CI leaves it a draft", async () => {
		const tend = await unheld({ prs: [draft4451({ ci: "failing", failingChecks: ["unit"] })] });
		await selfReviewApproves(tend);
		expect(readies(tend)).toEqual([]);
	});

	test("an open blocker leaves it a draft and names the blocker; when the last one clears, it undrafts without a new self-review", async () => {
		const tend = await unheld({ prs: [draft4451()] });
		await tend.tick();
		const { id } = await tend.press.block(4451, LEAD, NAMING);
		await selfReviewApproves(tend);
		expect(readies(tend)).toEqual([]);
		expect(actionError(tend)).toBe("held: blocker 'waits on Brian's GC naming decision' set by sandy-bear");
		expect((await tend.leases.feed()).map((entry) => entry.what)).toContain("kept a draft after its self-review approved: held: blocker 'waits on Brian's GC naming decision' set by sandy-bear");

		await tend.press.unblock(4451, BRIAN, id);
		await tend.tick();
		expect(readies(tend)).toEqual([{ kind: "setDraft", pr: 4451, draft: false }]);
		expect(reviewers(tend)).toHaveLength(1);
	});

	test("with CI green, no blocker and the head approved, it undrafts, and the feed names the self-review session and why", async () => {
		const tend = await unheld({ prs: [draft4451()] });
		const reviewer = await selfReviewApproves(tend);
		expect(readies(tend)).toEqual([{ kind: "setDraft", pr: 4451, draft: false }]);
		const ready = (await tend.leases.feed()).find((entry) => entry.what === "ready")!;
		expect(ready.cause).toEqual({ session: reviewer, reason: `self-review approved head ${headOf(4451).slice(0, 7)}` });
	});
});

describe("who blocks and unblocks a PR", () => {
	test("the Lead, the owning Worker and Brian block and unblock; another Worker is refused", async () => {
		const tend = await owned({ prs: [draft4451()] });
		await tend.tick();
		const byLead = await tend.press.block(4451, LEAD, NAMING);
		const byOwner = await tend.press.block(4451, { kind: "session", id: PUFFIN, name: "windy-puffin" }, { reason: "the migration lands first", waitsOn: null });
		const byBrian = await tend.press.block(4451, BRIAN, { reason: "I read it first", waitsOn: null });
		await expect(tend.press.block(4451, { kind: "session", id: "sess-mink", name: "quick-mink" }, { reason: "mine", waitsOn: null })).rejects.toThrow("Only the Lead, the Worker that owns #4451");
		await expect(tend.press.unblock(4451, { kind: "session", id: "sess-mink", name: "quick-mink" }, byLead.id)).rejects.toThrow("Only the Lead, the Worker that owns #4451");
		expect((await blockersIn(tend)).map((gate) => gate.setBy)).toEqual([LEAD.id, PUFFIN, "brian"]);

		await tend.press.unblock(4451, { kind: "session", id: PUFFIN, name: "windy-puffin" }, byLead.id);
		await tend.press.unblock(4451, LEAD, byOwner.id);
		await tend.press.unblock(4451, BRIAN, byBrian.id);
		expect(await blockersIn(tend)).toEqual([]);
	});

	test("the Workers Lead blocks and unblocks by the refs the daemon says it wears, though it stands in another station", async () => {
		const tend = await owned({ prs: [draft4451()] });
		await tend.tick();
		const fixersOwn = [{ id: "sess-fixers-lead", refs: [{ kind: "fixers-lead", id: "lead" }] }];
		const wearing = (sessionId: string, callsign: string, refs: readonly { kind: string; id: string }[]): ActionCaller => Object.assign(agentCaller(sessionId), { callsign, refs });
		const workersLead = blockingOf(wearing("sess-sandy", "sandy-bear", [{ kind: "workers-lead", id: "lead" }]), fixersOwn);
		const plainWorker = blockingOf(wearing("sess-mink", "quick-mink", [{ kind: "worker", id: "w-9" }]), fixersOwn);
		const owner = blockingOf(wearing(PUFFIN, "windy-puffin", [{ kind: "worker", id: "w-1" }]), fixersOwn);
		expect(blockingOf(wearing("sess-mink", "quick-mink", [{ kind: "leads", id: "all" }]), fixersOwn).kind).toBe("session");
		expect(blockingOf(Object.assign(agentCaller("sess-mink", { stationId: "backlog", refs: [{ kind: "workers-lead", id: "lead" }] }), { callsign: "quick-mink" }), fixersOwn).kind).toBe("session");

		const byLead = await tend.press.block(4451, workersLead, NAMING);
		await expect(tend.press.block(4451, plainWorker, { reason: "mine", waitsOn: null })).rejects.toThrow("Only the Lead, the Worker that owns #4451");
		const byOwner = await tend.press.block(4451, owner, { reason: "the migration lands first", waitsOn: null });
		const byBrian = await tend.press.block(4451, blockingOf({ kind: "user" }, fixersOwn), { reason: "I read it first", waitsOn: null });
		expect((await blockersIn(tend)).map((gate) => gate.setBy)).toEqual(["sess-sandy", PUFFIN, "brian"]);

		await tend.press.unblock(4451, workersLead, byOwner.id);
		await expect(tend.press.unblock(4451, plainWorker, byLead.id)).rejects.toThrow("Only the Lead, the Worker that owns #4451");
		await tend.press.unblock(4451, owner, byLead.id);
		await tend.press.unblock(4451, blockingOf({ kind: "user" }, fixersOwn), byBrian.id);
		expect(await blockersIn(tend)).toEqual([]);
	});

	test("from a daemon that sends no refs, only a lead among Fixers' own sessions counts, and a refused Lead is not told to ask itself", async () => {
		const tend = await owned({ prs: [draft4451()] });
		await tend.tick();
		const bare = (sessionId: string, callsign: string) => ({ kind: "agent", sessionId, callsign }) as ActionCaller;
		const fixersOwn = [{ id: "sess-fixers-lead", refs: [{ kind: "fixers-lead", id: "lead" }] }];
		expect(blockingOf(bare("sess-fixers-lead", "calm-heron"), fixersOwn)).toEqual({ kind: "lead", id: "sess-fixers-lead", name: "calm-heron" });
		const workersLead = blockingOf(bare("sess-sandy", "sandy-bear"), fixersOwn);
		expect(workersLead).toEqual({ kind: "session", id: "sess-sandy", name: "sandy-bear" });
		await expect(tend.press.block(4451, workersLead, NAMING)).rejects.toThrow("If #4451 must not leave draft, ask its Lead; if you are the Lead, ask the Worker that owns it.");
	});

	test("answering the linked ask clears the blocker and mails whoever set it", async () => {
		const tend = await unheld({ prs: [draft4451()] });
		await tend.tick();
		await tend.press.block(4451, LEAD, NAMING);
		await tend.tick();
		expect(await blockersIn(tend)).toHaveLength(1);

		tend.leases.answer("ask-naming");
		await tend.tick();
		expect(await blockersIn(tend)).toEqual([]);
		const mail = tend.leases.told().find((told) => told.to === LEAD.id)!;
		expect(mail.body).toContain("Your blocker 'waits on Brian's GC naming decision' set by sandy-bear on #4451 cleared itself: ask ask-naming is answered.");
	});

	test("the tend:blocked label is added and removed with the record", async () => {
		const tend = await unheld({ prs: [draft4451()] });
		await tend.tick();
		const { id } = await tend.press.block(4451, LEAD, NAMING);
		await tend.tick();
		expect(labels(tend)).toEqual([{ kind: "label", pr: 4451, name: BLOCKED_LABEL, on: true }]);
		await tend.tick();
		expect(labels(tend)).toHaveLength(1);

		await tend.press.unblock(4451, LEAD, id);
		await tend.tick();
		expect(labels(tend)).toEqual([{ kind: "label", pr: 4451, name: BLOCKED_LABEL, on: true }, { kind: "label", pr: 4451, name: BLOCKED_LABEL, on: false }]);
	});

	test("an agent's ready, auto-merge or merge is refused while blocked, naming the blocker; Brian's own press is not", async () => {
		const tend = await unheld({ prs: [draft4451()] });
		await tend.tick();
		await tend.press.block(4451, LEAD, NAMING);
		const agent = { kind: "session", id: "sess-dapper" } as const;
		await expect(tend.press.setDraft(4451, false, agent)).rejects.toThrow("#4451 is held by blocker 'waits on Brian's GC naming decision' set by sandy-bear");
		await expect(tend.press.autoMerge(4451, true, agent)).rejects.toThrow("blocker 'waits on Brian's GC naming decision'");
		expect(readies(tend)).toEqual([]);
		const blocker = (await blockersIn(tend))[0]!;
		expect(gateRefusal(4451, blocker)).toContain(`actions.fixers.unblock({ pr: 4451, id: "${blocker.name}" })`);

		await tend.press.setDraft(4451, false, BRIAN);
		expect(readies(tend)).toEqual([{ kind: "setDraft", pr: 4451, draft: false }]);
		const ready = (await tend.leases.feed()).find((entry) => entry.what === "ready")!;
		expect(ready.cause).toEqual({ session: null, reason: "ready: Brian's press" });
	});
});
