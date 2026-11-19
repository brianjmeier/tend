
import { afterEach, describe, expect, test } from "bun:test";

import { LANDING_JUDGMENT } from "../landing-judgment";
import { clockOf } from "../text";
import { CLOSER_REVIEW } from "./briefs";
import { COMMITS_ONLY_REF } from "../commits-only";
import { idOf } from "./testing/ledger"
import { BASE_HEAD } from "./testing/board";
import { AN_AGENT, batchedPullsOf, firstBriefing, FLAKY_TICKETS, tendOf, THE_LEAD, type Tend } from "./testing/tend";
import { BRIAN_WORKING_HOURS } from "../working-hours";
import { headOf, ME, NOW, type Happened, type World, type WorldPull } from "./testing/world";

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world);
	stands.push(tend);
	return tend;
};

const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", ...over });
const red = (number: number, over: Partial<WorldPull> = {}): WorldPull => mine(number, { ci: "failing", failingChecks: ["unit"], ...over });
const reviewed = (pull: WorldPull): WorldPull => ({ ...pull, remembered: { selfReviewedAtHead: true, ...pull.remembered } });
const PUSHED = "e".repeat(40);
const PREPARED = "d".repeat(40);

type Started = Extract<Happened, { kind: "started" }>;
const started = (tend: Tend) => tend.happened.filter((event): event is Started => event.kind === "started" && !String(event.goal).startsWith("Second pass on PR"));
const spoken = (tend: Tend) => tend.happened.filter((event) => event.kind === "spoken");
const hearsAfterBrief = (tend: Tend, words: string) => {
	const { started: brief, next } = firstBriefing(tend);
	expect(brief.goal).not.toContain(words);
	expect(next).toEqual({ kind: "spoken", session: brief.session, words, from: "user" });
};
const stopped = (tend: Tend) => tend.happened.filter((event) => event.kind === "stopped").map((event) => event.session);
const aborted = (tend: Tend) => tend.happened.filter((event) => event.kind === "aborted").map((event) => event.session);
const compacted = (tend: Tend) => tend.happened.filter((event) => event.kind === "compacted").map((event) => event.session);
const restored = (tend: Tend) => tend.happened.filter((event) => event.kind === "restored").map((event) => event.session);
const retired = (tend: Tend) => tend.happened.filter((event) => event.kind === "retired").map((event) => event.session);
const posted = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "posted" }> => event.kind === "posted");
const commented = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "commented" }> => event.kind === "commented");
const reviewRequested = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "reviewRequested" }> => event.kind === "reviewRequested");
const reminded = (tend: Tend) => spoken(tend).filter((event) => event.words.includes("ended without a report")).length;
const row = (tend: Tend, number: number) => {
	const seen = tend.seen().find((candidate) => candidate.number === number);
	if (seen === undefined) throw new Error(`#${number} is not on the page.`);
	return seen;
};

test("reciprocal cross-author bases leave one root and let the review tick finish", async () => {
	const tend = await standing({ switches: { reviewing: "on" }, prs: [
		{ number: 10, author: "alice", branch: "feature/a", base: "feature/b", requestedReviewers: [ME] },
		{ number: 11, author: "bob", branch: "feature/b", base: "feature/a", requestedReviewers: [ME] },
	] });
	await tend.tick();
	expect(row(tend, 11).stackedOn).toBeNull();
	expect(row(tend, 10).stackedOn).toBe(11);
	expect(started(tend).map((event) => event.pr)).toEqual([11, 10]);
});

test("a new thread reply at the same head wakes a fixer whose earlier obligations were handled", async () => {
	const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3668, { hasConflicts: true, ci: "running", threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-1" }], remembered: { selfReviewedAtHead: true } })] });
	await tend.tick();
	await tend.reports.fix("sess-1", { pr: 3668, verdict: "already-fixed" });
	tend.worker("sess-1", "resting");
	await tend.tick();
	expect(spoken(tend)).toEqual([]);
	tend.github(3668, { threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-2" }] });
	await tend.tick();
	expect(spoken(tend)).toHaveLength(1);
	expect(spoken(tend)[0]!.words).not.toContain("assignmentId");
});

test("a second ask at the same head wakes a reviewer after the first review posted", async () => {
	const pr = 3669;
	const head = headOf(pr);
	const tend = await standing({ switches: { reviewing: "on" }, prs: [{ number: pr, requestedReviewers: [ME] }] });
	await tend.tick();
	await tend.reports.review("sess-1", { pr, head });
	tend.worker("sess-1", "resting");
	tend.github(pr, { myReviewAt: head, requestedReviewers: [] });
	await tend.tick();
	tend.github(pr, { rereviewAsks: [{ id: "ask-B", at: Date.parse("2026-09-11T11:57:00Z") }] });
	await tend.tick();
	expect(spoken(tend).filter((event) => event.session === "sess-1")).toHaveLength(1);
	expect(posted(tend)).toHaveLength(1);
});

test("a conflict that main's move brings to a pushed head wakes the fixer once per base tip", async () => {
	const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3662, { baseHead: "c".repeat(40), hasConflicts: true })] });
	await tend.tick();
	expect(started(tend)).toMatchObject([{ pr: 3662, session: "sess-1" }]);
	await tend.reports.fix("sess-1", { pr: 3662, verdict: "fixed", pushed: PUSHED, head: PUSHED });
	tend.github(3662, { head: PUSHED, lastCommitBy: ME, hasConflicts: false });
	tend.worker("sess-1", "resting");
	await tend.tick();
	tend.github(3662, { baseHead: "d".repeat(40), hasConflicts: true });
	await tend.tick();
	await tend.tick();
	expect(started(tend)).toHaveLength(1);
	expect(spoken(tend)).toHaveLength(1);
});

describe("while GitHub refuses", () => {
	test("a worker archived in the meantime waits for GitHub, then is restored and woken: the PR's conversation goes on, briefed at the head GitHub has then", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3075, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3075, session: "sess-1" }]);
		tend.githubRefusesFor(60);
		tend.worker("sess-1", "archived");
		await tend.tick();
		expect(restored(tend)).toEqual([]);
		expect(spoken(tend)).toEqual([]);
		tend.wait(61);
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(restored(tend)).toEqual(["sess-1"]);
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3075") }]);
		expect(row(tend, 3075)).toMatchObject({ plate: "working", headline: "fixing" });
	});
});

describe("while the daemon is still standing a worker up", () => {
	test("a Refresh pressed meanwhile joins the tick under way: one worker, not two", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3075)] });
		let refreshed: Promise<void> = Promise.resolve();
		tend.whileDaemonStarts(async () => {
			refreshed = tend.refresh();
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
		await tend.tick();
		await refreshed;
		expect(started(tend)).toMatchObject([{ pr: 3075, session: "sess-1" }]);
		expect(row(tend, 3075)).toMatchObject({ plate: "working", headline: "fixing" });
	});
});

describe("a start the machine refuses", () => {
	test("a clone that fails on a full disk does not count as a failure at this head — the row says why, the next tick tries again, and the first start that goes through clears it", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3075)] });
		tend.daemonRefusesStarts("No space left on device");
		await tend.tick();
		expect(row(tend, 3075)).toMatchObject({ plate: "yours", refusal: expect.stringContaining("No space left on device") });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 3075)).toMatchObject({ plate: "yours", refusal: expect.stringContaining("No space left on device") });
		expect(row(tend, 3075).headline).not.toContain("failed");
		tend.daemonRefusesStarts(null);
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3075, session: "sess-1" }]);
		expect(row(tend, 3075)).toMatchObject({ plate: "working", refusal: null });
	});

	test("a pressed Fix it refuses stays refused on its row until pressed again", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		tend.daemonRefusesStarts("Capacity is spent.");
		await tend.press.fix(3260);
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ press: "Fix", refusal: expect.stringContaining("Capacity is spent.") });
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ press: "Fix", refusal: expect.stringContaining("Capacity is spent.") });
		tend.daemonRefusesStarts(null);
		await tend.press.fix(3260);
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3260, session: "sess-1" }]);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", refusal: null });
	});
});

describe("a pressed Fix", () => {
	test("starts a worker on the next tick, on the PR's branch, Fixing off or not; the row is Working with Stop", async () => {
		const tend = await standing({ prs: [red(3260, { branch: "brian/the-3260" })] });
		await tend.press.fix(3260);
		expect(started(tend)).toEqual([]);
		await tend.tick();
		const [worker] = started(tend);
		expect(worker).toMatchObject({ pr: 3260, session: "sess-1" });
		expect(worker!.goal).toContain("Fix PR #3260 (brian/the-3260 → main)");
		expect(worker!.goal).toContain("CI is failing; make it green.");
		expect(row(tend, 3260)).toMatchObject({ plate: "working", headline: "fixing", press: "Stop" });
		expect((await tend.remembered(3260)).session).toBe("sess-1");
	});

	test("a turn that ends by itself with nothing moved gets one reminder in its session while the fix is owed, and the second quiet end at the same facts leaves the PR to him", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		expect(reminded(tend)).toBe(1);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", press: "Stop" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "station trouble · failed once at this head · its turn ended with nothing changed after a reminder · with the lead", tone: "bad" });
		expect(started(tend)).toHaveLength(1);
	});

	test("each give-up mail names the head it stopped at, so a give-up after a push reads as new", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		const giveUp = async () => {
			await tend.press.fix(3260);
			await tend.tick();
			for (let ends = 1; ends <= 2; ends += 1) {
				tend.worker(started(tend).at(-1)!.session, "resting");
				await tend.tick();
			}
		};
		await giveUp();
		tend.github(3260, { head: PUSHED });
		await tend.tick();
		await giveUp();
		expect(tend.leadMails().map(({ body }) => body.split("\n").filter((line) => line.startsWith("Station trouble") || line.startsWith("Retrying")))).toEqual([
			[`Station trouble on #3260 at ${headOf(3260).slice(0, 8)} (PR 3260, fix lane): its worker gave up.`, `Retrying cannot fix it; the station stopped trying at head ${headOf(3260).slice(0, 8)}.`],
			[`Station trouble on #3260 at ${PUSHED.slice(0, 8)} (PR 3260, fix lane): its worker gave up.`, `Retrying cannot fix it; the station stopped trying at head ${PUSHED.slice(0, 8)}.`],
		]);
	});

	test("a fixer's report filed after the station gave up on its quiet turns still settles the fix when the head has not moved", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		for (let ends = 1; ends <= 2; ends += 1) {
			tend.worker("sess-1", "resting");
			await tend.tick();
		}
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix" });
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 3260).plate).not.toBe("needsYou");
		expect(started(tend)).toHaveLength(1);
	});

	test("a report filed after the station closed the assignment after its program crashed hears that it was closed and what to do next, not 'stale'", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		for (let crashes = 1; crashes <= 4; crashes += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		const refused = tend.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed" });
		await expect(refused).rejects.toThrow("comes after the station closed this session's assignment");
		await expect(refused).rejects.toThrow("actions.fixers.explain");
		await expect(refused).rejects.not.toThrow("stale");
	});

	test("a report filed again after the first one landed late is taken as already recorded: no refusal, nothing settled twice", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		const settled = { row: row(tend, 3260), spoken: spoken(tend).length, started: started(tend).length };
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed" });
		await tend.tick();
		expect({ row: row(tend, 3260), spoken: spoken(tend).length, started: started(tend).length }).toEqual(settled);
	});

	test("a turn that ends by itself having moved something is no strike and earns a fresh reminder; two quiet ends in a row after it leave the PR to him", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true }, threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-1" }] })] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().memories.get(3260)?.failures.fix?.count ?? 0).toBe(0);
		expect(reminded(tend)).toBe(1);
		tend.github(3260, { threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-2", lastBy: ME }] });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().memories.get(3260)?.failures.fix?.count ?? 0).toBe(0);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", press: "Stop" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(reminded(tend)).toBe(2);
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "station trouble · failed once at this head · its turn ended with nothing changed after a reminder · with the lead" });
	});

	test.each<[string, Partial<WorldPull>]>([
		["a comment of his own on the PR", { comments: [{ id: "c-mine", at: Date.parse(NOW) - 60_000, by: ME, words: "Pushed the guard; CI is rerunning." }] }],
		["a review of his own", { recordedReviews: [{ id: "r-mine", head: headOf(3260), by: ME, state: "COMMENTED", body: "Self-check done." }] }],
		["the PR put in the merge queue", { isQueued: true }],
		["auto merge turned on", { isAutoMergeOn: true }],
	])("a quiet turn end whose only progress is %s is no strike", async (_what, moved) => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.github(3260, moved);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().memories.get(3260)?.failures.fix?.count ?? 0).toBe(0);
	});

	test("a turn he started himself with words in the chat that ends with nothing moved is quiet too, measured from where the last turn left the facts: it gets the reminder", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true }, threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-1" }] })] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.github(3260, { threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-2", lastBy: ME }] });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().memories.get(3260)?.failures.fix?.count ?? 0).toBe(0);
		tend.worker("sess-1", "running");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(reminded(tend)).toBe(1);
		expect(tend.store().read().memories.get(3260)?.failures.fix?.count ?? 0).toBe(0);
	});

	test("his own stop from the chat is no failure: the worker he interrupted is never counted for it, however often", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		for (let stops = 1; stops <= 5; stops += 1) {
			tend.worker("sess-1", "stopped");
			await tend.tick();
		}
		expect(tend.store().read().memories.get(3260)?.failures.fix?.count ?? 0).toBe(0);
		expect(row(tend, 3260).plate).not.toBe("needsYou");
	});

	test("PR #3938 replayed: the fixer pushes, answers every thread and its turn ends without the report it could not reach — nothing counts as failed, nothing more is owed, so it is not woken and the PR is not given up", async () => {
		const threads = Array.from({ length: 7 }, (_, index) => ({ id: `thread-${index}`, lastId: `comment-${index}`, by: "alanpog", in: "CHANGES_REQUESTED" as const }));
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3938, { remembered: { selfReviewedAtHead: true }, changeRequestsAtHead: [{ id: "alan-review", by: "alanpog" }], changesRequestedBy: ["alanpog"], threads })] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3938, session: "sess-1" }]);
		tend.github(3938, { head: PUSHED, lastCommitBy: ME, ci: "running", changeRequestsAtHead: [], changesRequestedBy: [], changesRequestedAtOlderHeadBy: ["alanpog"], threads: threads.map((thread) => ({ ...thread, lastId: `${thread.lastId}-reply`, lastBy: ME })) });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect((await tend.remembered(3938)).failedAt).toBeNull();
		expect(spoken(tend)).toEqual([]);
		expect(started(tend)).toHaveLength(1);
		expect(commented(tend).filter((event) => event.body.includes("the claim is withdrawn"))).toEqual([]);
		expect(row(tend, 3938).plate).not.toBe("needsYou");
	});

	test("after a turn that moved the PR and left nothing owed, a turn he starts himself in the chat that moves nothing more is quiet: it gets the reminder", async () => {
		const threads = [{ id: "thread-0", lastId: "comment-0", by: "alanpog", in: "CHANGES_REQUESTED" as const }];
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3938, { remembered: { selfReviewedAtHead: true }, changeRequestsAtHead: [{ id: "alan-review", by: "alanpog" }], changesRequestedBy: ["alanpog"], threads })] });
		await tend.tick();
		tend.github(3938, { head: PUSHED, lastCommitBy: ME, ci: "running", changeRequestsAtHead: [], changesRequestedBy: [], changesRequestedAtOlderHeadBy: ["alanpog"], threads: threads.map((thread) => ({ ...thread, lastId: `${thread.lastId}-reply`, lastBy: ME })) });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
		tend.worker("sess-1", "running");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(reminded(tend)).toBe(1);
		expect(tend.store().read().memories.get(3938)?.failures.fix?.count ?? 0).toBe(0);
	});

	test("words he sends while the worker runs re-stamp its progress: a turn that moved the PR before he steered, and nothing after, is quiet: it gets the reminder", async () => {
		const threads = [{ id: "thread-0", lastId: "comment-0", by: "alanpog", in: "CHANGES_REQUESTED" as const }];
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3938, { remembered: { selfReviewedAtHead: true }, changeRequestsAtHead: [{ id: "alan-review", by: "alanpog" }], changesRequestedBy: ["alanpog"], threads })] });
		await tend.tick();
		tend.steer("sess-1");
		await tend.tick();
		tend.github(3938, { head: PUSHED, lastCommitBy: ME, ci: "running", changeRequestsAtHead: [], changesRequestedBy: [], changesRequestedAtOlderHeadBy: ["alanpog"], threads: threads.map((thread) => ({ ...thread, lastId: `${thread.lastId}-reply`, lastBy: ME })) });
		await tend.tick();
		tend.steer("sess-1");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(reminded(tend)).toBe(1);
		expect(tend.store().read().memories.get(3938)?.failures.fix?.count ?? 0).toBe(0);
	});

	test("words the person did not type, a station's brief or another agent's mail, reaching a running worker keep its progress stamp: a turn that moved the PR before them is no strike", async () => {
		const threads = [{ id: "thread-0", lastId: "comment-0", by: "alanpog", in: "CHANGES_REQUESTED" as const }];
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3938, { remembered: { selfReviewedAtHead: true }, changeRequestsAtHead: [{ id: "alan-review", by: "alanpog" }], changesRequestedBy: ["alanpog"], threads })] });
		await tend.tick();
		tend.mailed("sess-1");
		await tend.tick();
		tend.github(3938, { head: PUSHED, lastCommitBy: ME, ci: "running", changeRequestsAtHead: [], changesRequestedBy: [], changesRequestedAtOlderHeadBy: ["alanpog"], threads: threads.map((thread) => ({ ...thread, lastId: `${thread.lastId}-reply`, lastBy: ME })) });
		await tend.tick();
		tend.mailed("sess-1");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(tend.store().read().memories.get(3938)?.failures.fix?.count ?? 0).toBe(0);
	});

	test("a worker whose program crashes is woken again, up to three times at a head; the fourth crash leaves the PR to him, and Fix re-arms one more try", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		for (let wakes = 1; wakes <= 3; wakes += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
			expect(spoken(tend)).toHaveLength(wakes);
		}
		expect(row(tend, 3260)).toMatchObject({ plate: "working", press: "Stop" });
		tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(3);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "station trouble · failed 4 times at this head · the program exited · with the lead", tone: "bad" });
		expect(tend.leadMails()).toHaveLength(1);
		tend.wait(1);
		await tend.press.fix(3260);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toHaveLength(4);
		expect(row(tend, 3260)).toMatchObject({ plate: "working" });
		tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
		await tend.tick();
		expect(spoken(tend)).toHaveLength(4);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "station trouble · failed 5 times at this head · the program exited · with the lead" });
		expect(tend.leadMails()).toHaveLength(2);
	});

	test("a failed report decides nothing by itself: the quiet turn ends after it are strikes, and after the limit the row shows the worker's own reason", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		for (let wakes = 1; wakes <= 3; wakes += 1) {
			await tend.reports.fix("sess-1", { pr: 3260, verdict: "blocked", summary: "tests hang" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(spoken(tend)).toHaveLength(wakes);
		}
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "blocked", summary: "tests hang" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(3);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "station trouble · failed 4 times at this head · tests hang · with the lead" });
	});

	const parkedOnOutage = async (tend: Tend, pr: number) => {
		tend.checkerUnavailableFor("sess-1");
		await tend.reports.fix("sess-1", { pr, verdict: "blocked", summary: "The Safety checker is still down" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
	};

	test("a fixer that keeps failing on a Safety outage across three walls waits without counting failures, and the lead hears once that it waits for Safety", async () => {
		const tend = await standing({ prs: [red(3580, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3580);
		await tend.tick();
		const head = headOf(3580);
		for (let round = 1; round <= 3; round += 1) {
			await parkedOnOutage(tend, 3580);
			expect(tend.store().read().memories.get(3580)?.failures.fix).toBeUndefined();
			expect(row(tend, 3580)).toMatchObject({ headline: "waiting for the Safety checker; it retries when it answers", press: "Fix" });
			expect(spoken(tend)).toHaveLength(round - 1);
			tend.wait(61);
			await tend.tick();
			await tend.tick();
			expect(spoken(tend)).toHaveLength(round);
			expect(spoken(tend).at(-1)!.words.startsWith("What changed: the Safety checker may be answering again.")).toBe(true);
		}
		expect(tend.leadMails().map((mail) => mail.body.split("\n")[0])).toEqual([`Station trouble on #3580 at ${headOf(3580).slice(0, 8)} (PR 3580, fix lane): waiting for the Safety checker; it retries when it answers.`]);
		expect(tend.store().read().subjects.find((pr) => pr.gh.number === 3580)?.gh.head).toBe(head);
	});

	test("a fixer parked on a Safety outage starts again as soon as the checker answers, without waiting for the wall", async () => {
		const tend = await standing({ prs: [red(3580, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3580);
		await tend.tick();
		await parkedOnOutage(tend, 3580);
		tend.wait(5);
		await tend.tick();
		expect(spoken(tend)).toHaveLength(0);
		tend.checkerBack();
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		expect(spoken(tend)[0]!.words.startsWith("What changed: the Safety checker may be answering again.")).toBe(true);
	});

	test("when the wall passes with the checker still down, the probe's failure parks the fix again with no new mail", async () => {
		const tend = await standing({ prs: [red(3580, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3580);
		await tend.tick();
		await parkedOnOutage(tend, 3580);
		expect(tend.leadMails()).toHaveLength(1);
		tend.wait(61);
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		await parkedOnOutage(tend, 3580);
		expect(tend.leadMails()).toHaveLength(1);
		expect(row(tend, 3580)).toMatchObject({ headline: "waiting for the Safety checker; it retries when it answers" });
	});

	test("once the checker is back, an ordinary failure still counts and gives up to the lead as before", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		await parkedOnOutage(tend, 3260);
		tend.checkerBack();
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		for (let wakes = 2; wakes <= 4; wakes += 1) {
			await tend.reports.fix("sess-1", { pr: 3260, verdict: "blocked", summary: "tests hang" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(spoken(tend)).toHaveLength(wakes);
		}
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "blocked", summary: "tests hang" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(4);
		expect(row(tend, 3260)).toMatchObject({ headline: "station trouble · failed 4 times at this head · tests hang · with the lead" });
	});

	test("a fixer blocked on its database parks: ticks at the same head send no brief until the request resolves, then one that opens with what changed", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		await tend.reports.blocked("sess-1", { pr: 3260, reason: "no database for the integration tests", waitsOn: { kind: "lease-ready", requestId: "lease-shared-sess-1" } });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ headline: "waiting for its database", press: "Fix" });
		for (let pass = 1; pass <= 5; pass += 1) await tend.tick();
		expect(spoken(tend)).toEqual([]);
		expect(tend.store().read().memories.get(3260)?.failures.fix).toBeUndefined();
		tend.leaseReady("lease-shared-sess-1");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		expect(spoken(tend)[0]!.words.startsWith("What changed: its database is ready.")).toBe(true);
		expect(started(tend)).toHaveLength(1);
	});

	test("a fixer blocked on another pull request is briefed again once that one merges", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } }), mine(3261)] });
		await tend.press.fix(3260);
		await tend.tick();
		await tend.reports.blocked("sess-1", { pr: 3260, reason: "needs #3261's migration", waitsOn: { kind: "pr-merged", pr: 3261 } });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ headline: "waiting on #3261 to merge" });
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
		tend.github(3261, { isMerged: true });
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		expect(spoken(tend)[0]!.words.startsWith("What changed: #3261 is merged or closed.")).toBe(true);
	});

	test("a worker whose program fails after filing failed is woken again too, in its checkout: the turn end counts, not the report; a new head starts the count over", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		for (let failures = 1; failures <= 3; failures += 1) {
			await tend.reports.fix("sess-1", { pr: 3260, verdict: "blocked", summary: "tests hang" });
			tend.worker("sess-1", "failed");
			await tend.tick();
			expect(spoken(tend)).toHaveLength(failures);
		}
		expect(spoken(tend).map((event) => event.session)).toEqual(["sess-1", "sess-1", "sess-1"]);
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "blocked", summary: "tests hang" });
		tend.worker("sess-1", "failed");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(3);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "station trouble · failed 4 times at this head · its program exited with code 1 · with the lead" });
		tend.github(3260, { head: PUSHED });
		await tend.press.fix(3260);
		await tend.tick();
		expect(spoken(tend)).toHaveLength(4);
		tend.worker("sess-1", "failed");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(5);
	});

	test("new work at the same head starts its own assignment and a silent worker gets a fresh wake", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(() => tend.press.fix(3260)).toThrow("nothing owed");
		tend.github(3260, { threads: [{ by: "reviewer-alpha", id: "thread-new", lastId: "comment-new" }] });
		await tend.refresh();
		await tend.press.fix(3260);
		await tend.tick();
		expect(spoken(tend)).toHaveLength(2);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toHaveLength(3);
		expect(row(tend, 3260)).toMatchObject({ plate: "working" });
	});

	test("the relaunch needs no press when Fixing is on; the give-up still waits for him", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3260)] });
		await tend.tick();
		for (let wakes = 1; wakes <= 3; wakes += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
			expect(spoken(tend)).toHaveLength(wakes);
		}
		tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(3);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "station trouble · failed 4 times at this head · the program exited · with the lead" });
	});

	test("a fixer that crashed four times at a head the reviewer then approves leaves the fix loop: no wake, no failure on the row, Merge at the top", async () => {
		const afterHead = Date.parse(NOW) - 5 * 60_000;
		const gateSummary = { id: "gate-summary", at: afterHead, by: "github-actions", words: "## Observability Gate\n**Decision:** PASS" };
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3938, { reviewBot: "reviewedHead", changesRequestedBy: ["alanpog"], comments: [gateSummary], remembered: { selfReviewedAtHead: true } }), { number: 3473, requestedReviewers: [ME], waitingHours: 3473 }] });
		await tend.tick();
		for (let wakes = 1; wakes <= 3; wakes += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
		await tend.tick();
		expect(row(tend, 3938)).toMatchObject({ press: "Fix", headline: "station trouble · failed 4 times at this head · the program exited · with the lead" });
		tend.github(3938, { changesRequestedBy: [], isApproved: true, comments: [gateSummary, { id: "claim", at: afterHead, by: "alanpog", words: `<!-- prra:claim head=${headOf(3938)} -->` }] });
		await tend.tick();
		await tend.tick();
		expect(started(tend).filter((event) => event.pr === 3938)).toHaveLength(1);
		expect(spoken(tend).filter((event) => event.session === "sess-1")).toHaveLength(3);
		expect(row(tend, 3938)).toMatchObject({ plate: "ready", press: "Merge", headline: "ready — turn auto merge on", tone: "ok" });
		expect(tend.seen().map((seen) => seen.number)[0]).toBe(3938);
	});

	test("bot summaries and other agents' markers after his head start no fixer; the review bot's words with content do", async () => {
		const afterHead = Date.parse(NOW) - 5 * 60_000;
		const noise = [
			{ id: "gate-summary", at: afterHead, by: "github-actions", isBot: true, words: "## Observability Gate\n**Decision:** PASS_NO_OBSERVABILITY_NEEDED" },
			{ id: "codex-summary", at: afterHead, by: "chatgpt-codex-connector", isBot: true, words: "<!-- codex-pull-request-review-summary -->\n## Codex Review Summary" },
			{ id: "claim", at: afterHead, by: "alanpog", words: `<!-- prra:claim head=${headOf(3940)} -->\n\n🤖 pr-review-agent (running as @alanpog) started at head ${headOf(3940).slice(0, 7)}` },
			{ id: "bare-marker", at: afterHead, by: "alanpog", words: "<!-- linear-linkback -->" },
		];
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3940, { reviewBot: "reviewedHead", comments: noise, remembered: { selfReviewedAtHead: true } })] });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toEqual([]);
		tend.github(3940, { comments: [...noise, { id: "bot-finding", at: afterHead, by: "coderabbitai", isBot: true, words: "The retry never backs off." }] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3940 }]);
	});

	test("a ready-to-land PR of his owes no fix for what is said on it after its head, Fixing on", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3939, { isApproved: true, reviewBot: "reviewedHead", comments: [{ id: "note", at: Date.parse(NOW) - 5 * 60_000, by: "reviewer-alpha", words: "Nice one." }], threads: [{ by: "reviewer-alpha", in: "COMMENTED" }], remembered: { selfReviewedAtHead: true } })] });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 3939)).toMatchObject({ plate: "ready", press: "Merge" });
		expect(() => tend.press.fix(3939)).toThrow("nothing owed");
	});

	test("a person resumes yesterday's PR conversation without its old watchdog aborting or archiving the fresh turn", async () => {
		const tend = await standing({ prs: [mine(3662, { remembered: { selfReviewedAtHead: true, session: { id: "sess-human", state: "resting", role: "fix" } } })] });
		await tend.tick();
		tend.wait(24 * 60);
		tend.worker("sess-human", "running");
		await tend.tick();
		await tend.tick();
		expect(aborted(tend)).toEqual([]);
		expect(stopped(tend)).toEqual([]);
		expect(spoken(tend)).toEqual([]);
		expect((await tend.remembered(3662)).session).toBe("sess-human");
		expect(tend.isArchived("sess-human")).toBe(false);
	});

	test("a resumed PR turn keeps its fresh two-hour deadline across a station reload", async () => {
		const tend = await standing({ prs: [mine(3662, { remembered: { selfReviewedAtHead: true, session: { id: "sess-human", state: "resting", role: "fix" } } })] });
		await tend.tick();
		tend.wait(24 * 60);
		tend.worker("sess-human", "running");
		await tend.tick();
		tend.wait(61);
		tend.worker("sess-human", "running");
		await tend.reboot();
		await tend.tick();
		expect(aborted(tend)).toEqual([]);
		tend.wait(61);
		tend.worker("sess-human", "running");
		await tend.tick();
		expect(aborted(tend)).toEqual(["sess-human"]);
	});

	test("a worker silent for twenty minutes, or two hours old, has its turn aborted and the same conversation woken; the fourth stall leaves the PR to him", async () => {
		const stalled = await standing({ prs: [red(3260)] });
		await stalled.press.fix(3260);
		await stalled.tick();
		stalled.wait(21);
		await stalled.tick();
		expect(aborted(stalled)).toEqual(["sess-1"]);
		expect(stopped(stalled)).toEqual([]);
		expect(started(stalled).map((event) => event.session)).toEqual(["sess-1"]);
		expect(spoken(stalled)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3260") }]);
		expect(row(stalled, 3260)).toMatchObject({ plate: "working" });
		stalled.wait(21);
		await stalled.tick();
		stalled.wait(21);
		await stalled.tick();
		expect(spoken(stalled)).toHaveLength(3);
		stalled.wait(21);
		await stalled.tick();
		expect(aborted(stalled)).toEqual(["sess-1", "sess-1", "sess-1", "sess-1"]);
		expect(started(stalled)).toHaveLength(1);
		expect((await stalled.remembered(3260)).session).toBe("sess-1");
		expect(row(stalled, 3260)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "station trouble · failed 4 times at this head · stalled without a word · with the lead" });
		stalled.worker("sess-1", "running");
		stalled.wait(21);
		await stalled.tick();
		expect(stopped(stalled)).toEqual(["sess-1"]);
		expect(aborted(stalled)).toHaveLength(4);
		expect(row(stalled, 3260)).toMatchObject({ plate: "needsYou", press: "Fix" });

		const old = await standing({ prs: [red(3394)] });
		await old.press.fix(3394);
		await old.tick();
		for (let minute = 0; minute < 121; minute += 4) {
			old.worker("sess-1", "running");
			await old.tick();
		}
		expect(aborted(old)).toEqual(["sess-1"]);
		expect(spoken(old)).toMatchObject([{ session: "sess-1" }]);
		expect(started(old)).toHaveLength(1);
	});

	test("Fix with words on a PR that owes nothing starts a fixer that hears them after its brief; without words it still refuses", async () => {
		const tend = await standing({ prs: [mine(3260)] });
		expect(() => tend.press.fix(3260)).toThrow("Cannot fix #3260: nothing owed");
		await tend.press.fix(3260, "rebase onto main and squash the fixups");
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([3260]);
		hearsAfterBrief(tend, "rebase onto main and squash the fixups");
		expect(row(tend, 3260)).toMatchObject({ plate: "working" });
	});

	test("a worded Fix is done once its fixer reports; the next one needs new words, and reaches the fixer briefed at this head as one short station message, then his words", async () => {
		const tend = await standing({ prs: [mine(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260, "rebase onto main and squash the fixups");
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		const first = { kind: "spoken", session: "sess-1", words: "rebase onto main and squash the fixups", from: "user" } as const;
		expect(spoken(tend)).toEqual([first]);
		expect(() => tend.press.fix(3260)).toThrow("nothing owed");
		await tend.press.fix(3260, "now squash to one commit");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toMatchObject([first, { session: "sess-1", words: expect.stringContaining("This is new work on #3260 at the same head"), from: "station" }, { session: "sess-1", words: "now squash to one commit", from: "user" }]);
		expect(spoken(tend)).toHaveLength(3);
	});

	test("words the Fixers lead speaks for Brian on Fix start a fix, and ride the brief under the lead's own callsign", async () => {
		const tend = await standing({ prs: [mine(3260)] });
		await tend.press.fix(3260, "rebase onto main and squash the fixups", "lead");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		expect(firstBriefing(tend).started.goal).toContain(`${THE_LEAD} says: rebase onto main and squash the fixups`);
	});

	test("Fix with words on a draft of his starts a fixer, while Fixing and a wordless Fix still leave drafts alone", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [reviewed(red(3, { isDraft: true })), reviewed(mine(4, { isDraft: true }))] });
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(() => tend.press.fix(3)).toThrow("draft");
		await tend.press.fix(4, "split the migration out");
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([4]);
		hearsAfterBrief(tend, "split the migration out");
	});

	test("a fixer woken again on the same session does not hear Brian's words twice; a push by the worker clears them", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260, "keep the migration in one commit");
		await tend.tick();
		hearsAfterBrief(tend, "keep the migration in one commit");
		tend.worker("sess-1", "resting");
		await tend.tick();
		await expect(tend.press.fix(3260)).rejects.toThrow("#3260 already has a worker running.");
		await tend.tick();
		const his = { kind: "spoken", session: "sess-1", words: "keep the migration in one commit", from: "user" } as const;
		expect(spoken(tend)[1]!.words).not.toContain("keep the migration in one commit");
		expect(spoken(tend)).toMatchObject([his, { session: "sess-1", words: expect.stringContaining("ended without a report"), from: "station" }]);
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.github(3260, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect((await tend.remembered(3260)).instructions).toEqual([]);
	});

	test("a fixer that wakes with words he gave it as it rested does not hear them again when re-briefed", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260, "rebase onto main and squash the fixups");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.press.fix(3260, "now squash to one commit");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.press.fix(3260);
		await tend.tick();
		const heard = spoken(tend).filter((event) => event.from === "user").map((event) => event.words);
		expect(heard).toEqual(["rebase onto main and squash the fixups", "now squash to one commit"]);
	});

	test("a fixer woken for new work with his words does not hear them again when it is restarted", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260, "keep the migration in one commit");
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.github(3260, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.press.fix(3260, "now squash to one commit");
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		const heard = spoken(tend).filter((event) => event.from === "user" && event.session === "sess-1").map((event) => event.words);
		expect(spoken(tend).filter((event) => event.from === "station")).toHaveLength(2);
		expect(heard).toEqual(["keep the migration in one commit", "now squash to one commit"]);
	});

	test("a new session for the lane hears Brian's words after its brief, even when the one before it already heard them", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260, "keep the migration in one commit");
		await tend.tick();
		hearsAfterBrief(tend, "keep the migration in one commit");
		tend.daemonLoses("sess-1");
		await tend.tick();
		await expect(tend.press.fix(3260)).rejects.toThrow("#3260 already has a worker running.");
		await tend.tick();
		const fresh = started(tend).at(-1)!;
		expect(fresh.session).not.toBe("sess-1");
		expect(fresh.goal).not.toContain("keep the migration in one commit");
		expect(spoken(tend).filter((event) => event.from === "user")).toEqual([
			{ kind: "spoken", session: "sess-1", words: "keep the migration in one commit", from: "user" },
			{ kind: "spoken", session: fresh.session, words: "keep the migration in one commit", from: "user" },
		]);
	});

	test("an agent's words on Fix ride the brief under its callsign, never as Brian's", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260, "look at the flake", "agent");
		await tend.tick();
		const { started: brief } = firstBriefing(tend);
		expect(brief.goal).toContain(`\n${AN_AGENT} says: look at the flake`);
		expect(brief.goal).not.toContain(`@${ME} says`);
		expect(spoken(tend).map((event) => event.from)).not.toContain("user");
	});

	test("a push before the worker starts does not lose the words", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260, "keep the migration in one commit");
		tend.github(3260, { head: PUSHED });
		await tend.tick();
		hearsAfterBrief(tend, "keep the migration in one commit");
	});

	test("the brief makes the fixer the first line, switch on or pressed alike: it commits, and landing is not its call", async () => {
		const on = await standing({ switches: { fixing: "on" }, prs: [red(3260)] });
		await on.tick();
		expect(started(on)[0]!.goal).toContain("You are the first line on this fix");
		expect(started(on)[0]!.goal).not.toContain(LANDING_JUDGMENT);

		const pressed = await standing({ prs: [red(3260)] });
		await pressed.press.fix(3260);
		await pressed.tick();
		expect(started(pressed)[0]!.goal).toContain("You are the first line on this fix");
	});
});

test("a fixer reaped at the ceiling releases the self-review suspension", async () => {
	const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3670, { changesRequestedBy: ["reviewer-alpha"] })] });
	const waits = () => tend.draw().rows.find((candidate) => candidate.number === 3670)!.work.review.suspended;
	await tend.tick();
	expect(waits()).toBe("self-review waits: fix owed or findings going back to Workers (assignment 1)");
	tend.heldBy("sess-1", "sess-child");
	tend.wait(25);
	await tend.tick();
	expect(aborted(tend)).toEqual([]);
	expect(waits()).toBe("self-review waits: fix owed or findings going back to Workers (assignment 1)");
	tend.wait(100);
	await tend.tick();
	expect(aborted(tend)).toEqual(["sess-1"]);
	const reassigned = /\(assignment (\d+)\)/.exec(waits()!)![1];
	expect(reassigned).not.toBe("1");
	expect(waits()).toBe(`self-review waits: fix owed or findings going back to Workers (assignment ${reassigned})`);
	await tend.tick();
	expect(waits()).toBe(`self-review waits: fix owed or findings going back to Workers (assignment ${reassigned})`);
});

test("editing the last comment of a handled thread at the same head does not wake a fixer; a reply does", async () => {
	const asked = { by: "reviewer-alpha", id: "thread-1", lastId: "comment-1", severity: "P2" as const };
	const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3669, { ci: "running", threads: [asked], remembered: { selfReviewedAtHead: true } })] });
	await tend.tick();
	expect(started(tend)).toHaveLength(1);
	await tend.reports.fix("sess-1", { pr: 3669, verdict: "already-fixed" });
	tend.worker("sess-1", "resting");
	await tend.tick();
	tend.github(3669, { threads: [{ ...asked, severity: "P1" }] });
	tend.wait(5);
	await tend.tick();
	expect(spoken(tend)).toEqual([]);
	expect(started(tend)).toHaveLength(1);
	tend.github(3669, { threads: [{ ...asked, severity: "P1", lastId: "comment-2" }] });
	await tend.tick();
	expect(spoken(tend)).toHaveLength(1);
	expect(spoken(tend)[0]!.session).toBe("sess-1");
});

test("a reviewer waiting on its sub-Worker past the silence limit is neither reaped nor woken; once it takes its own turn again, a stall is reaped", async () => {
	const tend = await standing({ switches: { reviewing: "on" }, prs: [{ number: 3801, author: "bob", requestedReviewers: [ME] }] });
	await tend.tick();
	expect(started(tend)).toMatchObject([{ pr: 3801, session: "sess-1" }]);
	tend.heldBy("sess-1", "sess-child");
	tend.wait(25);
	await tend.tick();
	tend.wait(25);
	await tend.tick();
	expect(aborted(tend)).toEqual([]);
	expect(spoken(tend)).toEqual([]);
	expect(started(tend)).toHaveLength(1);
	expect(row(tend, 3801)).toMatchObject({ plate: "working" });
	tend.heldBy("sess-1", null);
	tend.worker("sess-1", "running");
	await tend.tick();
	tend.wait(21);
	await tend.tick();
	expect(aborted(tend)).toEqual(["sess-1"]);
});

test("a reviewer whose program waits for memory reads so, is spared the silence limit while it waits, and works once memory frees", async () => {
	const tend = await standing({ switches: { reviewing: "on" }, prs: [{ number: 3802, author: "bob", requestedReviewers: [ME] }] });
	await tend.tick();
	expect(started(tend)).toMatchObject([{ pr: 3802, session: "sess-1" }]);
	tend.waitsForMemory("sess-1", true);
	tend.wait(25);
	await tend.tick();
	tend.wait(60);
	await tend.tick();
	expect(aborted(tend)).toEqual([]);
	expect(started(tend)).toHaveLength(1);
	expect(row(tend, 3802)).toMatchObject({ plate: "queued", headline: "waiting for memory" });
	tend.waitsForMemory("sess-1", false);
	await tend.tick();
	expect(row(tend, 3802)).toMatchObject({ plate: "working", headline: "reviewing" });
});

test("a reviewer still waiting for memory past the two-hour ceiling is reaped like any other worker, never left waiting forever", async () => {
	const tend = await standing({ switches: { reviewing: "on" }, prs: [{ number: 3803, author: "bob", requestedReviewers: [ME] }] });
	await tend.tick();
	tend.waitsForMemory("sess-1", true);
	tend.wait(25);
	await tend.tick();
	tend.wait(100);
	await tend.tick();
	expect(aborted(tend)).toEqual(["sess-1"]);
});

test("a reviewer held for its agent's limit is spared while the hold stands, and reaped once the hold ended an hour ago (R-393)", async () => {
	const tend = await standing({ switches: { reviewing: "on" }, prs: [{ number: 3804, author: "bob", requestedReviewers: [ME] }] });
	await tend.tick();
	expect(started(tend)).toMatchObject([{ pr: 3804, session: "sess-1" }]);
	tend.waitsForAgent("sess-1", 30, true);
	tend.wait(25);
	await tend.tick();
	expect(aborted(tend)).toEqual([]);
	tend.wait(65);
	tend.waitsForAgent("sess-1", -60, false);
	await tend.tick();
	expect(aborted(tend)).toEqual(["sess-1"]);
});

describe("a fix worker's report", () => {
	const reported = async (report: Parameters<Tend["reports"]["fix"]>[1], github: Partial<WorldPull> = {}) => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(report.pr, { remembered: { selfReviewedAtHead: true } })] });
		await tend.tick();
		tend.drawAsk("sess-1");
		await tend.reports.fix("sess-1", report);
		tend.worker("sess-1", "resting");
		tend.github(report.pr, github);
		await tend.tick();
		return tend;
	};

	test("a question files under Needs you with Answer; the answer reaches the same worker at once as Brian's own words, and the row is Working again", async () => {
		const tend = await reported({ pr: 3260, verdict: "needs-brian", questions: ["keep both columns?"] });
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "asks you · keep both columns?", press: "Answer" });
		expect(started(tend)).toHaveLength(1);
		await tend.press.answer(3260, "keep both");
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "keep both", from: "user" }]);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toHaveLength(1);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", press: "Stop" });
	});

	test("an agent's answer reaches the worker as the agent's mail, never in Brian's voice", async () => {
		const tend = await reported({ pr: 3260, verdict: "needs-brian", questions: ["keep both columns?"] });
		await tend.press.answer(3260, "keep both", "agent");
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "keep both", from: "agent" }]);
	});

	test("a worker whose turn ends by itself after an answer, without reporting and with nothing moved, gets the reminder in its session first, and its next quiet end takes one strike: the fix is still owed, so it is woken as ordinary work", async () => {
		const tend = await reported({ pr: 3260, verdict: "needs-brian", questions: ["keep both columns?"] });
		await tend.press.answer(3260, "keep both");
		await tend.tick();
		const answered = spoken(tend).length;
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().memories.get(3260)?.failures.fix?.count ?? 0).toBe(0);
		expect(spoken(tend).slice(answered)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("ended without a report") }]);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().memories.get(3260)?.failures.fix?.count ?? 0).toBe(1);
	});

	test("a question filed while the worker is still saying its last words survives the rest that follows: the row keeps asking with Answer, no failure is counted, and the answer reaches the same worker", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3260)] });
		await tend.tick();
		tend.drawAsk("sess-1");
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "needs-brian", questions: ["keep both columns?"] });
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "asks you · keep both columns?", press: "Answer" });
		tend.worker("sess-1", "running");
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "asks you · keep both columns?", press: "Answer" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "asks you · keep both columns?", press: "Answer", refusal: null });
		expect(await tend.remembered(3260)).toMatchObject({ session: "sess-1", failedAt: null });
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		await tend.press.answer(3260, "keep both");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "keep both", from: "user" }]);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", press: "Stop" });
	});

	test("a push: the worker rests, the row stands under Done for now saying why it pushed, and nothing restarts at that head while CI decides", async () => {
		const tend = await reported({ pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED, why: "one-line fix, tests green" }, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		expect(row(tend, 3260)).toMatchObject({ plate: "landed", headline: "Pushed, waiting on review · one-line fix, tests green", tone: "ok", press: null, landing: { land: true, why: "one-line fix, tests green" } });
		expect(tend.ledger).toMatchObject([{ station: "fixers", lane: "fix", subject: { id: "#3260" }, stamp: PUSHED, land: true, why: "one-line fix, tests green", session: "sess-1" }]);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
	});

	const pushedWhileLedgerRefuses = async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.tick();
		tend.ledgerRefuses("EACCES: permission denied");
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED, why: "one-line fix, tests green" });
		tend.worker("sess-1", "resting");
		tend.github(3260, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		return tend;
	};

	test("a ledger that refuses the line never costs the landing: the push stands, and the line is written again on the PR's ladder until the ledger takes it", async () => {
		const tend = await pushedWhileLedgerRefuses();
		expect(tend.ledger).toEqual([]);
		expect(tend.troubles()).toBe("#3260 ledger: Could not write #3260's landing to the ledger: EACCES: permission denied.");
		expect(row(tend, 3260)).toMatchObject({ plate: "landed", headline: "Pushed, waiting on review · one-line fix, tests green" });
		tend.ledgerRefuses(null);
		await tend.tick();
		await tend.tick();
		expect(tend.ledger).toMatchObject([{ station: "fixers", lane: "fix", subject: { id: "#3260" }, stamp: PUSHED, land: true, session: "sess-1" }]);
		expect(tend.troubles()).toBe("");
		expect(tend.leadMails()).toEqual([]);
		expect(started(tend)).toHaveLength(1);
	});

	test("a fix report acknowledged in the mailbox but not in memory is let go by the next pass, and its trouble with it", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED, why: "one-line fix, tests green" });
		tend.worker("sess-1", "resting");
		tend.github(3260, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		tend.fileRefusesIn(4, "disk full while acknowledging");
		await tend.tick();
		expect(tend.troubles()).toBe("#3260 ack: disk full while acknowledging");
		await tend.tick();
		expect(tend.troubles()).toBe("");
		expect(row(tend, 3260)).toMatchObject({ plate: "landed", headline: "Pushed, waiting on review · one-line fix, tests green" });
		expect(tend.ledger).toHaveLength(1);
		expect(tend.leadMails()).toEqual([]);
	});

	test("a ledger that keeps refusing reaches the Fixers lead once its ladder runs out", async () => {
		const tend = await pushedWhileLedgerRefuses();
		for (let pass = 1; pass <= 20; pass += 1) await tend.tick();
		expect(tend.leadMails().map(({ body }) => body.split("\n")[0])).toEqual([`Station trouble on #3260 at ${PUSHED.slice(0, 8)} (PR 3260, fix lane): the station could not record what landed.`]);
		expect(row(tend, 3260)).toMatchObject({ plate: "stuck", headline: "station trouble · Could not write #3260's landing to the ledger: EACCES: permission denied. · with the lead" });
		expect(tend.ledger).toEqual([]);
	});

	test("station trouble never hides a PR that is ready to land: the lead keeps the trouble, the row offers the landing", async () => {
		const tend = await standing({ prs: [mine(5, { isApproved: true, reviewBot: "reviewedHead", remembered: { selfReviewedAtHead: true } })] });
		await tend.tick();
		expect(row(tend, 5)).toMatchObject({ plate: "ready", press: "Merge" });
		const stuck = { kind: "ledger" as const, lane: "fix" as const, at: headOf(5), since: 0, attempts: 5, retryable: true, why: "Could not write #5's landing to the ledger: EACCES.", wait: 0, routed: true };
		await tend.rebootRemembering(5, (memory) => ({ ...memory, troubles: [stuck], unledgered: [{ station: "fixers", lane: "fix", subject: { id: "#5", url: "https://github.com/acme/repo/pull/5", title: "PR 5" }, stamp: headOf(5), land: true, session: "sess-1", why: "fixed", at: 0 }] }));
		tend.ledgerRefuses("EACCES");
		await tend.tick();
		expect(tend.troubles()).toContain("#5 ledger: Could not write #5's landing to the ledger");
		expect(row(tend, 5)).toMatchObject({ plate: "ready", press: "Merge" });
	});

	test("CI turning red at the head the worker pushed is a fix owed once more: the worker is woken at that head; nothing to do there, its pushed word leaves the row, and nothing more starts while CI stays red", async () => {
		const tend = await reported({ pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED, why: "one-line fix, tests green" }, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		tend.github(3260, { ci: "failing" });
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining(`Fix PR #3260 (brian/the-3260 → main) at head ${PUSHED.slice(0, 7)}`) }]);
		expect(row(tend, 3260)).toMatchObject({ plate: "working", headline: "fixing" });
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed", summary: "the unit job is flaky" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "yours", headline: "failing", headlineGate: "ci", landing: null });
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		expect(started(tend)).toHaveLength(1);
	});

	test("new blocking review threads and replies at a pushed head wake the author once, and unchanged feedback stays handled across a restart", async () => {
		const tend = await reported({ pr: 3787, verdict: "fixed", pushed: PUSHED, head: PUSHED }, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		const finding = { id: "codex-finding", by: "codex", isBot: true, severity: "P2" as const };
		tend.github(3787, { threads: [finding] });
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3787") }]);
		expect(row(tend, 3787)).toMatchObject({ plate: "working", headline: "fixing" });
		await tend.reports.fix("sess-1", { pr: 3787, verdict: "already-fixed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		await tend.reboot();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		tend.github(3787, { threads: [{ ...finding, id: "another-finding" }] });
		await tend.tick();
		expect(spoken(tend)).toHaveLength(2);
		await tend.reports.fix("sess-1", { pr: 3787, verdict: "already-fixed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		tend.github(3787, { threads: [{ ...finding, id: "another-finding", lastId: "another-finding-reply" }] });
		await tend.tick();
		expect(spoken(tend)).toHaveLength(3);
	});

	test("a new change request at a pushed head wakes the author once per submitted review", async () => {
		const tend = await reported({ pr: 3787, verdict: "fixed", pushed: PUSHED, head: PUSHED }, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		tend.github(3787, { changesRequestedBy: ["alice"] });
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		await tend.reports.fix("sess-1", { pr: 3787, verdict: "already-fixed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toHaveLength(1);
		tend.github(3787, { changesRequestedBy: [], changeRequestsAtHead: [{ id: "alice-second-review", by: "alice" }] });
		await tend.tick();
		expect(spoken(tend)).toHaveLength(2);
	});

	test("a ready PR's self-review waits for its fixer, and starts once the fixer answered nothing though the change request still stands", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3790, { changesRequestedBy: ["alice"] })] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3790, session: "sess-1", goal: expect.stringContaining("Fix PR #3790") }]);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		await tend.reports.fix("sess-1", { pr: 3790, verdict: "already-fixed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(started(tend)).toMatchObject([{ session: "sess-1" }, { pr: 3790, session: "sess-2", goal: expect.stringContaining("@brian's ready PR") }]);
		expect(spoken(tend)).toEqual([]);
		expect(row(tend, 3790)).toMatchObject({ plate: "working", headline: "self-review" });
	});

	test("with Fixing off, fresh feedback replaces Pushed with an actionable Fix row", async () => {
		const tend = await reported({ pr: 3787, verdict: "fixed", pushed: PUSHED, head: PUSHED }, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.press.switch("fixing", "off");
		tend.github(3787, { threads: [{ by: "alice" }] });
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
		expect(row(tend, 3787)).toMatchObject({ plate: "needsYou", press: "Fix" });
		expect(row(tend, 3787).headline).not.toContain("Pushed");
	});

	test("a fix held: Push runs in the station — the prepared commit leaves the fixer's clone without waking the fixer, and its push lands", async () => {
		const tend = await reported({ pr: 3260, verdict: "ready", why: "touches the deadline migration" });
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Push" });
		await tend.tick();
		await tend.press.push(3260);
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([{ kind: "gitPushed", checkout: "/clones/brian/the-3260", local: PREPARED, branch: "brian/the-3260", remoteHead: headOf(3260), rebases: false, baseHead: BASE_HEAD }]);
		expect(spoken(tend)).toEqual([]);
		tend.github(3260, { head: PREPARED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "landed", headline: "Pushed, waiting on review · pushed on Brian's Push" });
		expect(spoken(tend)).toEqual([]);
	});

	test("a fix held: when the station cannot push the prepared commit, Push says why and the fix stays held; its fixer commits only, so nobody is told to push, and the next Push lands", async () => {
		const tend = await reported({ pr: 3260, verdict: "ready", why: "touches the deadline migration" });
		tend.gitRefusesPushOnce("the fixer's clone is no longer at the prepared commit");
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", headline: "Fix ready · held: touches the deadline migration", tone: "warn", press: "Push" });
		expect(tend.ledger).toMatchObject([{ lane: "fix", land: false, why: "touches the deadline migration" }]);
		await expect(tend.press.push(3260)).rejects.toThrow("its fixer commits only: the fix stays held");
		expect(spoken(tend)).toEqual([]);
		expect(tend.store().read().memories.get(3260)?.actionError).toContain("no longer at the prepared commit");
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Push" });
		await tend.press.push(3260);
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([expect.objectContaining({ local: PREPARED })]);
		expect(spoken(tend)).toEqual([]);
	});

	test("a fix held: when git push itself fails on Push, the station keeps the prepared commit, tells no fixer, and pushes it itself on a later tick", async () => {
		const tend = await reported({ pr: 3260, verdict: "ready", why: "touches the deadline migration" });
		tend.gitPushFailsOnce("git push failed: fatal: could not read Username for 'https://github.com'");
		await tend.press.push(3260);
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([]);
		expect(spoken(tend)).toEqual([]);
		const failed = tend.store().read().memories.get(3260)!;
		expect(failed.troubles).toContainEqual(expect.objectContaining({ kind: "station", lane: "fix", why: expect.stringContaining("fatal: could not read Username") }));
		expect(failed.failures.fix).toBeUndefined();
		await tend.tick();
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([expect.objectContaining({ local: PREPARED })]);
		expect(spoken(tend)).toEqual([]);
		expect(tend.store().read().memories.get(3260)!.troubles.filter((trouble) => trouble.kind === "station")).toEqual([]);
	});

	const fromBeforeTheSplit = async (tend: Tend) => {
		tend.wear("sess-1", (tend.wornRefs("sess-1") ?? []).filter((ref) => ref.kind !== COMMITS_ONLY_REF));
		await tend.tick();
	};

	test("a fixer from before the split, told to push after a refused Push, the call comes back where the fixer does not push: it holds again and asks afresh, or quits without a word", async () => {
		const heldAgain = await reported({ pr: 3260, verdict: "ready", why: "touches the deadline migration" });
		await fromBeforeTheSplit(heldAgain);
		heldAgain.gitRefusesPushOnce("the fixer's clone has uncommitted changes");
		await heldAgain.press.push(3260);
		heldAgain.drawAsk("sess-1");
		await heldAgain.reports.beforeTheSplit("sess-1", { kind: "ready", head: PREPARED, summary: "done", heldFor: ["bigger-than-ask"], why: "the push hook rejected the migration" });
		heldAgain.worker("sess-1", "resting");
		await heldAgain.tick();
		expect(row(heldAgain, 3260)).toMatchObject({ plate: "needsYou", press: "Push", headline: "Fix ready · held: the push hook rejected the migration", held: { side: "fix" } });

		const quit = await reported({ pr: 3260, verdict: "ready", why: "touches the deadline migration" });
		await fromBeforeTheSplit(quit);
		quit.gitRefusesPushOnce("the fixer's clone has uncommitted changes");
		await quit.press.push(3260);
		quit.worker("sess-1", "running");
		await quit.tick();
		expect(row(quit, 3260)).toMatchObject({ headline: "Pushing · the fixer was told", held: null });
		quit.worker("sess-1", "resting");
		await quit.tick();
		expect(row(quit, 3260)).toMatchObject({ plate: "needsYou", press: "Push", held: { side: "fix" } });
	});

	test("Push with no fix held at the head is refused and tells no one", async () => {
		const tend = await reported({ pr: 3260, verdict: "already-fixed" });
		await expect(tend.press.push(3260)).rejects.toThrow("PR #3260 has no fix landing at head");
		expect(spoken(tend)).toEqual([]);
	});

	test("nothing to do: the worker rests, and nothing restarts at that head; a new head starts it again", async () => {
		const tend = await reported({ pr: 3260, verdict: "already-fixed" });
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
		tend.github(3260, { head: PUSHED, lastCommitBy: "reviewer-alpha" });
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3260") }]);
	});
});

describe("a report the station could not read", () => {
	test("is said on the row at once under Stuck and stays through what follows — the turns that end, the wakes, each asking for the report again — until the worker files a report that reads; a quiet turn end with nothing moved is a strike", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3260)] });
		await tend.tick();
		await tend.reports.refused("sess-1", "needs `why`");
		expect(row(tend, 3260)).toMatchObject({ plate: "stuck", press: null, headline: "report refused · needs `why` · asked again at its next wake", tone: "bad" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Your last report was refused: it needs `why`. File it again") }]);
		expect(row(tend, 3260)).toMatchObject({ plate: "stuck", headline: "report refused · needs `why` · asked again at its next wake" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "stuck", press: null, headline: "report refused · needs `why` · asked again at its next wake" });
		expect((await tend.remembered(3260)).failedAt).toBe(headOf(3260));
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED, why: "one-line fix, tests green" });
		tend.worker("sess-1", "resting");
		tend.github(3260, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "landed", headline: "Pushed, waiting on review · one-line fix, tests green" });
	});

	test("a moved head does not read it away — the word is still unread; Brian's press does, Fix or Stop", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3260), red(3261)] });
		await tend.tick();
		await tend.reports.refused("sess-1", "needs `land`");
		await tend.reports.refused("sess-2", "needs `land`");
		tend.github(3260, { head: PUSHED });
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "stuck", headline: "report refused · needs `land` · asked again at its next wake" });
		await tend.press.fix(3260, "file the report again with `land` and `why`");
		expect(row(tend, 3260).headline).not.toContain("report refused");
		await tend.press.stop(3261);
		expect(row(tend, 3261).headline).not.toContain("report refused");
	});
});

describe("Fixing on", () => {
	test("an ADR fix is proposed locally for inspection and waits for Push", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(1, { isAdr: true })] });
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(started(tend)[0]!.goal).toContain("Do not push: the station pushes after a second pass reads your work.");
		await tend.reports.fix("sess-1", { pr: 1, verdict: "ready", why: "the migration changes storage" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 1)).toMatchObject({ plate: "needsYou", press: "Push", headline: "Fix ready · held: the migration changes storage" });
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([]);
	});

	test("an ADR worker's unapproved pushed report, filed before the split, is a question for Brian under Needs you, never the Fixers lead's, including on a promoted draft", async () => {
		const ordinary = await standing({ switches: { fixing: "on" }, prs: [red(1, { isAdr: true })] });
		await ordinary.tick();
		await ordinary.reports.beforeTheSplit("sess-1", { kind: "pushed", head: PUSHED, summary: "done", why: "one-line fix, tests green" });
		ordinary.github(1, { head: PUSHED });
		ordinary.worker("sess-1", "resting");
		await ordinary.tick();
		expect(row(ordinary, 1)).toMatchObject({ plate: "needsYou", press: "Answer" });
		expect(row(ordinary, 1).headline).toContain("push without your Push approval");
		expect(ordinary.leadMails()).toEqual([]);

		const stacked = await standing({ switches: { fixing: "on" }, prs: [
			mine(2, { branch: "feature/base", base: "main" }),
			mine(3, { branch: "feature/child", base: "feature/base", isDraft: true, isAdr: true }),
		] });
		stacked.github(2, { isMerged: true });
		stacked.github(3, { base: "main" });
		await stacked.tick();
		await stacked.reports.beforeTheSplit("sess-1", { kind: "pushed", head: PUSHED, summary: "done", why: "one-line fix, tests green" });
		stacked.github(3, { head: PUSHED });
		stacked.worker("sess-1", "resting");
		await stacked.tick();
		expect(row(stacked, 3).headline).toContain("push without your Push approval");
		expect(stacked.happened.filter((event) => event.kind === "setDraft")).toEqual([]);
	});

	test("ADR Push approval checks the held head and an approved report still must match GitHub", async () => {
		const stale = await standing({ switches: { fixing: "on" }, prs: [red(1, { isAdr: true })] });
		await stale.tick();
		await stale.reports.fix("sess-1", { pr: 1, verdict: "ready", why: "inspect the migration" });
		stale.worker("sess-1", "resting");
		await stale.tick();
		stale.github(1, { head: PUSHED });
		await expect(stale.press.push(1)).rejects.toThrow("moved since the ADR fix was held");
		expect(spoken(stale)).toEqual([]);

		const approved = await standing({ switches: { fixing: "on" }, prs: [red(2, { isAdr: true })] });
		await approved.tick();
		await approved.reports.fix("sess-1", { pr: 2, verdict: "ready", why: "inspect the migration" });
		approved.worker("sess-1", "resting");
		await approved.tick();
		await approved.press.push(2);
		expect(approved.happened.filter((event) => event.kind === "gitPushed")).toEqual([expect.objectContaining({ local: PREPARED })]);
		expect(spoken(approved)).toEqual([]);
		await approved.tick();
		expect(row(approved, 2).plate).not.toBe("needsYou");
		expect(approved.leadMails()).toEqual([]);
	});

	test("an agent cannot use Fix words to release an ADR hold; the person's Push has the station push it", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(1, { isAdr: true })] });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 1, verdict: "ready", why: "needs an ADR decision" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		const before = spoken(tend).length;
		expect(() => tend.press.fix(1, "Push it.", "agent")).toThrow("ADR fix is held for a person");
		expect(() => tend.press.fix(1, undefined, "agent")).toThrow("ADR fix is held for a person");
		await expect(tend.press.push(1, "agent")).rejects.toThrow("Only a person can approve pushing");
		expect(spoken(tend)).toHaveLength(before);
		await tend.press.push(1);
		expect(spoken(tend)).toHaveLength(before);
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([expect.objectContaining({ local: PREPARED })]);
		const ordinary = await standing({ prs: [red(2)] });
		await ordinary.press.fix(2, "Please inspect the CI failure.", "agent");
		await ordinary.tick();
		expect(started(ordinary).map((event) => event.pr)).toEqual([2]);
	});

	test("an agent may request an ADR proposal but cannot seed release words before its fixer starts", async () => {
		const tend = await standing({ prs: [red(3, { isAdr: true })] });
		expect(() => tend.press.fix(3, "Push it.", "agent")).toThrow("Only a person may instruct an ADR fixer");
		await tend.press.fix(3, undefined, "agent");
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([3]);
		expect(started(tend)[0]!.goal).toContain("Do not push: the station pushes after a second pass reads your work.");
	});

	test("ordinary drafts stay out, but a direct stacked draft retargeted by GitHub after its main-based parent merged is rebased and undrafted after a push", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			reviewed(mine(1, { branch: "feature/base", base: "main" })),
			reviewed(mine(2, { branch: "feature/child", base: "feature/base", isDraft: true })),
			reviewed(red(3, { isDraft: true })),
		] });
		await tend.tick();
		expect(started(tend)).toEqual([]);
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([2]);
		expect(started(tend)[0]!.goal).toContain("PR #1 merged and this draft now points to main.");
		expect(started(tend)[0]!.goal).toContain("rebase onto FETCH_HEAD");
		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([{ kind: "setDraft", pr: 2, draft: false }]);
		expect(started(tend).map((event) => event.pr)).toEqual([2]);
	});

	test("a stacked draft already rebased off its parent when the merge is first seen is marked ready by the station, with no worker turn", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			reviewed(mine(1, { branch: "feature/base", base: "main" })),
			reviewed(mine(2, { branch: "feature/child", base: "feature/base", isDraft: true })),
		] });
		await tend.tick();
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main", head: PUSHED });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([{ kind: "setDraft", pr: 2, draft: false }]);
		expect(row(tend, 2).headline).not.toContain("stack rebase");
		expect(JSON.parse(tend.stacksFile()!).watches).toEqual({});
	});

	test("a stacked child whose head still contains the merged parent keeps its promotion and gets the stack-rebase brief", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			reviewed(mine(1, { branch: "feature/base", base: "main" })),
			reviewed(mine(2, { branch: "feature/child", base: "feature/base", isDraft: true })),
		] });
		await tend.tick();
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain(`PR #1 merged and this draft now points to main.`);
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([]);
		expect(JSON.parse(tend.stacksFile()!).watches["2"]).toMatchObject({ parent: 1, merged: true, parentHead: headOf(1), containsAt: headOf(2) });
	});

	test("a compare GitHub cannot answer keeps the stack rebase owed and the pass going, and is asked again next read", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			reviewed(mine(1, { branch: "feature/base", base: "main" })),
			reviewed(mine(2, { branch: "feature/child", base: "feature/base", isDraft: true })),
		] });
		await tend.tick();
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main", head: PUSHED });
		tend.githubRefusesCompare("HTTP 404: No common ancestor");
		await tend.tick();
		expect(JSON.parse(tend.stacksFile()!).watches["2"]).toMatchObject({ merged: true, parentHead: headOf(1) });
		expect(JSON.parse(tend.stacksFile()!).watches["2"].containsAt).toBeUndefined();
		tend.githubRefusesCompare(null);
		await tend.refresh();
		await tend.tick();
		expect(JSON.parse(tend.stacksFile()!).watches).toEqual({});
		expect(tend.happened.filter((event) => event.kind === "setDraft").at(-1)).toEqual({ kind: "setDraft", pr: 2, draft: false });
	});

	test("a merged stack watch saved without its parent's head is backfilled, then clears and the given-up stack rebase is let go", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			reviewed(mine(1, { branch: "feature/base", base: "main", isMerged: true })),
			reviewed(mine(2, { branch: "feature/child", base: "main", isDraft: true, head: PUSHED })),
		] });
		await tend.tick();
		tend.setStacksFile(JSON.stringify({ version: 1, watches: { "2": { parent: 1, branch: "feature/base", merged: true, head: PUSHED } } }));
		const why = "its turn ended with nothing changed";
		await tend.rebootRemembering(2, (memory) => ({ ...memory, failures: { fix: { at: PUSHED, count: 4, why, retryable: false, by: "worker", limitsKnown: true } }, troubles: [{ kind: "worker", lane: "fix", at: PUSHED, since: 0, attempts: 1, retryable: false, why, wait: 16, routed: false }] }));
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([{ kind: "setDraft", pr: 2, draft: false }]);
		expect(JSON.parse(tend.stacksFile()!).watches).toEqual({});
		const memory = JSON.parse(tend.stateFile()).memories["2"];
		expect(memory.failures.fix).toBeUndefined();
		expect(memory.troubles).toEqual([]);
	});

	test("a direct stacked child that is not a draft is rebased onto main too once its parent merged, left ready, and rebased once", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			reviewed(mine(1, { branch: "feature/base", base: "main" })),
			reviewed(mine(2, { branch: "feature/child", base: "feature/base" })),
		] });
		await tend.tick();
		expect(started(tend)).toEqual([]);
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([2]);
		expect(started(tend)[0]!.goal).toContain("PR #1 merged and this PR now points to main.");
		expect(started(tend)[0]!.goal).not.toContain("marks this PR ready for review");
		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([]);
		expect(started(tend).map((event) => event.pr)).toEqual([2]);
		expect(row(tend, 2).plate).not.toBe("needsYou");
	});

	test("a watched non-draft child stays watched across a daemon restart before its parent merges", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			mine(1, { branch: "feature/base", base: "main" }),
			mine(2, { branch: "feature/child", base: "feature/base" }),
		] });
		await tend.reboot();
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([2]);
	});

	test("a promoted draft stays draft when the pushed report is for an older head or an old base", async () => {
		for (const change of [{ head: "f".repeat(40) }, { base: "feature/other" }]) {
			const tend = await standing({ switches: { fixing: "on" }, prs: [
				mine(1, { branch: "feature/base", base: "main" }),
				mine(2, { branch: "feature/child", base: "feature/base", isDraft: true }),
			] });
			tend.github(1, { isMerged: true });
			tend.github(2, { base: "main" });
			await tend.tick();
			await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
			tend.github(2, { head: PUSHED, ...change });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([]);
		}
	});

	test("a promoted draft is restored if its head moves while GitHub marks it ready", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			mine(1, { branch: "feature/base", base: "main" }),
			mine(2, { branch: "feature/child", base: "feature/base", isDraft: true }),
		] });
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.duringUndraft(() => tend.github(2, { head: "f".repeat(40) }));
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([
			{ kind: "setDraft", pr: 2, draft: false },
			{ kind: "setDraft", pr: 2, draft: true },
		]);
	});

	test("an uncertain undraft response restores a promoted draft if its head moved", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			mine(1, { branch: "feature/base", base: "main" }),
			mine(2, { branch: "feature/child", base: "feature/base", isDraft: true }),
		] });
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.duringUndraft(() => tend.github(2, { head: "f".repeat(40) }));
		tend.githubRefusesUndraftAfterEffectOnce("connection lost after GitHub accepted ready");
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([
			{ kind: "setDraft", pr: 2, draft: false },
			{ kind: "setDraft", pr: 2, draft: true },
		]);
	});

	test("an uncertain undraft response is accepted only when GitHub still shows the pushed head ready on main", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			mine(1, { branch: "feature/base", base: "main" }),
			mine(2, { branch: "feature/child", base: "feature/base", isDraft: true }),
		] });
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.githubRefusesUndraftAfterEffectOnce("connection lost after GitHub accepted ready");
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([{ kind: "setDraft", pr: 2, draft: false }]);
		expect(row(tend, 2)).toMatchObject({ plate: "working", headline: "self-review" });
	});

	test("a manual retarget and a draft whose merged parent was itself stacked do not enter Fixing on", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			reviewed(mine(1, { branch: "feature/base", base: "main" })),
			reviewed(mine(2, { branch: "feature/manual", base: "feature/base", isDraft: true })),
			reviewed(mine(3, { branch: "feature/deeper", base: "feature/base" })),
			reviewed(mine(4, { branch: "feature/child", base: "feature/deeper", isDraft: true })),
		] });
		await tend.tick();
		tend.github(2, { base: "main" });
		tend.github(3, { isMerged: true });
		tend.github(4, { base: "main" });
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("the second-position draft stays watched across a daemon restart before its parent merges", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			mine(1, { branch: "feature/base", base: "main" }),
			mine(2, { branch: "feature/child", base: "feature/base", isDraft: true }),
		] });
		await tend.reboot();
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([2]);
	});

	test("an ADR draft promoted from a stack waits on its held rebase until Brian approves Push", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			mine(1, { branch: "feature/base", base: "main" }),
			mine(2, { branch: "feature/child", base: "feature/base", isDraft: true, isAdr: true }),
		] });
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 2, verdict: "ready", why: "ADR needs a diff check" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 2)).toMatchObject({ plate: "needsYou", press: "Push", headline: "Fix ready · held: ADR needs a diff check" });
		expect(started(tend)).toHaveLength(1);
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([]);
		await tend.press.push(2);
		await tend.reboot();
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([expect.objectContaining({ local: PREPARED })]);
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([{ kind: "setDraft", pr: 2, draft: false }]);
	});

	test("closing the watched parent without merging cannot promote its draft", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			reviewed(mine(1, { branch: "feature/base", base: "main" })),
			reviewed(mine(2, { branch: "feature/child", base: "feature/base", isDraft: true })),
		] });
		tend.github(1, { isClosed: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("every PR of his that owes a fix gets a worker, no press needed; one that owes nothing does not", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [reviewed(red(1)), reviewed(mine(2)), reviewed(red(3, { hasConflicts: true }))] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1, 3]);
		expect(row(tend, 2)).toMatchObject({ plate: "yours" });
	});

	test("not for a change request made at an older head — that waits for its reviewer, on Yours; the one at this head gets the worker", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [reviewed(mine(1, { changesRequestedAtOlderHeadBy: ["alan"] })), reviewed(mine(2, { changesRequestedBy: ["alan"] }))] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([2]);
		expect(row(tend, 1)).toMatchObject({ plate: "yours", press: null, headline: "waiting for @alan to re-review" });
		tend.github(1, { requestedReviewers: ["alan"] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([2]);
		expect(row(tend, 1)).toMatchObject({ plate: "yours", press: null, headline: "re-review asked of @alan" });
	});

	test("within capacity: the next worker starts when one finishes", async () => {
		const tend = await standing({ switches: { fixing: "on" }, capacity: 1, prs: [red(1), red(2)] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1]);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		await tend.reports.fix("sess-1", { pr: 1, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.worker("sess-1", "resting");
		tend.github(1, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1, 2]);
	});

	test("a stack is fixed root first: the child waits while its parent owes a fix", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(1, { branch: "b/1", base: "main" }), red(2, { branch: "b/2", base: "b/1" })] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1]);
		expect(row(tend, 2)).toMatchObject({ plate: "yours", landsAfter: 1 });
		await tend.reports.fix("sess-1", { pr: 1, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.worker("sess-1", "resting");
		tend.github(1, { head: PUSHED, lastCommitBy: ME, ci: "green", isApproved: true });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([1, 2]);
	});

	test("Fixing off: a PR that owes a fix starts no fixer and waits for his press; its self-review runs meanwhile", async () => {
		const tend = await standing({ prs: [red(1)] });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 1, goal: expect.stringContaining("Review PR #1") }]);
		const reviewed = await standing({ prs: [red(1, { remembered: { selfReviewedAtHead: true } })] });
		await reviewed.tick();
		await reviewed.tick();
		expect(started(reviewed)).toEqual([]);
		expect(row(reviewed, 1)).toMatchObject({ plate: "needsYou", press: "Fix" });
	});
});

describe("Reviewing on", () => {
	const asked = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, ci: "green", requestedReviewers: [ME], ...over });
	const short = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, ci: "green", isApprovalShort: true, ...over });

	test("a reviewer starts for each PR that asks Brian or is short of an approval, CI green; the rows are Working", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7), short(8)] });
		await tend.tick();
		expect(started(tend)).toMatchObject([
			{ pr: 7, goal: expect.stringContaining("Review PR #7") },
			{ pr: 8, goal: expect.stringContaining("Review PR #8") },
		]);
		expect(tend.seen().map((seen) => [seen.number, seen.plate, seen.headline])).toEqual([[7, "working", "reviewing"], [8, "working", "reviewing"]]);
	});

	test("not for a red CI, a draft, a muted PR, one already reviewed at this head, or one that wants nothing", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [
			asked(1, { ci: "failing" }),
			asked(2, { isDraft: true }),
			asked(3, { remembered: { muted: true } }),
			short(4, { myReviewAt: "4deadbeef".padEnd(40, "0") }),
			{ number: 5, ci: "green", isApproved: true },
			asked(6),
		] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([6]);
	});

	test("a PR Brian's reviewer requested changes on comes back for review when the author pushes — GitHub shows no approval short while a change request stands — and not while the head he asked at is still the head, nor for another reviewer's change request", async () => {
		const OLDER = "a".repeat(40);
		const tend = await standing({ switches: { reviewing: "on" }, prs: [
			{ number: 7, ci: "green", changesRequestedAtOlderHeadBy: [ME], myReviewAt: OLDER, myVerdictAt: OLDER },
			{ number: 8, ci: "green", changesRequestedBy: [ME], myReviewAt: headOf(8), myVerdictAt: headOf(8) },
			{ number: 9, ci: "green", changesRequestedAtOlderHeadBy: ["reviewer-beta"], myReviewAt: OLDER, myVerdictAt: OLDER },
		] });
		expect(row(tend, 7)).toMatchObject({ plate: "later", headline: "automatic review queued", press: null });
		expect(row(tend, 8)).toMatchObject({ plate: "later", headline: "requested changes at this head" });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 7, goal: expect.stringContaining("You reviewed aaaaaaa before") }]);
	});

	test("Reviewing off: nothing starts", async () => {
		const tend = await standing({ prs: [asked(7), short(8)] });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toEqual([]);
	});

	test("a review the reviewer lands is posted at once, at the head it reviewed, and the row stands under Done for now with its verdict and its reason", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7), asked(8)] });
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain(LANDING_JUDGMENT);
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE", head: "7deadbeef".padEnd(40, "0"), why: "one finding, already addressed" });
		await tend.reports.review("sess-2", { pr: 8, event: "REQUEST_CHANGES", why: "the same kind of change request landed on this repo last week" });
		tend.worker("sess-1", "resting");
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(posted(tend)).toMatchObject([{ kind: "posted", pr: 7, head: "7deadbeef".padEnd(40, "0"), event: "APPROVE" }, { pr: 8, event: "REQUEST_CHANGES" }]);
		expect((await tend.remembered(7)).draft).toBeNull();
		expect((await tend.remembered(7)).landing).toEqual({ land: true, why: "one finding, already addressed", verdict: "APPROVE" });
		expect(row(tend, 7)).toMatchObject({ plate: "landed", headline: "Reviewed · Approved · one finding, already addressed", tone: "ok" });
		expect(row(tend, 8)).toMatchObject({ plate: "landed", headline: "Reviewed · Changes requested · the same kind of change request landed on this repo last week" });
		expect(tend.ledger.map((record) => [record.subject.id, record.lane, record.land])).toEqual([["#7", "review", true], ["#8", "review", true]]);
	});

	test("a review the reviewer holds waits for Post under Needs you, the row saying the verdict and why; Post posts it, Discard drops it", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7), asked(8), asked(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE", hold: true, why: "first time reviewing this author" });
		await tend.reports.review("sess-2", { pr: 8, event: "REQUEST_CHANGES", hold: true, why: "it blocks a reviewer" });
		await tend.reports.review("sess-3", { pr: 9, event: "APPROVE", hold: true });
		tend.worker("sess-1", "resting");
		tend.worker("sess-2", "resting");
		tend.worker("sess-3", "resting");
		await tend.tick();
		expect(posted(tend)).toEqual([]);
		expect(row(tend, 9)).toMatchObject({ plate: "needsYou", press: "Post" });
		expect(row(tend, 7)).toMatchObject({ plate: "needsYou", headline: "Review ready · Approved · held: first time reviewing this author", tone: "warn", press: "Post", landing: { land: false, why: "first time reviewing this author" } });
		expect(row(tend, 8)).toMatchObject({ plate: "needsYou", headline: "Review ready · Changes requested · held: it blocks a reviewer" });
		expect(tend.ledger.map((record) => [record.subject.id, record.land, record.why])).toEqual([["#7", false, "first time reviewing this author"], ["#8", false, "it blocks a reviewer"], ["#9", false, "held for your eyes"]]);
		await tend.press.post(7);
		expect(posted(tend)).toMatchObject([{ pr: 7, event: "APPROVE" }]);
		expect(row(tend, 7).plate).not.toBe("needsYou");
		await tend.press.discard(8);
		expect((await tend.remembered(8)).draft).toBeNull();
		expect(posted(tend)).toHaveLength(1);
	});

	test("PR #4000 replayed: the author pushes mid-review, the reviewer holds its review at the new head, and Post posts it — no second reviewer, no new claim", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		const pushed = "7feedface".padEnd(40, "0");
		const reviewers = started(tend).length;
		const claimsOf = () => commented(tend).filter((event) => event.body.startsWith("<!-- tend:claim ")).length;
		const claims = claimsOf();
		tend.github(7, { head: pushed });
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE", hold: true, head: pushed, why: "first time reviewing this author" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 7)).toMatchObject({ plate: "needsYou", press: "Post" });
		await tend.press.post(7);
		await tend.tick();
		expect(posted(tend)).toMatchObject([{ pr: 7, head: pushed, event: "APPROVE" }]);
		expect(posted(tend)).toHaveLength(1);
		expect(started(tend)).toHaveLength(reviewers);
		expect(claimsOf()).toBe(claims);
	});

	test("an approval of an author I hold approvals from waits for Post, never naming the author; a request-changes review of theirs posts directly", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, holdApprovalsFrom: ["shaochong"], prs: [asked(7, { author: "shaochong" }), asked(8, { author: "shaochong" }), asked(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE", why: "one finding, already addressed" });
		await tend.reports.review("sess-2", { pr: 8, event: "REQUEST_CHANGES", why: "the retry loop never ends" });
		await tend.reports.review("sess-3", { pr: 9, event: "APPROVE", why: "two approvals already stand" });
		await tend.tick();
		expect(posted(tend)).toMatchObject([{ pr: 8, event: "REQUEST_CHANGES" }, { pr: 9, event: "APPROVE" }]);
		expect(row(tend, 7)).toMatchObject({ plate: "needsYou", press: "Post", landing: { land: false, why: "one finding, already addressed" } });
		expect(row(tend, 8).press).not.toBe("Post");
		const held = commented(tend).filter((event) => event.pr === 7 && event.body.startsWith("<!-- tend:held "));
		expect(held).toHaveLength(1);
		expect(held[0]!.body).toContain("@brian reads it first: one finding, already addressed");
		expect(held[0]!.body).not.toContain("shaochong");
		expect(commented(tend).filter((event) => event.pr === 8 && event.body.startsWith("<!-- tend:held "))).toEqual([]);
		await tend.press.post(7);
		expect(posted(tend)).toMatchObject([{ pr: 8 }, { pr: 9 }, { pr: 7, event: "APPROVE" }]);
	});

	test("the reviewer of an author I hold approvals from is briefed to review closer; another author's reviewer is not", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, holdApprovalsFrom: ["shaochong"], prs: [asked(7, { author: "shaochong" }), asked(9)] });
		await tend.tick();
		const goalOf = (pr: number) => started(tend).find((worker) => worker.goal.includes(`Review PR #${pr} `))!.goal;
		expect(goalOf(7)).toContain(CLOSER_REVIEW);
		expect(goalOf(9)).not.toContain(CLOSER_REVIEW);
	});

	test("a held report names what held it: a review held only on CI only waits, a fix held for its size asks Brian, each on the conversation that holds it — and a question carries its choices", async () => {
		const tend = await standing({ switches: { reviewing: "on", fixing: "on" }, prs: [asked(7), asked(8), { number: 9, author: ME, ci: "failing" }] });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 9, verdict: "ready", heldFor: ["bigger-than-ask"], why: "touches the deadline migration" });
		await tend.reports.review("sess-2", { pr: 7, event: "APPROVE", hold: true, heldFor: ["ci-pending"], why: "19 checks still running at filing" });
		await tend.reports.question("sess-3", { pr: 8, question: "Review the vendored copy too?", options: [{ label: "Skip it", consequence: "Only the first-party diff is reviewed.", press: "say" as const }] });
		await tend.tick();
		expect(posted(tend)).toEqual([]);
		expect(row(tend, 7)).toMatchObject({ plate: "needsYou", held: { side: "review", heldFor: ["ci-pending"], onlyWaits: true, conversation: "sess-2" } });
		expect(row(tend, 8)).toMatchObject({ plate: "needsYou", held: null, options: [{ label: "Skip it", consequence: "Only the first-party diff is reviewed.", press: null, guidance: null }] });
		expect(row(tend, 9)).toMatchObject({ plate: "needsYou", press: "Push", held: { side: "fix", heldFor: ["bigger-than-ask"], onlyWaits: false, conversation: "sess-1" } });
	});

	test("a held review tells the author by a plain comment — the reason, who reads it first, no verdict — and posts no review; a comment GitHub refuses still leaves the draft", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7), asked(8)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 7, event: "REQUEST_CHANGES", hold: true, why: "it changes the billing retry policy" });
		await tend.tick();
		tend.githubRefusesComments("secondary rate limit");
		await tend.reports.review("sess-2", { pr: 8, event: "APPROVE", hold: true });
		await tend.tick();
		tend.githubRefusesComments(null);
		expect(posted(tend)).toEqual([]);
		const told = commented(tend).filter((event) => event.body.startsWith("<!-- tend:held "));
		expect(told.map((event) => event.pr)).toEqual([7]);
		expect(told[0]!.body).toBe([
			`<!-- tend:held head=${headOf(7)} -->`,
			`☘️ Tend has reviewed head ${headOf(7).slice(0, 7)}, but the review is not posted automatically — @brian reads it first: it changes the billing retry policy`,
			"Nothing is needed from you yet. If it is blocking you, ping @brian.",
		].join("\n"));
		expect(row(tend, 8)).toMatchObject({ plate: "needsYou", press: "Post" });
	});

	describe("a held review waits on Brian: an ask at its head is answered at once with no worker; new commits re-review the diff", () => {
		const heldNotices = (tend: Tend, pr: number) => commented(tend).filter((event) => event.pr === pr && event.body.startsWith(`<!-- tend:held head=${headOf(pr)} -->`));
		const heldAndAsked = async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await tend.tick();
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE", hold: true, why: "it changes the billing retry policy" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			return tend;
		};

		test("the author's ask after the held notice gets one marked reply saying the review waits on Brian; later reads leave it answered", async () => {
			const tend = await heldAndAsked();
			tend.wait(10);
			tend.github(7, { rereviewAsk: { at: tend.now() } });
			await tend.tick();
			await tend.tick();
			await tend.tick();
			expect(heldNotices(tend, 7).map((event) => event.body.split("\n")[1])).toEqual([
				expect.stringContaining("the review is not posted automatically"),
				`☘️ Tend won't re-review yet: its review of head ${headOf(7).slice(0, 7)} is still waiting for @brian to read it, and nothing more is posted until then.`,
			]);
			expect(started(tend)).toHaveLength(1);
			expect(posted(tend)).toEqual([]);
		});

		test("new commits under a held review wake its reviewer to re-review the diff since, not the whole PR; held again, the notice says it looked at the new commits", async () => {
			const tend = await heldAndAsked();
			const pushed = "b".repeat(40);
			tend.github(7, { head: pushed });
			await tend.tick();
			expect(started(tend)).toHaveLength(1);
			expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining(`Refetch, review the diff since ${headOf(7).slice(0, 7)}`) }]);
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE", hold: true, why: "the retry policy moved again" });
			await tend.tick();
			const notices = commented(tend).filter((event) => event.body.includes(":held head="));
			expect(notices.map((event) => event.body.split("\n")[1])).toEqual([
				expect.stringContaining("the review is not posted automatically"),
				`☘️ Tend has reviewed the new commits since ${headOf(7).slice(0, 7)} up to head bbbbbbb, and the review is still held for @brian to read first: the retry policy moved again`,
			]);
			expect(posted(tend)).toEqual([]);
		});

		test("new commits under a held review that the re-review lands post the review at the new head", async () => {
			const tend = await heldAndAsked();
			tend.github(7, { head: "b".repeat(40) });
			await tend.tick();
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
			await tend.tick();
			expect(posted(tend)).toMatchObject([{ pr: 7, head: "b".repeat(40), event: "APPROVE" }]);
		});

		test("an ask from before the held notice is already answered by it", async () => {
			const tend = await heldAndAsked();
			tend.github(7, { rereviewAsk: {} });
			await tend.tick();
			expect(heldNotices(tend, 7)).toHaveLength(1);
		});
	});

	test("a reviewer that files its verdict and rests while GitHub is still answering has not quit: one review posted, nothing woken", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		tend.whileGitHubAnswers(async () => {
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
			tend.worker("sess-1", "resting");
		});
		await tend.tick();
		await tend.tick();
		expect(posted(tend)).toMatchObject([{ pr: 7, event: "APPROVE" }]);
		expect(spoken(tend)).toEqual([]);
		expect(started(tend)).toHaveLength(1);
	});

	describe("a review filed at a head the author force-pushed away is not posted there", () => {
		const PUSHED_AWAY = "c".repeat(40);
		const reviewedThenPushed = async (hold: boolean) => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await tend.tick();
			tend.github(7, { head: PUSHED_AWAY });
			await tend.tick();
			await tend.reports.review("sess-1", { pr: 7, head: headOf(7), event: "REQUEST_CHANGES", findings: ["the retry loop never ends"], hold, why: "it changes the billing retry policy" });
			await tend.tick();
			return tend;
		};

		test("a landing review posts nothing, tells no one, and its reviewer re-reviews the new head with its findings in hand", async () => {
			const tend = await reviewedThenPushed(false);
			expect(tend.reviewAttempts()).toBe(0);
			expect(posted(tend)).toEqual([]);
			expect(tend.leadMails()).toEqual([]);
			expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining(`Refetch, review the diff since ${headOf(7).slice(0, 7)}`) }]);
			await tend.reports.review("sess-1", { pr: 7, head: PUSHED_AWAY, event: "APPROVE" });
			await tend.tick();
			expect(posted(tend)).toMatchObject([{ pr: 7, head: PUSHED_AWAY, event: "APPROVE" }]);
		});

		test("a held review names no head that is gone: no held notice, and its reviewer re-reviews the new head", async () => {
			const tend = await reviewedThenPushed(true);
			expect(commented(tend).filter((event) => event.body.startsWith("<!-- tend:held "))).toEqual([]);
			expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining(`Refetch, review the diff since ${headOf(7).slice(0, 7)}`) }]);
			expect(tend.leadMails()).toEqual([]);
		});
	});

	test("a review GitHub refuses at the PR's own head is told to the Fixers lead once, in GitHub's words, and never posted again tick after tick", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		tend.githubRefusesReviews("review on acme/repo#7 refused: gh exited with status 1. gh: Unprocessable Entity (HTTP 422)");
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
		await tend.tick();
		await tend.tick();
		await tend.tick();
		expect(tend.reviewAttempts()).toBe(1);
		expect(tend.leadMails()).toHaveLength(1);
		expect(tend.leadMails()[0]!.body).toContain("#7");
		expect(tend.leadMails()[0]!.body).toContain("Unprocessable Entity (HTTP 422)");
		expect(tend.leadMails()[0]!.body).toContain("Retrying cannot fix it");
	});

	test("a review post gh cancelled mid-call is posted again by the station from the report, while every session waits for memory and no agent starts, and its row names that write", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		tend.githubCancelsPostOnce("review on acme/repo#7 refused: gh was cancelled.");
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)).toEqual([]);
		tend.waitsForMemory("sess-1", true);
		const before = { started: started(tend).length, spoken: spoken(tend).length, restored: restored(tend).length };
		tend.wait(1);
		await tend.tick();
		expect(row(tend, 7)).toMatchObject({ plate: "working", headline: "posting the review · retrying: review on acme/repo#7 refused: gh was cancelled." });
		tend.wait(1);
		await tend.tick();
		expect(posted(tend)).toMatchObject([{ pr: 7, event: "APPROVE" }]);
		expect({ started: started(tend).length, spoken: spoken(tend).length, restored: restored(tend).length }).toEqual(before);
	});


	describe("an ADR is never reviewed by the switch, only by a press — and a pressed review gives a verdict like any other", () => {
		test("with reviewing on, an asked ADR starts no worker and posts no claim; it waits under Needs you for a Review press", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7, { isAdr: true })] });
			await tend.tick();
			expect(started(tend)).toEqual([]);
			expect(posted(tend)).toEqual([]);
			expect(row(tend, 7)).toMatchObject({ plate: "needsYou", press: "Review" });
		});

		test("an ADR nobody asked me on is left under Later, saying why", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [{ number: 7, ci: "green", isAdr: true, isApprovalShort: true }] });
			await tend.tick();
			expect(started(tend)).toEqual([]);
			expect(row(tend, 7)).toMatchObject({ plate: "later", headline: "ADR gated" });
		});

		test("a pressed review of an ADR approves as filed", async () => {
			const tend = await standing({ prs: [asked(7, { isAdr: true })] });
			await tend.press.review(7);
			await tend.tick();
			expect(started(tend)).toMatchObject([{ pr: 7 }]);
			expect(started(tend)[0]!.goal).not.toContain("ADR");
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(posted(tend)).toMatchObject([{ pr: 7, event: "APPROVE" }]);
		});

		test("a pressed review of an ADR requests changes as filed", async () => {
			const tend = await standing({ prs: [asked(7, { isAdr: true })] });
			await tend.press.review(7);
			await tend.tick();
			await tend.reports.review("sess-1", { pr: 7, event: "REQUEST_CHANGES" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(posted(tend)).toMatchObject([{ pr: 7, event: "REQUEST_CHANGES" }]);
		});
	});

	describe("agents share the reviewing by claim comments", () => {
		test("a PR another agent claimed at this head is left to it, and the row says so; a claim older than a day is a dead agent's", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7, { reviewClaim: { by: "alan", hoursAgo: 1 } })] });
			await tend.tick();
			expect(started(tend)).toEqual([]);
			expect(row(tend, 7)).toMatchObject({ plate: "later", headline: "@alan's agent is reviewing" });
			tend.github(7, { reviewClaim: { by: "alan", hoursAgo: 25 } });
			await tend.tick();
			expect(started(tend)).toMatchObject([{ pr: 7 }]);
		});

		test("a claim its agent closed — by a close comment, or by its review landing at that head — or one left at an older head, holds no one; a close by some other agent closes nothing", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [
				asked(7, { reviewClaim: { by: "alan", isClosed: true } }),
				asked(8, { reviewClaim: { by: "alan", atOlderHead: true } }),
				asked(9, { reviewClaim: { by: "alan", closedBy: "someone-else" } }),
				asked(10, { reviewClaim: { by: "alan", isReviewed: true } }),
			] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7, 8, 10]);
		});

		test("a review at the claimed head closes the claim only when it came after the claim: one from before it leaves the claim held", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [
				asked(7, { reviewClaim: { by: "alan", wasReviewedBeforeClaim: true } }),
				asked(8, { reviewClaim: { by: "alan", isReviewed: true } }),
			] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([8]);
			expect(row(tend, 7).headline).toBe("@alan's agent is reviewing");
		});

		test("a start the daemon refuses withdraws the claim, and the retry claims afresh — never two claims standing", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			tend.daemonRefusesStarts("Capacity is spent.");
			await tend.tick();
			expect(commented(tend).map((event) => event.body.split("\n")[0])).toEqual([`<!-- tend:claim head=${headOf(7)} -->`, `<!-- tend:close head=${headOf(7)} -->`]);
			expect(row(tend, 7).refusal).toContain("Capacity is spent.");
			tend.daemonRefusesStarts(null);
			await tend.tick();
			expect(started(tend)).toMatchObject([{ pr: 7 }]);
			expect(commented(tend)).toHaveLength(3);
			expect(commented(tend)[2]!.body).toContain(`<!-- tend:claim head=${headOf(7)} -->`);
		});

		test("a review of ours claims the PR at its head before the worker starts, and the posted review closes the claim in its own body — one comment per review, not two", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await tend.tick();
			expect(commented(tend).map((event) => event.pr)).toEqual([7]);
			expect(commented(tend)[0]!.body).toContain(`<!-- tend:claim head=${headOf(7)} -->`);
			expect(commented(tend)[0]!.body).toMatch(new RegExp(`\n🌱 Tend is .+ in head ${headOf(7).slice(0, 7)} · `));
			expect(started(tend)).toMatchObject([{ pr: 7 }]);
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			expect(commented(tend).map((event) => event.pr)).toEqual([7]);
			expect(posted(tend)[0]!.body.split("\n")[0]).toBe(`<!-- tend:close head=${headOf(7)} -->`);
		});

		test("our own standing claim neither holds us back nor is repeated; a day old, it is dead like anyone's and is made afresh", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7, { reviewClaim: { by: ME, agent: "tend" } }), asked(8, { reviewClaim: { by: ME, agent: "tend", hoursAgo: 25 } })] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7, 8]);
			expect(commented(tend).map((event) => event.pr)).toEqual([8]);
		});

		test("Brian's press outranks another agent's claim", async () => {
			const tend = await standing({ prs: [asked(7, { reviewClaim: { by: "alan" } })] });
			await tend.press.review(7);
			await tend.tick();
			expect(started(tend)).toMatchObject([{ pr: 7 }]);
		});

		test("a reviewer whose program crashes is woken again up to three times; the fourth crash closes the claim with the reason and hands the PR to the Fixers lead as station trouble, off Needs you", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await tend.tick();
			expect(commented(tend).map((event) => event.body.split("\n")[0])).toEqual([`<!-- tend:claim head=${headOf(7)} -->`]);
			for (let wakes = 1; wakes <= 3; wakes += 1) {
				tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
				await tend.tick();
				expect(spoken(tend)).toHaveLength(wakes);
			}
			expect(commented(tend)).toHaveLength(1);
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
			expect(spoken(tend)).toHaveLength(3);
			const closes = () => commented(tend).filter((event) => event.body.startsWith(`<!-- tend:close head=${headOf(7)} -->`));
			expect(closes()).toHaveLength(1);
			expect(closes()[0]!.body).toContain("failed 4 times at this head");
			expect(closes()[0]!.body).toContain("the claim is withdrawn");
			expect(row(tend, 7)).toMatchObject({ plate: "needsYou", press: "Review", headline: "station trouble · failed 4 times at this head · the program exited · with the lead", tone: "bad" });
			expect(tend.leadMails().map(({ body }) => body.split("\n"))).toEqual([[
				`Station trouble on #7 at ${headOf(7).slice(0, 8)} (PR 7, review lane): its worker gave up.`,
				"What failed: its worker failed 4 times: the program exited",
				`Retrying cannot fix it; the station stopped trying at head ${headOf(7).slice(0, 8)}.`,
				'Its transcript: inspectPr {pr: 7, lane: "review"} (session sess-1).',
			]]);
			await tend.tick();
			expect(tend.leadMails()).toHaveLength(1);
			expect(spoken(tend)).toHaveLength(3);
			expect(closes()).toHaveLength(1);
		});

		test("a reviewer the provider's budget killed is not woken: its claim closes at once saying retrying cannot fix it, and no fresh review is claimed while the wall stands", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7), asked(9, { requestedReviewers: [] })] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7]);
			tend.worker("sess-1", "failed", { category: "budget", message: "429: Budget has been exceeded! Current cost: 403.35, Max budget: 400.0", retryable: false, httpStatus: 429 });
			await tend.tick();
			expect(spoken(tend)).toEqual([]);
			const closes = () => commented(tend).filter((event) => event.pr === 7 && event.body.startsWith(`<!-- tend:close head=${headOf(7)} -->`));
			expect(closes()).toHaveLength(1);
			expect(closes()[0]!.body).toContain("failed:");
			expect(closes()[0]!.body).toContain("retrying cannot fix that");
			expect(row(tend, 7)).toMatchObject({ plate: "needsYou", press: "Review", headline: expect.stringContaining("failed once at this head · retrying cannot fix it · 429: Budget has been exceeded!"), tone: "bad" });
			tend.github(9, { requestedReviewers: [ME] });
			await tend.tick();
			expect(started(tend)).toHaveLength(1);
			expect(commented(tend).filter((event) => event.pr === 9)).toEqual([]);
			await tend.press.review(9);
			await tend.tick();
			expect(started(tend)).toHaveLength(1);
			expect(row(tend, 9).headline).toContain("provider wall");
			tend.wait(61);
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7, 9]);
			expect(commented(tend).some((event) => event.pr === 9 && event.body.startsWith(`<!-- tend:claim head=${headOf(9)} -->`))).toBe(true);
		});

		test("a provider wall belongs to one station and clears on reboot", async () => {
			const other = await standing({ switches: { reviewing: "on" }, prs: [asked(11)] });
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7), asked(9, { requestedReviewers: [] })] });
			await tend.tick();
			tend.worker("sess-1", "failed", { category: "budget", message: "budget exhausted", retryable: false, httpStatus: 429 });
			await tend.tick();
			const failedAt = tend.now();
			tend.github(9, { requestedReviewers: [ME] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7]);
			const review = tend.explain(9).lanes.review;
			expect(review.wouldOpen).toEqual([]);
			expect(review.checks).toContainEqual({
				name: "isProviderUp", reason: "provider wall — reviews paused", doesWait: true, passed: false, skipped: null,
				reads: [
					{ path: "providerWallUntil", kind: "value", value: failedAt + 60 * 60_000 },
					{ path: "readAt", kind: "value", value: tend.now() },
				],
			});
			await other.tick();
			expect(started(other).map((event) => event.pr)).toEqual([11]);
			await tend.reboot();
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7, 9]);
		});

		test("a reviewer archived outside without a word counts as a failure — restored and retried like a quit, and the second disappearance closes the claim", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await tend.tick();
			await tend.tick();
			tend.worker("sess-1", "archived");
			await tend.tick();
			await tend.tick();
			expect(started(tend)).toHaveLength(1);
			expect(restored(tend)).toEqual(["sess-1"]);
			tend.worker("sess-1", "archived");
			await tend.tick();
			expect(started(tend)).toHaveLength(1);
			expect(commented(tend).filter((event) => event.body.startsWith(`<!-- tend:close head=${headOf(7)} -->`))).toHaveLength(1);
			expect(row(tend, 7)).toMatchObject({ plate: "needsYou", press: "Review", headline: "station trouble · failed 2 times at this head · quit without reporting · with the lead" });
		});
	});

	describe("the author's `@brian re-review` asks him, as GitHub's re-request button does", () => {
		const EARLIER = "d".repeat(40);
		const reviewed = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, ci: "green", changesRequestedAtOlderHeadBy: [ME], myReviewAt: EARLIER, ...over });

		test("after his change request, the ask stands under Needs you as asked you, and a reviewer starts on the diff since his review", async () => {
			const off = await standing({ prs: [reviewed(7, { rereviewAsk: {} }), reviewed(8)] });
			await off.tick();
			expect(row(off, 7)).toMatchObject({ plate: "needsYou", headline: "asked you" });
			expect(row(off, 8).headline).not.toContain("asked you");
			const tend = await standing({ switches: { reviewing: "on" }, prs: [reviewed(7, { rereviewAsk: {} }), reviewed(8)] });
			await tend.tick();
			expect(started(tend).map((event) => event.pr)).toEqual([7]);
			expect(started(tend)[0]!.goal).toContain(`You reviewed ${EARLIER.slice(0, 7)} before; review the diff since then.`);
		});

		test("an ask made before his last review, one by anyone but the author, or one naming someone else asks nothing", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [
				reviewed(7, { rereviewAsk: { beforeMyReview: true } }),
				reviewed(8, { rereviewAsk: { by: "reviewer-beta" } }),
				reviewed(9, { rereviewAsk: { words: "@alan re-review" } }),
			] });
			await tend.tick();
			expect(started(tend)).toEqual([]);
		});
	});

	test("a pressed ADR is reviewed while its approval gate keeps CI red — the gate waits on sign-off, not on a fix", async () => {
		const tend = await standing({ prs: [asked(7, { isAdr: true, ci: "failing", failingChecks: ["ADR Approval Gate"] })] });
		await tend.press.review(7);
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 7 }]);
	});

	test("a reviewer's question waits under Needs you; the answer is sent to it", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		tend.drawAsk("sess-1");
		await tend.reports.question("sess-1", { pr: 7, question: "is the feature flag meant to ship on?" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 7)).toMatchObject({ plate: "needsYou", headline: "asks you · is the feature flag meant to ship on?", press: "Answer" });
		await tend.press.answer(7, "yes, on");
		await tend.tick();
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "yes, on", from: "user" }]);
	});

	describe("a review that reports failed at a head (R-724)", () => {
		const BLOCKED = "the security specialist returned BLOCKED after Safety refused its tracing";
		const failedReview = async (tend: Tend) => {
			await tend.tick();
			await tend.reports.filed("sess-1", { kind: "failed", reason: BLOCKED });
			tend.worker("sess-1", "resting");
			await tend.tick();
			await tend.tick();
		};

		test("is not briefed again while the head stays; it rests as review failed on the page and with the lead", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await failedReview(tend);
			for (let pass = 0; pass < 4; pass += 1) {
				tend.wait(61);
				await tend.tick();
			}
			expect(spoken(tend)).toEqual([]);
			expect(started(tend)).toHaveLength(1);
			expect(row(tend, 7)).toMatchObject({ plate: "needsYou", press: "Review", headline: `review failed: ${BLOCKED}` });
			expect(tend.leadMails().map((mail) => mail.body.split("\n")[0])).toEqual([`Station trouble on #7 at ${headOf(7).slice(0, 8)} (PR 7, review lane): review failed: ${BLOCKED}.`]);
		});

		test("a new head brings a fresh brief that says the head moved", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await failedReview(tend);
			tend.github(7, { head: PUSHED });
			await tend.tick();
			await tend.tick();
			const briefs = [...spoken(tend).map((event) => event.words), ...started(tend).slice(1).map((event) => String(event.goal))];
			expect(briefs).toHaveLength(1);
			expect(briefs[0]!.startsWith("What changed: the work moved on while it was review failed")).toBe(true);
		});

		test("his retry press briefs it again and says he pressed it on", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await failedReview(tend);
			await tend.press.review(7);
			await tend.tick();
			await tend.tick();
			const briefs = [...spoken(tend).map((event) => event.words), ...started(tend).slice(1).map((event) => String(event.goal))];
			expect(briefs).toHaveLength(1);
			expect(briefs[0]!.startsWith("What changed: a person pressed it on while it was review failed")).toBe(true);
		});

		test("a Safety decision saved for its reviewer after the failure briefs it again and says so", async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await failedReview(tend);
			tend.wait(5);
			tend.decisionSavedFor("sess-1");
			await tend.tick();
			await tend.tick();
			expect(spoken(tend)).toHaveLength(1);
			expect(spoken(tend)[0]!.words.startsWith("What changed: Safety saved a decision for its reviewer.")).toBe(true);
		});
	});
});

const REWORKED = "4".repeat(40);
const REFUSED_FINDINGS = "Workers could not take the self-review's findings: No Worker took the findings. Work #9 yourself or start a Worker on it; a new head gets a fresh self-review.";
const handedRevisions = (tend: Tend) => tend.happened.filter((event) => event.kind === "revisionHanded");

describe("self review runs to completion on its own", () => {
	const handedOver = (number: number, over: Partial<WorldPull> = {}): WorldPull =>
		mine(number, { isDraft: true, remembered: { session: { id: `author-${number}`, state: "resting", role: "hand" } }, ...over });
	const draftsFlipped = (tend: Tend) => tend.happened.filter((event) => event.kind === "setDraft");
	const autoMerged = (tend: Tend) => tend.happened.filter((event) => event.kind === "autoMerge");
	const toldTo = (tend: Tend, session: string) => spoken(tend).filter((event) => event.session === session);
	const READY = { kind: "setDraft" as const, pr: 9, draft: false };

	test("every PR of his is self-reviewed as it opens, draft or ready, with no worker on it and no press: a reviewer of its own, nothing on GitHub", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true }), mine(10, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		await tend.tick();
		expect(started(tend).map((event) => event.pr).sort((a, b) => a - b)).toEqual([9, 10]);
		expect(started(tend).every((event) => event.goal.includes("Use the `review-pr` skill"))).toBe(true);
		expect(row(tend, 9)).toMatchObject({ plate: "working", headline: "self-review" });
		expect(row(tend, 10)).toMatchObject({ plate: "working", headline: "self-review" });
		expect(commented(tend)).toEqual([]);
		expect(posted(tend)).toEqual([]);
		expect(draftsFlipped(tend)).toEqual([]);
	});

	test("a PR of his is self-reviewed however old it is, draft or ready", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true, waitingHours: 240 }), mine(10, { reviewBot: "reviewedHead", waitingHours: 240 })] });
		await tend.tick();
		await tend.tick();
		expect(started(tend).map((event) => event.pr).sort((a, b) => a - b)).toEqual([9, 10]);
	});


	test("findings go back to Workers, never to a fixer; the Worker's answer marks the draft ready, and no second reviewer starts", async () => {
		const tend = await standing({ prs: [handedOver(9, { waitingHours: 48 })] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: ["the parser needs its guard"], why: "one finding" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		expect(JSON.stringify(handedRevisions(tend))).toContain("- the parser needs its guard");
		expect(JSON.stringify(handedRevisions(tend))).toContain('"movingSession":"author-9"');
		expect(toldTo(tend, "author-9")).toEqual([]);
		expect(started(tend).filter((event) => event.goal.includes("Fix PR #9"))).toEqual([]);
		expect(tend.happened.filter((event) => event.kind === "movedToWorkers")).toEqual([{ kind: "movedToWorkers", session: "author-9" }]);
		expect(row(tend, 9)).toMatchObject({ plate: "queued", headline: "self-review · 1 finding open" });
		tend.github(9, { head: PUSHED, lastCommitBy: ME });
		tend.workersAnswer("Added the guard.");
		await tend.tick();
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(autoMerged(tend)).toEqual([]);
		expect((await tend.remembered(9)).kept).toBeNull();
		expect(row(tend, 9).plate).not.toBe("needsYou");
	});

	test("a head someone else moves while findings are out starts no new round, and the stale findings leave the row", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: ["the parser needs its guard"], why: "one finding" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		tend.github(9, { head: PUSHED, lastCommitBy: "someone-else" });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(row(tend, 9).headline).not.toContain("finding");
	});

	test("an approval filed as held still lands: the draft goes ready, and auto merge stays off", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", hold: true, why: "keep it a draft until a colleague signs off" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(autoMerged(tend)).toEqual([]);
	});

	test("landing leaves the fixing switch as it was", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "clean" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.store().read().switches).toEqual({ fixing: "off", reviewing: "off" });
	});

	test("an external review still goes to the fixer, not through Workers", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(9, { reviewBot: "reviewedHead", changesRequestedBy: ["reviewer-alpha"], remembered: { selfReviewedAtHead: true } })] });
		await tend.tick();
		expect(started(tend).filter((event) => event.goal.includes("Fix PR #9"))).toHaveLength(1);
		expect(tend.happened.filter((event) => event.kind === "revisionHanded")).toEqual([]);
	});

	test("to-prs leaves the draft a draft as PRs adopts the babysitter", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true, remembered: { selfReviewedAtHead: true } })] });
		await tend.adopt(9);
		expect(draftsFlipped(tend)).toEqual([]);
		expect(row(tend, 9)).toMatchObject({ plate: "working", headline: "fixing" });
	});

	test("a handed-over draft goes ready only when its self-review approves, auto merge stays off, and the review reaches its babysitter", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 9, session: "sess-1" }]);
		expect(draftsFlipped(tend)).toEqual([]);
		expect(autoMerged(tend)).toEqual([]);
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "clean and small" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(autoMerged(tend)).toEqual([]);
		expect(posted(tend)).toEqual([]);
		expect(toldTo(tend, "author-9")).toMatchObject([{ words: expect.stringContaining(`Self-review of PR #9 at head ${headOf(9).slice(0, 7)} landed`) }]);
	});

	test("a head moving under a self-review starts the same reviewer over at the new head: its folder is reset first, no second reviewer starts, and its report there lands", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.github(9, { head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(tend.happened.filter((event) => event.kind === "restarted" || event.kind === "folderReset")).toEqual([{ kind: "restarted", session: "sess-1" }, { kind: "folderReset", checkout: "/clones/brian/the-9", branch: "brian/the-9", head: PUSHED }]);
		expect(toldTo(tend, "sess-1").at(-1)!.words).toContain(`at head ${PUSHED.slice(0, 7)}`);
		await tend.reports.review("sess-1", { pr: 9, head: PUSHED, event: "APPROVE", why: "clean at the new head", simplification: "nothing changed" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(retired(tend)).toEqual([]);
	});

	test("a reviewer that cannot start over in its clone is replaced: a superseded self-reviewer that reports at the PR's current head settles the current round, and the newer reviewer is retired", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.github(9, { head: PUSHED });
		tend.worker("sess-1", "resting");
		tend.reviewerCannotRestart("the daemon refused");
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1", "sess-2"]);
		expect(retired(tend)).toEqual(["sess-1"]);
		expect(tend.warnings()).toEqual([expect.stringContaining("could not start over in its clone, so a new reviewer starts: the daemon refused")]);
		expect(await tend.reports.review("sess-1", { pr: 9, head: PUSHED, event: "APPROVE", why: "clean after the simplification", simplification: "kept the simplify commit" })).toMatchObject({ accepted: true, note: expect.stringContaining("current self-review round") });
		expect(retired(tend)).toContain("sess-2");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(posted(tend)).toEqual([]);
		expect(tend.troubles()).toBe("");
	});

	test("a reviewer whose folder cannot be reset to the new head never hears the brief: it is replaced by a new reviewer on a clone of its own", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.github(9, { head: PUSHED });
		tend.worker("sess-1", "resting");
		tend.reviewerFolderCannotReset("git could not fetch");
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1", "sess-2"]);
		expect(retired(tend)).toEqual(["sess-1"]);
		expect(toldTo(tend, "sess-1")).toEqual([]);
		expect(started(tend)[1]!.checkout).not.toBe(started(tend)[0]!.checkout);
		expect(started(tend)[1]!.goal).toContain(`at head ${PUSHED.slice(0, 7)}`);
	});

	test("a reviewer that cannot start over is replaced: a superseded self-reviewer that reports at an older head is only recorded, and the newer reviewer keeps its round", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.github(9, { head: PUSHED });
		tend.worker("sess-1", "resting");
		tend.reviewerCannotRestart("the daemon refused");
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1", "sess-2"]);
		expect(await tend.reports.review("sess-1", { pr: 9, head: headOf(9), event: "APPROVE", why: "clean at the first head", simplification: "nothing changed" })).toMatchObject({ accepted: true, recorded: true });
		expect(tend.ledger).toMatchObject([{ lane: "self-review", stamp: headOf(9), land: false, session: "sess-1" }]);
		expect(retired(tend)).not.toContain("sess-2");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([]);
		expect(row(tend, 9)).toMatchObject({ plate: "working", headline: "self-review" });
	});

	test("an approval of a ready PR leaves it ready and auto merge off; nothing is posted", async () => {
		const tend = await standing({ prs: [mine(9, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "the change is sound" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([]);
		expect(autoMerged(tend)).toEqual([]);
		expect(posted(tend)).toEqual([]);
		expect(commented(tend)).toEqual([]);
	});

	test("a ready PR with red CI is self-reviewed at once while Fixing is off: no fixer will take the CI, so nothing holds the review", async () => {
		const tend = await standing({ prs: [mine(9, { ci: "failing", failingChecks: ["unit"], reviewBot: "reviewedHead" })] });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 9, goal: expect.stringContaining("Review PR #9") }]);
		expect(row(tend, 9)).toMatchObject({ plate: "working", headline: "self-review" });
	});

	test("a Worker that does not push leaves the findings with Workers: nothing waits on Brian and no second reviewer starts", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: ["the parser needs its guard", "the retry has no ceiling"], why: "two findings" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(row(tend, 9)).toMatchObject({ plate: "queued", press: null, headline: "self-review · 2 findings open" });
	});

	test("an approval of a ready PR whose settlement was cut off is settled at the next tick, and nothing waits on reconciliation", async () => {
		const tend = await standing({ prs: [mine(9, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "the change is sound" });
		tend.worker("sess-1", "resting");
		tend.fileRefusesIn(3, "the station was replaced mid-settle");
		await tend.tickSoon(); expect(tend.troubles()).toContain("the station was replaced mid-settle");
		await tend.reboot();
		await tend.tickSoon();
		await tend.tickSoon();
		expect(autoMerged(tend)).toEqual([]);
		expect(draftsFlipped(tend)).toEqual([]);
		expect(row(tend, 9)).toMatchObject({ plate: "landed", refusal: null });
	});

	test("a cut-off approval of a PR that was ready from the start, whose head then moved, never drafts it", async () => {
		const tend = await standing({ prs: [mine(9, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "the change is sound" });
		tend.worker("sess-1", "resting");
		tend.fileRefusesIn(3, "the station was replaced mid-settle");
		await tend.tickSoon(); expect(tend.troubles()).toContain("the station was replaced mid-settle");
		tend.github(9, { head: PUSHED, lastCommitBy: ME });
		await tend.reboot();
		await tend.tickSoon();
		await tend.tickSoon();
		expect(draftsFlipped(tend)).toEqual([]);
	});

	test("a stacked draft's approval waits for its base: it stays a draft; the stack's rebase marks it ready, leaves auto merge off, and no second self-review starts", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [
			mine(1, { branch: "feature/base", base: "main", reviewBot: "reviewedHead", remembered: { selfReviewedAtHead: true } }),
			handedOver(2, { branch: "feature/child", base: "feature/base" }),
		] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 2, session: "sess-1" }]);
		await tend.reports.review("sess-1", { pr: 2, event: "APPROVE", why: "clean" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([]);
		expect(autoMerged(tend)).toEqual([]);
		expect(await tend.remembered(2)).toMatchObject({ kept: { event: "APPROVE" } });
		tend.worker("author-2", "resting");
		tend.github(1, { isMerged: true });
		tend.github(2, { base: "main" });
		await tend.tick();
		expect(spoken(tend).at(-1)).toMatchObject({ session: "author-2", words: expect.stringContaining("PR #1 merged and this draft now points to main.") });
		await tend.reports.fix("author-2", { pr: 2, verdict: "fixed", pushed: PUSHED });
		tend.github(2, { head: PUSHED });
		tend.worker("author-2", "resting");
		await tend.tick();
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([{ kind: "setDraft", pr: 2, draft: false }]);
		expect(autoMerged(tend)).toEqual([]);
		expect(started(tend)).toHaveLength(1);
		expect(toldTo(tend, "sess-1")).toEqual([]);
	});

	test("the findings reach the Worker as its brief; the reviewer is told nothing and the draft stays a draft", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: ["the parser needs its guard"], why: "one finding" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		const handed = JSON.stringify(handedRevisions(tend));
		expect(handed).toContain(`Self-review of PR #9 at head ${headOf(9).slice(0, 7)} needs changes`);
		expect(handed).toContain("- the parser needs its guard");
		expect(toldTo(tend, "author-9")).toEqual([]);
		expect(toldTo(tend, "sess-1")).toEqual([]);
		expect(posted(tend)).toEqual([]);
		expect(draftsFlipped(tend)).toEqual([]);
	});

	test("handing the findings to Workers posts one comment on the PR listing them, keyed on the revision request", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: ["the parser needs its guard", "the retry has no ceiling"], why: "two findings" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		await tend.tick();
		const notes = commented(tend).filter((event) => event.body.includes("Moved to draft for further work"));
		expect(notes).toHaveLength(1);
		const [requestId] = handedRevisions(tend).map((event) => (event as { id: string }).id);
		expect(notes[0]!.body).toContain(`<!-- tend:revision id=${requestId} -->`);
		expect(notes[0]!.body).toContain("Moved to draft for further work: the self-review found:\n- the parser needs its guard\n- the retry has no ceiling");
	});

	test("a long list of findings is trimmed on the PR, with a count of those left out", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		const findings = Array.from({ length: 12 }, (_, index) => `finding ${index + 1}`);
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings, why: "many findings" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		const [note] = commented(tend).filter((event) => event.body.includes("Moved to draft for further work"));
		expect(note!.body).toContain("- finding 8\n…and 4 more in the self-review.");
		expect(note!.body).not.toContain("finding 9");
	});

	test("a finding with an emoji at the trim is posted whole-charactered: GitHub takes the comment and the finding keeps its emoji", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		const finding = `${"a".repeat(298)}🙂 and the rest of the finding`;
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: [finding], why: "one finding" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		const [note] = commented(tend).filter((event) => event.body.includes("Moved to draft for further work"));
		expect(note!.body).not.toMatch(/\p{Cs}/u);
		expect(note!.body).toContain(`- ${"a".repeat(298)}🙂…`);
	});

	test("a GitHub write that throws for one PR troubles that PR alone: the other PRs in the same pass still hand their findings over", async () => {
		const tend = await standing({ prs: [handedOver(9), handedOver(10)] });
		await tend.tick();
		await tend.tick();
		const reviewers = started(tend).map((event) => ({ pr: event.pr, session: event.session }));
		tend.githubRefusesCommentsOn(9, "gh exited with status 1. invalid UTF-8 string");
		for (const { pr, session } of reviewers) {
			await tend.reports.review(session, { pr, event: "REQUEST_CHANGES", hold: true, findings: [`finding on ${pr}`], why: "one finding" });
			tend.worker(session, "resting");
		}
		await tend.tick();
		await tend.tickSoon();
		await tend.tick();
		const notes = commented(tend).filter((event) => event.body.includes("Moved to draft for further work"));
		expect(reviewers.map((each) => each.pr).sort((a, b) => a - b)).toEqual([9, 10]);
		expect(notes.map((event) => event.pr)).toEqual([10]);
		expect(tend.troubles()).toContain("#9");
		expect(tend.troubles()).toContain("invalid UTF-8 string");
		expect(tend.troubles()).not.toContain("#10");
	});

	test("with no Worker on the PR, the findings are handed to Workers to resolve; no fixer starts and the reviewer never fixes", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true })] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: ["the parser needs its guard"], why: "one finding" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		const handed = tend.happened.filter((event) => event.kind === "revisionHanded");
		expect(handed).toMatchObject([{ pr: 9, head: headOf(9), brief: expect.stringContaining("- the parser needs its guard") }]);
		expect(started(tend).filter((event) => event.goal.includes("Fix PR #9"))).toEqual([]);
		expect(toldTo(tend, "sess-1")).toEqual([]);
		expect(JSON.stringify(handed)).not.toContain("sess-1");
	});

	test("a Worker that no longer exists is passed over: the findings go to Workers to resolve, and nothing errors on the row", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.daemonLoses("author-9");
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, why: "two findings need the author", findings: ["the parser needs its guard"] });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		expect(tend.happened.filter((event) => event.kind === "revisionHanded")).toHaveLength(1);
		expect(started(tend).filter((event) => event.goal.includes("Fix PR #9"))).toEqual([]);
		expect(tend.store().read().memories.get(9)?.actionError ?? null).toBeNull();
	});

	test("a PR whose fixer went to Workers is self-reviewed once more when it is handed back, by its reviewer started over; pushes in between start none", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "clean and small" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([READY]);
		tend.worker("author-9", "resting");
		await tend.press.toWorkers(9);
		tend.github(9, { head: PUSHED, lastCommitBy: ME, isDraft: true });
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		await tend.adopt(9);
		tend.worker("author-9", "resting");
		await tend.tick();
		await tend.tick();
		expect(tend.happened.filter((event) => event.kind === "restarted")).toEqual([{ kind: "restarted", session: "sess-1" }]);
		expect(toldTo(tend, "sess-1").at(-1)!.words).toContain(`at head ${PUSHED.slice(0, 7)}`);
		expect(retired(tend)).toEqual([]);
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", head: PUSHED, why: "the rework holds" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(draftsFlipped(tend).at(-1)).toEqual(READY);
		expect(autoMerged(tend)).toEqual([]);
		const told = toldTo(tend, "sess-1").length;
		tend.github(9, { head: "4".repeat(40), lastCommitBy: ME });
		await tend.tick();
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(toldTo(tend, "sess-1")).toHaveLength(told);
	});


	const handedBack = async (over: Partial<WorldPull> = {}) => {
		const tend = await standing({ prs: [mine(9, { isDraft: true, ...over })] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: ["the parser needs its guard"], why: "one finding" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		return tend;
	};

	test("a Worker's answer without a new head settles the findings: the draft goes ready and no second reviewer starts", async () => {
		const tend = await handedBack();
		expect(handedRevisions(tend)).toHaveLength(1);
		tend.workersAnswer("The guard is upstream; nothing to add here.");
		await tend.tick();
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect((await tend.remembered(9)).kept).toBeNull();
	});

	test("an answered self-review whose ready mark fails is the PR's trouble and is marked ready on a later tick, which clears it", async () => {
		const tend = await handedBack();
		tend.workersAnswer("Added the guard.");
		tend.githubRefusesHeadOnce("GitHub is briefly down");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([]);
		expect(tend.troubles()).toContain("#9 station: GitHub is briefly down");
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(tend.troubles()).toBe("");
	});

	test("a done-only answer from the PR's own babysitter, moved to Workers for the findings, settles them too", async () => {
		const tend = await handedBack({ remembered: { session: { id: "author-9", state: "resting", role: "hand" } } });
		expect(tend.happened.filter((event) => event.kind === "movedToWorkers")).toEqual([{ kind: "movedToWorkers", session: "author-9" }]);
		expect(handedRevisions(tend)).toHaveLength(1);
		tend.workersAnswer("Done: I disagree with the second finding.");
		await tend.tick();
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(draftsFlipped(tend)).toEqual([READY]);
	});

	test("an answer given after the PR's head moved still settles the findings: the draft goes ready at the new head, with no new round", async () => {
		const tend = await handedBack();
		tend.github(9, { head: PUSHED, lastCommitBy: ME });
		tend.workersAnswer("Pushed the guard.");
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(draftsFlipped(tend)).toEqual([READY]);
	});

	test("findings Workers could not take are handed to them once per head: the PR keeps standing trouble that names the refusal, told to the Fixers lead once", async () => {
		const tend = await handedBack();
		tend.workersRefuse("No Worker took the findings.");
		for (let pass = 1; pass <= 30; pass += 1) await tend.tick();
		expect(handedRevisions(tend)).toHaveLength(1);
		expect(tend.troubles()).toBe(`#9 station: ${REFUSED_FINDINGS}`);
		expect(row(tend, 9).headline).toContain(REFUSED_FINDINGS);
		expect(tend.leadMails().map(({ body }) => body.split("\n")[0])).toEqual([`Station trouble on #9 at ${headOf(9).slice(0, 8)} (PR 9, revise lane): a step the station runs itself kept failing.`]);
		expect(started(tend)).toHaveLength(1);
	});

	test("findings Workers refused stop being trouble once the head moves past them, and the next round's findings at a new head are handed over once", async () => {
		const tend = await handedBack({ remembered: { session: { id: "author-9", state: "resting", role: "hand" } } });
		tend.workersRefuse("No Worker took the findings.");
		await tend.tick();
		expect(tend.troubles()).toBe(`#9 station: ${REFUSED_FINDINGS}`);
		tend.github(9, { head: PUSHED, lastCommitBy: ME });
		await tend.tick();
		await tend.tick();
		expect(tend.troubles()).toBe("");
		expect(row(tend, 9).headline).not.toContain("station trouble");
		await tend.adopt(9);
		tend.worker("author-9", "resting");
		await tend.tick();
		await tend.press.toWorkers(9);
		tend.github(9, { head: REWORKED, lastCommitBy: ME });
		await tend.adopt(9);
		tend.worker("author-9", "resting");
		await tend.tick();
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(toldTo(tend, "sess-1").at(-1)!.words).toContain(`at head ${REWORKED.slice(0, 7)}`);
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", head: REWORKED, hold: true, findings: ["the parser still needs its guard"], why: "one finding" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		for (let pass = 1; pass <= 5; pass += 1) await tend.tick();
		expect(handedRevisions(tend).map((event) => event.head === REWORKED)).toEqual([false, true]);
	});

	test("a PR whose start keeps failing does not hold the one slot of the tick: the next oldest starts", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true, headAgeMinutes: 500 }), mine(10, { isDraft: true, headAgeMinutes: 50 })] });
		tend.daemonRefusesStartsOn(9, "daemon cannot start it");
		await tend.tick();
		expect(started(tend)).toEqual([]);
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([10]);
		tend.daemonRefusesStartsOn(9, null);
		await tend.tick();
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([10, 9]);
	});

	test("a self-review already in flight is not throttled: its retry and a fresh start go in the same tick", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true, headAgeMinutes: 5 }), mine(10, { isDraft: true, headAgeMinutes: 500 })] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([10]);
		tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([10, 9]);
		expect(spoken(tend).filter((event) => event.session === "sess-1")).toHaveLength(1);
	});

	test("only one new self-review round starts per tick, the PR whose head is oldest first", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true, headAgeMinutes: 5 }), mine(10, { isDraft: true, headAgeMinutes: 500 }), mine(11, { isDraft: true, headAgeMinutes: 50 })] });
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([10]);
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([10, 11]);
	});

	test("a fixer the station started for an external review is not the PR's Worker: self-review findings go to Workers to resolve, never into the fixer", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true, remembered: { session: { id: "fixer-9", state: "resting", role: "fix" } } })] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: ["the parser needs its guard"], why: "one finding" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tickSoon();
		expect(handedRevisions(tend)).toHaveLength(1);
		expect(toldTo(tend, "fixer-9")).toEqual([]);
	});

	test("what the Worker is told has no hand-back instruction and no routing", async () => {
		const tend = await handedBack();
		const brief = JSON.stringify(handedRevisions(tend));
		expect(brief).toContain("the parser needs its guard");
		expect(brief).not.toContain("to-prs");
		expect(brief).not.toContain("allow-empty");
		expect(brief).not.toContain("sess-1");
	});

	test("an approved ready PR is not self-reviewed again when a later push lands; only Review runs it again, on its reviewer started over", async () => {
		const tend = await standing({ prs: [handedOver(3787, { isDraft: false, reviewBot: "reviewedHead" })] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 3787, session: "sess-1" }]);
		expect(started(tend)[0]!.goal).toContain("reviewed as it opens");
		await tend.reports.review("sess-1", { pr: 3787, event: "APPROVE" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(autoMerged(tend)).toEqual([]);
		tend.worker("author-3787", "resting");
		tend.github(3787, { head: PUSHED, lastCommitBy: ME, headAgeMinutes: 1 });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(draftsFlipped(tend)).toEqual([]);
		expect(posted(tend)).toEqual([]);
		expect(toldTo(tend, "sess-1")).toEqual([]);
		await tend.press.review(3787);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(tend.happened.filter((event) => event.kind === "restarted")).toEqual([{ kind: "restarted", session: "sess-1" }]);
		expect(toldTo(tend, "sess-1")).toMatchObject([{ words: expect.stringContaining(`at head ${PUSHED.slice(0, 7)}`) }]);
	});

	test("a head moving during a ready PR's self-review is not reviewed again: the approval changes nothing on GitHub", async () => {
		const tend = await standing({ prs: [handedOver(3787, { isDraft: false, reviewBot: "reviewedHead", headAgeMinutes: 1 })] });
		await tend.tick();
		tend.github(3787, { head: PUSHED });
		await tend.reports.review("sess-1", { pr: 3787, head: headOf(3787), event: "APPROVE" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([]);
		expect(autoMerged(tend)).toEqual([]);
		expect(started(tend)).toHaveLength(1);
	});

	test("a ready PR is self-reviewed as it opens, before its CI is green", async () => {
		const tend = await standing({ prs: [handedOver(9, { isDraft: false, ci: "running" })] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 9, goal: expect.stringContaining("Review PR #9") }]);
		expect(row(tend, 9)).toMatchObject({ plate: "working", headline: "self-review" });
	});

	test("a self-review landing after something else marked its draft ready at a newer head leaves it ready and reviews nothing again", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.github(9, { head: PUSHED, lastCommitBy: ME, isDraft: false });
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", head: headOf(9), why: "clean" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([]);
		expect(autoMerged(tend)).toEqual([]);
		expect(started(tend)).toHaveLength(1);
	});

	test("a reviewer that never saw the author's reasoning starts on a session of its own, on the selfReview route, posting no claim; the PR stays a draft and the row reads self-review", async () => {
		const tend = await standing({ selfReview: { model: "acme/reviewer", thinkingLevel: "high" }, prs: [handedOver(9)] });
		await tend.tick();
		const [worker] = started(tend);
		expect(worker).toMatchObject({ pr: 9, session: "sess-1", model: "acme/reviewer", thinkingLevel: "high" });
		expect(worker!.checkout).not.toBe("/clones/hand-9");
		expect(worker!.goal).toContain(`Review PR #9 (brian/the-9 → main) at head ${headOf(9).slice(0, 7)}`);
		expect(worker!.goal).toContain("Fixers itself takes a draft out of draft only when required CI is green");
		expect(worker!.goal).toContain("A self-review is never held");
		expect(commented(tend)).toEqual([]);
		expect(draftsFlipped(tend)).toEqual([]);
		expect(posted(tend)).toEqual([]);
		expect(row(tend, 9)).toMatchObject({ plate: "working", headline: "self-review", press: "Stop" });
	});

	test("a muted draft is left alone, however it was handed over", async () => {
		const tend = await standing({ prs: [handedOver(9, { remembered: { muted: true, session: { id: "author-9", state: "resting", role: "hand" } } })] });
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 9)).toMatchObject({ plate: "muted" });
	});

	test("a self-review's findings never wait on the desk for a person: no needs-you while its fixer works, no Post, and on GitHub only the note that it went for further work", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, why: "two findings need the author" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 9).plate).not.toBe("needsYou");
		await expect(tend.press.post(9)).rejects.toThrow();
		expect(posted(tend)).toEqual([]);
		expect(commented(tend).map((event) => event.body.split("\n").slice(1))).toEqual([["Moved to draft for further work: the self-review asked for changes."]]);
	});

	test("a landed self-review goes back to its author on its own and stays on the desk to read — nothing on GitHub", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "clean and small", simplification: "Kept the smaller parser and discarded a redundant wrapper." });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect((await tend.remembered(9)).kept).toEqual({ head: headOf(9), event: "APPROVE" });
		const landed = `Self-review of PR #9 at head ${headOf(9).slice(0, 7)} landed`;
		expect(spoken(tend).map((event) => [event.session, event.words.startsWith(landed)])).toEqual([["author-9", true]]);
		expect(spoken(tend)[0]!.words).toContain("Simplification: Kept the smaller parser and discarded a redundant wrapper.");
		expect(posted(tend)).toEqual([]);
		expect(commented(tend)).toEqual([]);
	});

	test("a landed self-review with no worker on the PR tells no one and asks nothing", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true })] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "clean and small" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
		expect(tend.store().read().memories.get(9)?.actionError ?? null).toBeNull();
		expect(row(tend, 9).plate).not.toBe("needsYou");
	});

	test("a self-reviewer whose program crashes is woken again in the same conversation; four crashes give up without a word on the PR: there is no claim to withdraw", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		for (let crashes = 1; crashes <= 4; crashes += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		expect(spoken(tend)).toHaveLength(3);
		expect(spoken(tend).every((event) => event.session === "sess-1")).toBe(true);
		expect(started(tend)).toHaveLength(1);
		expect(commented(tend)).toEqual([]);
		expect(posted(tend)).toEqual([]);
	});

	const givenUpSelfReview = async (): Promise<{ tend: Tend }> => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		for (let ends = 1; ends <= 4; ends += 1) {
			tend.worker("sess-1", "resting");
			await tend.tick();
		}
		expect((await tend.remembered(9)).failedAt).toBe(headOf(9));
		return { tend };
	};

	test("PR #3580 replayed: a self-review the station gave up on after its turns ended without a report lands when its own session files the verdict at the same head", async () => {
		const { tend } = await givenUpSelfReview();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "clean and small", simplification: "Kept the smaller parser." });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect((await tend.remembered(9)).kept).toEqual({ head: headOf(9), event: "APPROVE" });
		expect(toldTo(tend, "author-9").map((event) => event.words.startsWith(`Self-review of PR #9 at head ${headOf(9).slice(0, 7)} landed`))).toEqual([true]);
		expect(row(tend, 9).plate).not.toBe("needsYou");
		expect(started(tend)).toHaveLength(1);
	});

	test("once the head moves past a self-review the station gave up on, its reviewer starts over at the new head, and nothing of the given-up round is kept", async () => {
		const { tend } = await givenUpSelfReview();
		tend.github(9, { head: PUSHED });
		await tend.refresh();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(tend.happened.filter((event) => event.kind === "restarted")).toEqual([{ kind: "restarted", session: "sess-1" }]);
		expect(toldTo(tend, "sess-1").at(-1)!.words).toContain(`at head ${PUSHED.slice(0, 7)}`);
		expect((await tend.remembered(9)).kept).toBeNull();
		expect(draftsFlipped(tend)).toEqual([]);
	});

	test("a verdict the stopped conversation files after a person stopped the self-review is only recorded: it lands nothing, and the next round starts the reviewer over", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.press.stop(9);
		tend.worker("sess-1", "stopped");
		expect(await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "clean and small", simplification: "nothing changed" })).toMatchObject({ accepted: true, recorded: true });
		await tend.tick();
		await tend.tick();
		expect((await tend.remembered(9)).kept).toBeNull();
		expect(draftsFlipped(tend)).toEqual([]);
		expect(tend.happened.filter((event) => event.kind === "restarted")).toEqual([{ kind: "restarted", session: "sess-1" }]);
	});

	test("Review on a draft of mine whose self-review gave up starts its reviewer over at the same head", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		for (let crashes = 1; crashes <= 4; crashes += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		expect(started(tend)).toHaveLength(1);
		await tend.press.review(9);
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(tend.happened.filter((event) => event.kind === "restarted")).toEqual([{ kind: "restarted", session: "sess-1" }]);
		expect(toldTo(tend, "sess-1").at(-1)!.words).toContain("Fixers itself takes a draft out of draft only when required CI is green");
		expect(row(tend, 9)).toMatchObject({ plate: "working", headline: "self-review" });
		expect(commented(tend)).toEqual([]);
	});

	test("a self-review of our own PR posts nothing — GitHub refuses an author's own approval, and the review stays inside Tend — while a review of another author's PR is posted with its filed event", async () => {
		const own = await standing({ prs: [handedOver(9)] });
		await own.tick();
		await own.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "the draft is sound" });
		own.worker("sess-1", "resting");
		await own.tick();
		expect(posted(own)).toEqual([]);
		expect(commented(own)).toEqual([]);
		expect(draftsFlipped(own)).toEqual([READY]);

		const others = await standing({ switches: { reviewing: "on" }, prs: [{ number: 7, ci: "green", requestedReviewers: [ME] }] });
		await others.tick();
		await others.reports.review("sess-1", { pr: 7, event: "APPROVE", why: "looks right" });
		others.worker("sess-1", "resting");
		await others.tick();
		expect(posted(others)[0]).toMatchObject({ pr: 7, event: "APPROVE" });
	});

	test("a failed rollback leaves the report pending; the next tick finds the head moved past the approval and puts it back to draft", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.duringUndraft(() => tend.github(9, { head: PUSHED, lastCommitBy: ME }));
		tend.githubRefusesRestoreOnce("GitHub temporarily refused draft restoration");
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", head: headOf(9), why: "the old head was fine" });
		tend.worker("sess-1", "resting");
		await tend.tickSoon(); expect(tend.troubles()).toContain("GitHub temporarily refused draft restoration");
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(autoMerged(tend)).toEqual([]);
		await tend.tickSoon();
		expect(draftsFlipped(tend).at(-1)).toEqual({ kind: "setDraft", pr: 9, draft: true });
		expect(tend.store().listed()[0]!.memory.actionError).toBe(`held: the self-review approved ${headOf(9).slice(0, 7)}, not the head ${PUSHED.slice(0, 7)}`);
		expect(autoMerged(tend)).toEqual([]);
	});

	test("a head pushed during the ready transition returns it to draft, arms nothing, and the next tick keeps it a draft: the approval was of the older head", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.duringUndraft(() => tend.github(9, { head: PUSHED, lastCommitBy: ME }));
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", head: headOf(9), why: "the old head was fine" });
		tend.worker("sess-1", "resting");
		await tend.tickSoon(); expect(tend.troubles()).toContain("The head moved");
		expect(draftsFlipped(tend)).toEqual([READY, { kind: "setDraft", pr: 9, draft: true }]);
		expect(autoMerged(tend)).toEqual([]);
		await tend.tickSoon();
		expect(draftsFlipped(tend)).toEqual([READY, { kind: "setDraft", pr: 9, draft: true }]);
		expect(tend.store().listed()[0]!.memory.actionError).toBe(`held: the self-review approved ${headOf(9).slice(0, 7)}, not the head ${PUSHED.slice(0, 7)}`);
		expect(autoMerged(tend)).toEqual([]);
	});

	test("a head check failing after undraft restores draft and retries the retained report", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.duringUndraft(() => tend.githubRefusesHeadOnce("network unavailable"));
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "simplification kept" });
		tend.worker("sess-1", "resting");
		await tend.tickSoon(); expect(tend.troubles()).toContain("network unavailable");
		expect(draftsFlipped(tend)).toEqual([READY, { kind: "setDraft", pr: 9, draft: true }]);
		await tend.tickSoon();
		expect(draftsFlipped(tend).at(-1)).toEqual(READY);
		expect(autoMerged(tend)).toEqual([]);
		expect(toldTo(tend, "author-9")).toHaveLength(1);
	});

	test("a settlement that keeps failing reaches the Fixers lead, and the row returns to normal once GitHub takes it", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.githubRefusesUndraft("GitHub refused ready");
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "simplification kept" });
		tend.worker("sess-1", "resting");
		for (let pass = 1; pass <= 20; pass += 1) await tend.tickSoon();
		expect(tend.leadMails().map(({ body }) => body.split("\n")[0])).toEqual([`Station trouble on #9 at ${headOf(9).slice(0, 8)} (PR 9, self-review lane): the station could not settle its worker's report.`]);
		expect(row(tend, 9).headline).toContain("station trouble");
		tend.githubRefusesUndraft(null);
		for (let pass = 1; pass <= 16; pass += 1) await tend.tickSoon();
		expect(tend.troubles()).toBe("");
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(row(tend, 9).headline).not.toContain("station trouble");
	});

	test("an undraft whose effect is uncertain is confirmed on the next tick: GitHub shows it ready at the reviewed head, with no second undraft", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.githubRefusesUndraftAfterEffectOnce("transport failed after changing draft status");
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "simplification kept" });
		tend.worker("sess-1", "resting");
		await tend.tickSoon(); expect(tend.troubles()).toContain("transport failed after changing draft status");
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(autoMerged(tend)).toEqual([]);
		await tend.tickSoon();
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(autoMerged(tend)).toEqual([]);
		expect((await tend.remembered(9)).kept).toMatchObject({ head: headOf(9), event: "APPROVE" });
		expect(posted(tend)).toEqual([]);
	});

	test("an undraft whose effect is uncertain, after which the head moved, ends a draft again: the approval was of the older head", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.githubRefusesUndraftAfterEffectOnce("transport failed after changing draft status");
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "simplification kept" });
		tend.worker("sess-1", "resting");
		await tend.tickSoon(); expect(tend.troubles()).toContain("transport failed after changing draft status");
		tend.github(9, { head: PUSHED, lastCommitBy: ME });
		await tend.tickSoon();
		await tend.tickSoon();
		expect(draftsFlipped(tend).at(-1)).toEqual({ kind: "setDraft", pr: 9, draft: true });
		expect(tend.store().listed()[0]!.memory.actionError).toBe(`held: the self-review approved ${headOf(9).slice(0, 7)}, not the head ${PUSHED.slice(0, 7)}`);
		expect(autoMerged(tend)).toEqual([]);
	});

	test("a GitHub read that throws while one PR's uncertain self-review is reconciled troubles that PR alone: the other PR's report still settles in the same pass", async () => {
		const tend = await standing({ prs: [handedOver(9), handedOver(10)] });
		await tend.tick();
		await tend.tick();
		const reviewers = started(tend).map((event) => ({ pr: event.pr, session: event.session }));
		expect(reviewers.map((each) => each.pr).sort((a, b) => a - b)).toEqual([9, 10]);
		const nine = reviewers.find((each) => each.pr === 9)!;
		const ten = reviewers.find((each) => each.pr === 10)!;
		tend.githubRefusesUndraftAfterEffectOnce("transport failed after changing draft status");
		await tend.reports.review(nine.session, { pr: 9, event: "APPROVE", why: "simplification kept" });
		tend.worker(nine.session, "resting");
		await tend.tickSoon();
		expect(tend.troubles()).toContain("transport failed after changing draft status");
		tend.github(9, { head: PUSHED, lastCommitBy: ME });
		await tend.reports.review(ten.session, { pr: 10, event: "APPROVE", why: "simplification kept" });
		tend.worker(ten.session, "resting");
		tend.githubRefusesHeadOnce("gh exited with status 1. invalid UTF-8 string");
		await tend.tickSoon();
		expect(draftsFlipped(tend)).toContainEqual({ kind: "setDraft", pr: 10, draft: false });
		expect(tend.troubles()).not.toContain("#10");
	});

	test("a failed current-head read retains the self-review report for the next tick", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "simplification kept" });
		tend.worker("sess-1", "resting");
		tend.githubRefusesHeadOnce("GitHub is temporarily unavailable");
		await tend.tickSoon(); expect(tend.troubles()).toContain("GitHub is temporarily unavailable");
		expect(draftsFlipped(tend)).toEqual([]);
		await tend.tickSoon();
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(autoMerged(tend)).toEqual([]);
		expect(toldTo(tend, "author-9")).toHaveLength(1);
	});

	test("a reviewer's push GitHub has not exposed yet is not reviewed again: the PR goes ready at the head GitHub shows", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", head: PUSHED, why: "simplification pushed" });
		tend.worker("sess-1", "resting");
		await tend.tickSoon();
		expect(draftsFlipped(tend)).toEqual([]);
		tend.github(9, { head: PUSHED, lastCommitBy: ME });
		await tend.refresh();
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(autoMerged(tend)).toEqual([]);
		expect(started(tend)).toHaveLength(1);
	});

	test("a simplification commit pushed after the last GitHub read can be reviewed and undrafted at its actual head", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", head: PUSHED, why: "simplification kept and pushed" });
		tend.github(9, { head: PUSHED, lastCommitBy: ME });
		await tend.tickSoon();
		expect(draftsFlipped(tend)).toEqual([]);
		await tend.refresh();
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([READY]);
		expect(autoMerged(tend)).toEqual([]);
		expect((await tend.remembered(9)).kept).toMatchObject({ head: PUSHED });
		expect(spoken(tend).at(-1)).toMatchObject({ session: "author-9", words: expect.stringContaining(`at head ${PUSHED.slice(0, 7)} landed`) });
	});

	test("a newer remote head than the reviewer's report stays a draft: the approval was of the older head", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", head: headOf(9), why: "the old head was fine" });
		tend.worker("sess-1", "resting");
		tend.github(9, { head: PUSHED, lastCommitBy: ME });
		await tend.tickSoon();
		expect(tend.store().listed()[0]!.memory.actionError).toBe(`held: the self-review approved ${headOf(9).slice(0, 7)}, not the head ${PUSHED.slice(0, 7)}`);
		await tend.tick();
		expect(draftsFlipped(tend)).toEqual([]);
		expect(autoMerged(tend)).toEqual([]);
		expect(toldTo(tend, "sess-1")).toEqual([]);
	});
});

describe("the review bot is nudged after a push it has not looked at", () => {
	test("the query uses CodeRabbit's bot account for filtered reviews and pages through every review thread", async () => {
		for (const reviewBot of ["coderabbitai", "coderabbitai[bot]"]) {
			const tend = await standing({ reviewBot, prs: [mine(3787, { reviewBot: "reviewedHead" })] });
			await tend.tick();
			const detail = tend.githubQueries.find((entry) => batchedPullsOf(entry.query).includes(3787));
			expect(detail?.variables.bot).toBe("coderabbitai[bot]");
			expect(detail?.query).toContain("reviewThreads(first: 100) { pageInfo { hasNextPage endCursor }");
			expect(commented(tend)).toEqual([]);
		}
	});
	const pushed = (over: Partial<WorldPull> = {}): WorldPull => mine(3260, { lastCommitBy: ME, reviewBot: "reviewedOlderHead", headAgeMinutes: 31, ...over });

	test("half an hour after Brian's push, with the bot's review on an older head: one comment asking it to look again, and none more while GitHub has not yet shown it", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed()] });
		await tend.tick();
		expect(commented(tend)).toMatchObject([{ kind: "commented", pr: 3260, body: "@coderabbitai I pushed, please rereview" }]);
		await tend.tick();
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
	});

	test("a new push he makes at the settled age is asked about again, once", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed()] });
		await tend.tick();
		tend.github(3260, { head: PUSHED });
		await tend.tick();
		await tend.tick();
		expect(commented(tend).map((event) => event.pr)).toEqual([3260, 3260]);
	});

	test("half an hour after the push with no review from the bot at all: one comment asking it to review", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed({ reviewBot: "pending" })] });
		await tend.tick();
		expect(commented(tend)).toMatchObject([{ kind: "commented", pr: 3260, body: "@coderabbitai please review" }]);
	});

	const MINUTE = 60_000;
	const FAILED = `@${ME} I couldn't produce a complete response to this request. Please try again.`;
	const RATE_LIMITED = "> [!WARNING]\n> ## ⚠️ Action not completed\n> Review rate limited.";
	const nudgeAt = (id: string, at: number) => ({ id, at, by: ME, words: "@coderabbitai I pushed, please rereview" });
	const botSays = (id: string, at: number, words: string) => ({ id, at, by: "coderabbitai", isBot: true, words });
	const nudges = (tend: Tend) => commented(tend).filter((event) => event.body.includes("please rereview"));
	const resolves = (tend: Tend) => commented(tend).filter((event) => event.body === "@coderabbitai resolve");

	test("no nudge again at a head where the bot answered the nudge without a review", async () => {
		const committedAt = Date.parse(NOW) - 31 * MINUTE;
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed({ comments: [
			nudgeAt("nudge", committedAt - MINUTE),
			botSays("bot-answer", committedAt + MINUTE, `@${ME} Sure, I'll take another look at the changes.`),
		] })] });
		await tend.tick();
		await tend.tick();
		expect(commented(tend)).toEqual([]);
	});

	test("a failed answer is asked again 15 minutes after it, and not before", async () => {
		const now = Date.parse(NOW);
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed({ headAgeMinutes: 60, comments: [nudgeAt("nudge-1", now - 2 * MINUTE), botSays("failed-1", now - MINUTE, FAILED)] })] });
		await tend.tick();
		tend.wait(5);
		await tend.tick();
		expect(commented(tend)).toEqual([]);
		await tend.tick();
		expect(commented(tend)).toMatchObject([{ kind: "commented", pr: 3260, body: "@coderabbitai I pushed, please rereview" }]);
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
	});

	test("after the third failed answer: one resolve, and no fourth nudge", async () => {
		const now = Date.parse(NOW);
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed({ headAgeMinutes: 180, comments: [
			nudgeAt("nudge-1", now - 150 * MINUTE), botSays("failed-1", now - 149 * MINUTE, FAILED),
			nudgeAt("nudge-2", now - 120 * MINUTE), botSays("failed-2", now - 119 * MINUTE, FAILED),
			nudgeAt("nudge-3", now - 90 * MINUTE), botSays("failed-3", now - 89 * MINUTE, FAILED),
		] })] });
		await tend.tick();
		await tend.tick();
		tend.wait(30);
		await tend.tick();
		expect(commented(tend)).toMatchObject([{ kind: "commented", pr: 3260, body: "@coderabbitai resolve" }]);
	});

	test("a rate-limited answer is resolved at once, once", async () => {
		const now = Date.parse(NOW);
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed({ comments: [nudgeAt("nudge-1", now - 2 * MINUTE), botSays("limited", now - MINUTE, RATE_LIMITED)] })] });
		await tend.tick();
		await tend.tick();
		expect(commented(tend)).toMatchObject([{ kind: "commented", pr: 3260, body: "@coderabbitai resolve" }]);
	});

	test("a resolve already on GitHub at this head is not posted again", async () => {
		const now = Date.parse(NOW);
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed({ comments: [
			nudgeAt("nudge-1", now - 5 * MINUTE), botSays("limited", now - 4 * MINUTE, RATE_LIMITED),
			{ id: "resolve", at: now - 3 * MINUTE, by: ME, words: "@coderabbit resolve" },
		] })] });
		await tend.tick();
		expect(commented(tend)).toEqual([]);
	});

	test("only CodeRabbit's direct answer to an ask is read: its later words about a rate limit resolve nothing", async () => {
		const now = Date.parse(NOW);
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed({ reviewBot: "reviewedOlderHead", comments: [
			botSays("unasked", now - 20 * MINUTE, "This change adds a rate limit to the login endpoint. Please try again with a smaller window."),
			nudgeAt("nudge-1", now - 10 * MINUTE), botSays("answer", now - 9 * MINUTE, `@${ME} Sure, I'll review the changes.`),
			botSays("later", now - 5 * MINUTE, "Review rate limited."),
		] })] });
		await tend.tick();
		await tend.tick();
		expect(commented(tend)).toEqual([]);
	});

	test.each<[string, Partial<WorldPull>]>([
		["the other checks are still running", { ci: "running" }],
		["another check failed", { ci: "failing", failingChecks: ["unit"] }],
		["the PR has conflicts", { hasConflicts: true }],
		["CodeRabbit's own check is running", { reviewBotCheck: "pending" }],
	])("no nudge while %s", async (_name, over) => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed(over)] });
		await tend.tick();
		expect(commented(tend)).toEqual([]);
	});

	test.each<[string, Partial<WorldPull>]>([
		["failed", { reviewBotCheck: "failed" }],
		["missing", {}],
	])("a nudge goes out when the other checks are green and CodeRabbit's check is %s", async (_name, over) => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed(over)] });
		await tend.tick();
		expect(nudges(tend)).toHaveLength(1);
	});

	test("#3959: the failed answer is asked again, and the rate-limited answer to that ends in the resolve", async () => {
		const pushedAt = Date.parse("2026-10-22T19:50:00Z");
		const failedAt = Date.parse("2026-10-22T20:22:59Z");
		const pr = pushed({ number: 3959, head: "b852c03".padEnd(40, "0"), headAgeMinutes: 33, comments: [
			nudgeAt("station-nudge", Date.parse("2026-10-22T20:22:42Z")),
			botSays("cannot-complete", failedAt, FAILED),
		] });
		const tend = await standing({ reviewBot: "coderabbitai", now: "2026-10-22T20:23:00Z", prs: [pr] });
		expect(pushedAt).toBe(tend.now() - 33 * MINUTE);
		await tend.tick();
		expect(commented(tend)).toEqual([]);
		tend.wait(10);
		await tend.tick();
		expect(nudges(tend).map((event) => event.pr)).toEqual([3959]);
		const retriedAt = tend.now();
		tend.github(3959, { comments: [...pr.comments!, nudgeAt("station-retry", retriedAt), botSays("rate-limited", retriedAt + 7_000, RATE_LIMITED)] });
		await tend.tick();
		await tend.tick();
		expect(resolves(tend).map((event) => event.pr)).toEqual([3959]);
		expect(nudges(tend)).toHaveLength(1);
	});

	test.each<[string, Partial<WorldPull>]>([
		["the push was not his", { lastCommitBy: "reviewer-alpha" }],
		["the bot already reviewed this head", { reviewBot: "reviewedHead" }],
		["the push is minutes old", { headAgeMinutes: 10 }],
		["he already asked at this head", { hasNudgedThisHead: true }],
		["the PR is not his", { author: "reviewer-alpha" }],
		["the PR is a draft", { isDraft: true }],
		["the PR is muted", { remembered: { muted: true } }],
	])("no nudge when %s", async (_name, over) => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [pushed(over)] });
		await tend.tick();
		expect(commented(tend)).toEqual([]);
	});
});

describe("outside Brian's working hours only the allowed review bots review", () => {
	const fixed = { landing: { by: "fix", land: true, why: "every finding fixed or answered" } } as const;
	const OLDER = "f".repeat(40);
	const IN_HOURS_NOW = "2026-09-11T17:00:00Z";
	const changeBy = (by: string, body: string) => ({ id: `review-${by}`, head: OLDER, by, state: "CHANGES_REQUESTED" as const, body });
	const answered = (over: Partial<WorldPull>): WorldPull => mine(3787, { reviewBot: "reviewedHead", remembered: fixed, ...over });
	const dismissed = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "reviewDismissed" }> => event.kind === "reviewDismissed").map((event) => event.review);

	test("off hours, a fixed change request asks no person to review again", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", workingHours: BRIAN_WORKING_HOURS, prs: [answered({ changesRequestedAtOlderHeadBy: ["reviewer-alpha"] })] });
		await tend.tick();
		expect(reviewRequested(tend)).toEqual([]);
	});

	test.each<[string, string, string]>([
		["REDDITARUN", "## 🪿 Review — Silly Goose\nPlease rename this.", "kept"],
		["REDDITARUN", "Please rename this.", "dismissed"],
		["alanpog", "<!-- prra:close head=abc -->\nAutomated review by pr-review-agent running as @alanpog", "kept"],
		["alanpog", "Please rename this.", "dismissed"],
		["reviewer-alpha", "Please rename this.", "dismissed"],
	])("off hours, %s's fixed change request with body %p ends %s", async (by, body, outcome) => {
		const tend = await standing({ reviewBot: "coderabbitai", workingHours: BRIAN_WORKING_HOURS, prs: [answered({ recordedReviews: [changeBy(by, body)] })] });
		await tend.tick();
		await tend.tick();
		expect(dismissed(tend)).toEqual(outcome === "dismissed" ? [`review-${by}`] : []);
		expect(reviewRequested(tend)).toEqual([]);
	});

	test("off hours, a change request not yet fixed goes to the fixer first and is not dismissed", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", workingHours: BRIAN_WORKING_HOURS, prs: [answered({ remembered: {}, recordedReviews: [changeBy("reviewer-alpha", "Please rename this.")] })] });
		await tend.tick();
		expect(dismissed(tend)).toEqual([]);
	});

	test("in hours, the same fixed change requests are asked again and none is dismissed", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", now: IN_HOURS_NOW, workingHours: BRIAN_WORKING_HOURS, prs: [answered({ recordedReviews: [changeBy("REDDITARUN", "Please rename this.")] })] });
		await tend.tick();
		expect(dismissed(tend)).toEqual([]);
		expect(reviewRequested(tend)).toEqual([{ kind: "reviewRequested", pr: 3787, reviewers: ["REDDITARUN"] }]);
	});
});

describe("a reviewer whose change request a fix answered is asked to look again", () => {
	const fixed = { landing: { by: "fix", land: true, why: "every finding fixed or answered" } } as const;
	const answered = (over: Partial<WorldPull>): WorldPull => mine(3787, { reviewBot: "reviewedHead", changesRequestedAtOlderHeadBy: ["reviewer-alpha"], remembered: fixed, ...over });

	test("once the fix lane is done at this head: one request to the reviewer, and none more while GitHub shows them asked", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [answered({})] });
		await tend.tick();
		expect(reviewRequested(tend)).toEqual([{ kind: "reviewRequested", pr: 3787, reviewers: ["reviewer-alpha"] }]);
		await tend.tick();
		await tend.tick();
		expect(reviewRequested(tend)).toHaveLength(1);
	});

	test("every reviewer still standing on an older head is asked in one request; the review bot is left to its nudge", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [answered({ changesRequestedAtOlderHeadBy: ["reviewer-alpha", "coderabbitai", "reviewer-beta"] })] });
		await tend.tick();
		expect(reviewRequested(tend).map((event) => event.reviewers)).toEqual([["reviewer-alpha", "reviewer-beta"]]);
	});

	test.each<[string, Partial<WorldPull>]>([
		["the fix lane has not finished at this head", { remembered: {} }],
		["the reviewer is already asked", { requestedReviewers: ["reviewer-alpha"] }],
		["the change request is at this head", { changesRequestedAtOlderHeadBy: [], changesRequestedBy: ["reviewer-alpha"] }],
		["the PR is not his", { author: "reviewer-gamma" }],
		["the PR is muted", { remembered: { ...fixed, muted: true } }],
	])("no request when %s", async (_name, over) => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [answered(over)] });
		await tend.tick();
		expect(reviewRequested(tend)).toEqual([]);
	});
});

describe("between two reads of GitHub", () => {
	const asked = (number: number): WorldPull => ({ number, ci: "green", requestedReviewers: [ME] });
	const claimedByUs: Partial<WorldPull> = { reviewClaim: { by: ME, agent: "tend" } };

	test("a worker that pushed is not sent back to the head it left: its PR waits for a read that began after the push", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3260, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED });
		tend.worker("sess-1", "resting");
		await tend.tickSoon();
		await tend.tickSoon();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		tend.github(3260, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
	});

	test("a reviewer that quit is retried only once a read shows the claim it left, so a second claim is never posted", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		expect(commented(tend).map((event) => event.body.split("\n")[0])).toEqual([`<!-- tend:claim head=${headOf(7)} -->`]);
		tend.worker("sess-1", "resting");
		await tend.tickSoon();
		await tend.tickSoon();
		expect(started(tend)).toHaveLength(1);
		expect(spoken(tend)).toEqual([]);
		tend.github(7, claimedByUs);
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Review PR #7") }]);
		expect(commented(tend)).toHaveLength(1);
	});

	test("the ask to the review bot is made once", async () => {
		const tend = await standing({ reviewBot: "coderabbitai", prs: [mine(3260, { lastCommitBy: ME, reviewBot: "pending", headAgeMinutes: 31 })] });
		await tend.tick();
		await tend.tickSoon();
		await tend.tickSoon();
		expect(commented(tend)).toHaveLength(1);
	});

	test("a press in the window after a push filed before the split stands pending behind the read, and starts once it lands", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3260, { reviewBot: "reviewedHead" })] });
		await tend.tick();
		await tend.reports.beforeTheSplit("sess-1", { kind: "pushed", head: PUSHED, summary: "done", why: "one-line fix, tests green" });
		tend.worker("sess-1", "resting");
		await tend.tickSoon();
		await tend.press.fix(3260);
		expect(row(tend, 3260)).toMatchObject({ plate: "queued", headline: "Pending fix · GitHub has not caught up" });
		tend.github(3260, { head: PUSHED, lastCommitBy: ME });
		await tend.tick();
		expect(spoken(tend)).toMatchObject([{ session: "sess-1", words: expect.stringContaining("Fix PR #3260") }]);
	});
});

describe("after a merge", () => {
	test("the merged PR's worker is retired on the next tick and forgotten", async () => {
		const tend = await standing({ prs: [mine(3129, { isMerged: true, remembered: { session: { id: "sess-a", state: "resting", role: "fix" } } })] });
		await tend.tick();
		expect(retired(tend)).toEqual(["sess-a"]);
		expect(stopped(tend)).toEqual([]);
		expect(tend.isArchived("sess-a")).toBe(true);
		expect((await tend.remembered(3129)).session).toBeNull();
		expect(tend.seen()).toEqual([]);
	});

	test("a reviewer that finishes after its PR merged has its review kept as the PR's record; nothing posts", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [{ number: 9, requestedReviewers: [ME] }] });
		await tend.tick();
		tend.github(9, { isMerged: true });
		await tend.tick();
		expect(await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", why: "the guard is missing" })).toMatchObject({ accepted: true, recorded: true, note: expect.stringContaining("merged") });
		expect(tend.ledger).toMatchObject([{ station: "fixers", lane: "review", subject: { id: "#9" }, stamp: headOf(9), land: false, why: "the guard is missing", session: "sess-1" }]);
		expect(posted(tend)).toEqual([]);
	});

	test("a PR someone closed on GitHub has its worker retired with its clone, as a merged one", async () => {
		const tend = await standing({ prs: [mine(3129, { remembered: { session: { id: "sess-a", state: "resting", role: "fix" } } })] });
		await tend.tick();
		tend.github(3129, { isClosed: true });
		await tend.tick();
		expect(retired(tend)).toEqual(["sess-a", "sess-1"]);
	});

	test("a merged PR's worker that dropped off the roster is still retired with its clone, and one the daemon no longer has counts as done", async () => {
		const tend = await standing({ prs: [
			mine(3129, { isMerged: true, remembered: { session: { id: "sess-a", state: "resting", role: "fix" } } }),
			mine(3130, { isMerged: true, remembered: { session: { id: "sess-b", state: "resting", role: "fix" } } }),
		] });
		tend.rosterDrops("sess-a");
		tend.daemonLoses("sess-b");
		await tend.tick();
		expect(retired(tend)).toEqual(["sess-a"]);
		expect(tend.isArchived("sess-a")).toBe(true);
		expect((await tend.remembered(3129)).session).toBeNull();
		expect((await tend.remembered(3130)).session).toBeNull();
		expect(tend.seen()).toEqual([]);
	});

	test("a worker whose card the daemon refuses shows the refusal on its own PR, the tick goes on, and its neighbour's PR stays clean", async () => {
		const tend = await standing({ prs: [
			mine(3129, { remembered: { session: { id: "sess-a", state: "running", role: "fix" } } }),
			mine(3130, { remembered: { session: { id: "sess-b", state: "running", role: "fix" } } }),
		] });
		tend.daemonRefusesCardOf("sess-a", "Could not draw the worker card of sess-a: The card is too large.");
		await tend.tick();
		expect(row(tend, 3129).refusal).toBe("Could not draw the worker card of sess-a: The card is too large.");
		expect(row(tend, 3130).refusal ?? null).toBeNull();
		expect((await tend.remembered(3129)).session).toBe("sess-a");
	});

	test("a PR whose only red line was a refused card shows none once a later roster draws the card", async () => {
		const tend = await standing({ prs: [mine(3129, { remembered: { session: { id: "sess-a", state: "running", role: "fix" } } })] });
		tend.daemonRefusesCardOf("sess-a", "Could not draw the worker card of sess-a: The card is too large.");
		await tend.tick();
		expect(row(tend, 3129).refusal).toBe("Could not draw the worker card of sess-a: The card is too large.");
		tend.daemonDrawsCardOf("sess-a");
		await tend.tick();
		expect(row(tend, 3129).refusal ?? null).toBeNull();
		expect(tend.store().read().memories.get(3129)?.actionError ?? null).toBeNull();
	});

	test("a closed PR's worker that dropped off the roster is retired with its clone", async () => {
		const tend = await standing({ prs: [mine(3129, { isClosed: true, remembered: { session: { id: "sess-a", state: "resting", role: "fix" } } })] });
		tend.rosterDrops("sess-a");
		await tend.tick();
		expect(retired(tend)).toEqual(["sess-a"]);
		expect((await tend.remembered(3129)).session).toBeNull();
	});
});

describe("a PR keeps one conversation per side for as long as it is open", () => {
	const handedOver = (number: number): WorldPull =>
		mine(number, { isDraft: true, remembered: { session: { id: `author-${number}`, state: "resting", role: "hand" } } });

	test("a self-review hands its findings to Workers when the author's conversation went to the archive: it is restored, then moved", async () => {
		const tend = await standing({ prs: [handedOver(9)] });
		await tend.tick();
		tend.worker("author-9", "archived");
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "REQUEST_CHANGES", hold: true, why: "two findings need the author" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(restored(tend)).toEqual(["author-9"]);
		expect(tend.happened.filter((event) => event.kind === "movedToWorkers")).toEqual([{ kind: "movedToWorkers", session: "author-9" }]);
		expect(handedRevisions(tend)).toHaveLength(1);
	});

	test("words for a fixer whose conversation went to the archive restore it and reach it", async () => {
		const tend = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await tend.press.fix(3260);
		await tend.tick();
		tend.worker("sess-1", "archived");
		await tend.tick();
		await tend.press.fix(3260, "the flake is in the retry helper");
		expect(restored(tend)).toEqual(["sess-1"]);
		expect(spoken(tend).at(-1)).toMatchObject({ session: "sess-1", words: expect.stringContaining("the flake is in the retry helper") });
		expect(started(tend)).toHaveLength(1);
	});

	test("a restore the daemon refuses refuses the start, said on the row: the side's conversation is never replaced, and the next tick restores it", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3075)] });
		await tend.tick();
		tend.worker("sess-1", "archived");
		tend.daemonRefusesRestoreOnce("the clone could not be reprovisioned");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect((await tend.remembered(3075)).session).toBe("sess-1");
		expect(row(tend, 3075).refusal).toContain("the clone could not be reprovisioned");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(restored(tend)).toEqual(["sess-1"]);
		expect(spoken(tend).at(-1)).toMatchObject({ session: "sess-1", words: expect.stringContaining("Fix PR #3075") });
	});

	test("a new thread wakes the same conversation, compacting a cold prompt cache but not a warm one", async () => {
		const cold = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await cold.press.fix(3260);
		await cold.tick();
		await cold.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed", summary: "the unit job is flaky" });
		cold.worker("sess-1", "resting");
		await cold.tick();
		cold.wait(10);
		cold.github(3260, { threads: [{ by: "reviewer-alpha", id: "thread-new", lastId: "comment-new" }] });
		await cold.refresh();
		await cold.press.fix(3260);
		await cold.tick();
		expect(compacted(cold)).toEqual(["sess-1"]);
		const order = cold.happened.filter((event) => event.kind === "compacted" || event.kind === "spoken").map((event) => event.kind);
		expect(order.at(-2)).toBe("compacted");
		expect(order.at(-1)).toBe("spoken");

		const warm = await standing({ prs: [red(3260, { remembered: { selfReviewedAtHead: true } })] });
		await warm.press.fix(3260);
		await warm.tick();
		await warm.reports.fix("sess-1", { pr: 3260, verdict: "already-fixed", summary: "the unit job is flaky" });
		warm.worker("sess-1", "resting");
		await warm.tickSoon();
		warm.github(3260, { threads: [{ by: "reviewer-alpha", id: "thread-new", lastId: "comment-new" }] });
		await warm.refresh();
		await warm.press.fix(3260);
		await warm.tickSoon();
		expect(compacted(warm)).toEqual([]);
		expect(spoken(warm).at(-1)).toMatchObject({ session: "sess-1" });
	});

	test("the author's conversation never hears a review, and the reviewer's never fixes: a fix after a self-review starts the author's side", async () => {
		const tend = await standing({ prs: [mine(9, { isDraft: true })] });
		await tend.tick();
		await expect(tend.press.review(9)).rejects.toThrow("#9 already has a worker running.");
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 9, event: "APPROVE", why: "clean and small" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		tend.github(9, { ci: "failing", failingChecks: ["unit"] });
		await tend.refresh();
		await tend.press.fix(9);
		await tend.tick();
		const fixer = started(tend).find((event) => event.goal.includes("Fix PR #9"));
		expect(fixer?.session).toBe("sess-2");
		expect(spoken(tend).filter((event) => event.session === "sess-1" && event.words.includes("Fix PR #9"))).toEqual([]);
	});

	test("a merged PR lets its conversations go, one in the archive included: nothing is left remembered, and the archived one stays where a finished session lives", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3075)] });
		await tend.tick();
		tend.worker("sess-1", "archived");
		await tend.tick();
		tend.worker("sess-1", "archived");
		tend.github(3075, { isMerged: true });
		await tend.tick();
		await tend.tick();
		expect((await tend.remembered(3075)).session).toBeNull();
		expect(tend.seen()).toEqual([]);
		expect(stopped(tend)).toEqual([]);
		expect(tend.isArchived("sess-1")).toBe(true);
	});
});

describe("a question's option armed with a press runs in the station when picked, and the worker is not woken (a fixer's question filed before the split may still offer Push)", () => {
	const filedBeforeTheSplit = (tend: Tend, session: string) => tend.wear(session, (tend.wornRefs(session) ?? []).filter((ref) => ref.kind !== COMMITS_ONLY_REF));
	const questioned = async (pull: WorldPull, switches: Partial<Record<"fixing" | "reviewing", "on">>, report: Parameters<Tend["reports"]["question"]>[1]) => {
		const tend = await standing({ switches, prs: [pull] });
		await tend.tick();
		filedBeforeTheSplit(tend, "sess-1");
		await tend.reports.question("sess-1", report);
		tend.worker("sess-1", "resting");
		await tend.tick();
		return tend;
	};
	const PUSH_OR_REWRITE = [
		{ label: "Push it", consequence: "The migration fix goes up as it is.", press: "push" as const },
		{ label: "Rewrite it", consequence: "The fixer splits the migration first.", press: "say" as const },
	];
	const fixQuestion = { pr: 3260, question: "Push the migration fix as one commit?", options: PUSH_OR_REWRITE, head: PREPARED };

	test("Push pushes the commit the fixer prepared, and the push lands", async () => {
		const tend = await questioned(red(3260), { fixing: "on" }, fixQuestion);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Answer" });
		await tend.press.choose(3260, 0);
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([{ kind: "gitPushed", checkout: "/clones/brian/the-3260", local: PREPARED, branch: "brian/the-3260", remoteHead: headOf(3260), rebases: false, baseHead: BASE_HEAD }]);
		expect(spoken(tend)).toEqual([]);
		expect(tend.store().read().memories.get(3260)?.question).toBeNull();
		tend.github(3260, { head: PREPARED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "landed", headline: "Pushed, waiting on review · pushed on Brian's Push" });
		expect(spoken(tend)).toEqual([]);
	});

	test("on an ADR, Push is Brian's own approval: it is recorded, the fixer is told, and the fixer's push lands", async () => {
		const tend = await questioned(red(3260, { isAdr: true }), { fixing: "on" }, fixQuestion);
		await tend.press.choose(3260, 0);
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([]);
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "Push it", from: "user" }]);
		expect(tend.store().read().memories.get(3260)?.question).toBeNull();
		await tend.reports.fix("sess-1", { pr: 3260, verdict: "fixed", pushed: PREPARED });
		tend.github(3260, { head: PREPARED, lastCommitBy: ME, ci: "running" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(row(tend, 3260).headline).not.toContain("without your Push approval");
		expect(tend.store().read().memories.get(3260)?.question).toBeNull();
	});

	test("when the station cannot push, the pick reaches the fixer as Brian's answer and the row says why", async () => {
		const tend = await questioned(red(3260), { fixing: "on" }, fixQuestion);
		tend.gitRefusesPushOnce("the fixer's clone is no longer at the prepared commit");
		await tend.press.choose(3260, 0);
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "Push it", from: "user" }]);
		expect(tend.store().read().memories.get(3260)?.actionError).toContain("your answer “Push it” went to the fixer");
	});

	test("an option without a press is Brian's answer in the worker's own words", async () => {
		const tend = await questioned(red(3260), { fixing: "on" }, fixQuestion);
		await tend.press.choose(3260, 1);
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "Rewrite it", from: "user" }]);
		expect(tend.happened.filter((event) => event.kind === "gitPushed")).toEqual([]);
	});

	test("a pick the Fixers lead makes for Brian reaches the worker in the lead's own voice", async () => {
		const tend = await questioned(red(3260), { fixing: "on" }, fixQuestion);
		await tend.press.choose(3260, 1, "lead");
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "Rewrite it", from: "agent" }]);
	});

	test("the Fixers lead's Push for Brian, when the station cannot push, reaches the fixer in the lead's own voice", async () => {
		const tend = await questioned(red(3260), { fixing: "on" }, fixQuestion);
		tend.gitRefusesPushOnce("the fixer's clone is no longer at the prepared commit");
		await tend.press.choose(3260, 0, "lead");
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "Push it", from: "agent" }]);
	});

	test("only a person picks Push, and a question already answered has no choice left to pick", async () => {
		const tend = await questioned(red(3260), { fixing: "on" }, fixQuestion);
		await expect(tend.press.choose(3260, 0, "agent")).rejects.toThrow("Only a person can approve pushing");
		await tend.press.choose(3260, 1);
		await expect(tend.press.choose(3260, 0)).rejects.toThrow("#3260 has no open question with that choice");
	});

	test("Approve or Request changes posts the reviewer's prepared review with that verdict", async () => {
		const tend = await questioned({ number: 7, ci: "green", requestedReviewers: [ME] }, { reviewing: "on" }, {
			pr: 7, question: "The retry change is sound but untested; approve or ask for tests?",
			options: [
				{ label: "Approve", consequence: "Posts the review as an approval.", press: "approve" as const },
				{ label: "Ask for tests", consequence: "Posts the review asking for changes.", press: "request-changes" as const },
			],
			head: headOf(7), summary: "The retry change reads right; no test pins it.", verdict: "REQUEST_CHANGES", findings: ["no test covers the retry"],
		});
		await tend.press.choose(7, 0);
		expect(posted(tend)).toEqual([{ kind: "posted", pr: 7, head: headOf(7), event: "APPROVE", body: expect.stringContaining("The retry change reads right; no test pins it.") }]);
		expect(spoken(tend)).toEqual([]);
		expect(tend.store().read().memories.get(7)).toMatchObject({ question: null, draft: null });
	});

	test("Convert to draft changes the PR and wakes no one", async () => {
		const tend = await questioned(red(3260), { fixing: "on" }, {
			pr: 3260, question: "The ticket is on hold; take the PR back to draft?",
			options: [{ label: "Back to draft", consequence: "Reviewers stop being asked.", press: "convert-to-draft" as const }],
		});
		await tend.press.choose(3260, 0);
		expect(tend.happened.filter((event) => event.kind === "setDraft")).toEqual([{ kind: "setDraft", pr: 3260, draft: true }]);
		expect(spoken(tend)).toEqual([]);
		expect(tend.store().read().memories.get(3260)?.question).toBeNull();
	});
});

describe("an answer to a question whose Worker is gone is kept for the next Worker", () => {
	const OPTIONS = [
		{ label: "Fix both in this PR", consequence: "The fixer closes both gaps now.", press: "say" as const },
		{ label: "Leave it for the flip", consequence: "Nothing changes in this PR.", press: "say" as const },
	];
	const QUESTION = "Close the dispatcher's gap in this PR or at the flip?";
	const KEPT = `You asked: ${QUESTION} Brian chose: Fix both in this PR. The fixer closes both gaps now.`;
	const GONE = "The Worker that asked is gone; your answer goes to the next one";
	const askedThenGone = async (switches: Partial<Record<"fixing" | "reviewing", "on">>) => {
		const tend = await standing({ switches, prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		await tend.reports.question("sess-1", { pr: 3260, question: QUESTION, options: OPTIONS });
		tend.worker("sess-1", "resting");
		await tend.tick();
		tend.daemonLoses("sess-1");
		await tend.refresh();
		return tend;
	};
	const memoryOf = (tend: Tend) => tend.store().read().memories.get(3260);

	test("the press succeeds, closes the question, forgets the Worker, keeps the question with the choice, and the row says so", async () => {
		const tend = await askedThenGone({});
		await tend.press.choose(3260, 0);
		expect(memoryOf(tend)).toMatchObject({ question: null, instruction: { text: KEPT }, pressed: false });
		expect(memoryOf(tend)?.sessions.fix).toBeUndefined();
		expect(row(tend, 3260).refusal).toBe(GONE);
		expect(spoken(tend)).toEqual([]);
	});

	test("words of Brian's own are kept with the question too", async () => {
		const tend = await askedThenGone({});
		await tend.press.answer(3260, "Only the audit step");
		expect(memoryOf(tend)?.instruction?.text).toBe(`You asked: ${QUESTION} Brian answered: Only the audit step.`);
		expect(memoryOf(tend)?.question).toBeNull();
	});

	test("a lead's pick is named as the lead's, never as Brian's", async () => {
		const tend = await askedThenGone({});
		await tend.press.answer(3260, "Fix both in this PR", "agent");
		expect(memoryOf(tend)?.instruction?.text).not.toContain("Brian");
	});

	test("the next fixer's brief carries the kept answer", async () => {
		const tend = await askedThenGone({});
		await tend.press.choose(3260, 0);
		await tend.press.fix(3260);
		await tend.tick();
		await tend.tick();
		const next = started(tend).at(-1)!;
		expect(next.session).not.toBe("sess-1");
		expect(next.goal).toContain(KEPT);
		expect(row(tend, 3260).refusal).toBeNull();
	});

	test("with fixing off the answer is kept and no Worker starts, until the switch goes on", async () => {
		const tend = await askedThenGone({});
		await tend.press.choose(3260, 0);
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(memoryOf(tend)?.instruction?.text).toBe(KEPT);
	});

	test("on a muted PR the answer is kept and no Worker starts, whatever the switch says", async () => {
		const tend = await askedThenGone({ fixing: "on" });
		await tend.press.mute(3260);
		await tend.press.choose(3260, 0);
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(memoryOf(tend)?.instruction?.text).toBe(KEPT);
	});

	test("a Worker forgotten before the press is treated the same: words said first are kept, and no press starts a Worker past the switch", async () => {
		const tend = await askedThenGone({});
		tend.github(3260, { ci: "green" });
		await tend.refresh();
		await tend.press.talk(3260, "Mind the audit step");
		expect(memoryOf(tend)?.sessions.fix).toBeUndefined();
		await tend.press.choose(3260, 0);
		expect(memoryOf(tend)).toMatchObject({ question: null, pressed: false, instruction: { text: `Mind the audit step\n${KEPT}` } });
		expect(row(tend, 3260).refusal).toBe(GONE);
		await tend.tick();
		expect(started(tend).filter((event) => event.goal.includes("Fix PR #3260"))).toHaveLength(1);
	});

	test("a reviewer's gone: the next reviewer's brief carries the kept answer", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [{ number: 7, ci: "green", requestedReviewers: [ME] }] });
		await tend.tick();
		tend.drawAsk("sess-1");
		await tend.reports.question("sess-1", { pr: 7, question: QUESTION, options: OPTIONS });
		tend.worker("sess-1", "resting");
		await tend.tick();
		tend.daemonLoses("sess-1");
		await tend.refresh();
		await tend.press.choose(7, 0);
		await tend.tick();
		await tend.tick();
		const next = started(tend).at(-1)!;
		expect(next.session).not.toBe("sess-1");
		expect(next.goal).toContain(KEPT);
	});

	test("a question whose Worker is gone stays open and holds the lanes until it is answered", async () => {
		const tend = await askedThenGone({ fixing: "on" });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(memoryOf(tend)?.question?.text).toBe(QUESTION);
		expect(row(tend, 3260)).toMatchObject({ plate: "needsYou", press: "Answer" });
	});

	test("a living asker still hears the answer at once and closes the question", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		await tend.reports.question("sess-1", { pr: 3260, question: QUESTION, options: OPTIONS });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.press.choose(3260, 0);
		expect(spoken(tend)).toEqual([{ kind: "spoken", session: "sess-1", words: "Fix both in this PR", from: "user" }]);
		expect(memoryOf(tend)).toMatchObject({ question: null, instruction: null });
		expect(memoryOf(tend)?.sessions.fix?.id).toBe("sess-1");
		expect(row(tend, 3260).refusal).toBeNull();
	});

	test("a relay that fails any other way leaves the question open and the press shows the error", async () => {
		const tend = await standing({ prs: [red(3260)] });
		await tend.press.fix(3260);
		await tend.tick();
		await tend.reports.question("sess-1", { pr: 3260, question: QUESTION, options: OPTIONS });
		tend.worker("sess-1", "archived");
		await tend.tick();
		tend.daemonRefusesRestoreOnce("the hook did not answer within 60 seconds");
		await expect(tend.press.choose(3260, 0)).rejects.toThrow("the hook did not answer within 60 seconds");
		expect(memoryOf(tend)?.question?.text).toBe(QUESTION);
		expect(memoryOf(tend)?.sessions.fix?.id).toBe("sess-1");
		expect(memoryOf(tend)?.instruction).toBeNull();
	});
});

describe("a PR of mine the merge queue ejected", () => {
	const ejected = (over: Partial<WorldPull> = {}) => reviewed(mine(3813, { ci: "green", isApproved: true, dequeuedReason: "failed_checks", ...over }));
	const ticketsFiled = (tend: Tend) => tend.happened.filter((event) => event.kind === "ticketFiled");
	const merges = (tend: Tend) => tend.happened.filter((event) => event.kind === "autoMerge");
	const rebases = (tend: Tend) => tend.happened.filter((event) => event.kind === "rebased");
	const pushes = (tend: Tend) => tend.happened.filter((event) => event.kind === "gitPushed");
	const isVerdictAsked = (event: Happened) => (event.kind === "started" && event.goal.includes("The merge queue ejected")) || (event.kind === "spoken" && event.words.includes("The merge queue ejected"));
	const judged = async (isFlaky: boolean, over: Partial<WorldPull> = {}) => {
		const tend = await standing({ prs: [ejected(over)] });
		await tend.tick();
		await tend.reports.ejection("sess-1", { pr: 3813, isFlaky, check: "e2e / checkout.spec.ts", why: isFlaky ? "it passed on rerun and fails on main too" : "the failing test covers this PR's change" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		return tend;
	};

	test("a worker is asked only whether the queue's failure is flaky, Fixing off: it reads the merge group's runs and never pushes, rebases, files or re-queues", async () => {
		const tend = await standing({ prs: [ejected()] });
		await tend.tick();
		const [verdict] = started(tend);
		expect(verdict).toMatchObject({ pr: 3813 });
		expect(verdict!.goal).toContain("The merge queue ejected PR #3813");
		expect(verdict!.goal).toContain("gh-readonly-queue/main/pr-3813-");
		expect(verdict!.goal).toContain("kind `ejection`");
		for (const deed of ["--force-with-lease", "gh pr merge", "actions.backlog.collaborate", "Fix PR #3813"]) expect(verdict!.goal).not.toContain(deed);
		expect(row(tend, 3813)).toMatchObject({ plate: "working", headline: "asking whether the queue's failure is flaky", press: "Stop" });
	});

	test("a verdict worker with nothing to judge files nothing: the lane closes as handled at the head, nothing gave up, and no second worker starts", async () => {
		const tend = await standing({ prs: [ejected()] });
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain("kind `nothing` with `reason`");
		await tend.reports.filed("sess-1", { kind: "nothing", reason: "the ejection was for an older head; nothing to judge" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		const memory = tend.store().read().memories.get(3813)!;
		expect(memory.handled.verdict).toBe(headOf(3813));
		expect(memory.failures).toEqual({});
		expect(started(tend)).toHaveLength(1);
		expect(row(tend, 3813).headline).not.toContain("gave up");
	});

	test("flaky: the station asks Backlog to build a ticket for the flake in the flaky-tickets team and project, and puts the PR back in the queue once Backlog accepts it; nothing is pushed or rebased, and the settled request is forgotten", async () => {
		const tend = await judged(true);
		const [filed] = ticketsFiled(tend);
		expect(filed).toEqual({ kind: "ticketFiled", id: expect.stringContaining("3813"), input: {
			title: "Flaky: e2e / checkout.spec.ts", notes: expect.stringContaining("it passed on rerun and fails on main too"), repository: "monorepo",
			placement: { kind: "project", team: FLAKY_TICKETS.team, project: FLAKY_TICKETS.project }, flow: { kind: "build" },
		} });
		await tend.tick();
		expect(merges(tend)).toEqual([]);
		tend.backlogAnswers(filed!.id, { state: "settled" });
		await tend.tick();
		await tend.tick();
		expect(merges(tend)).toEqual([{ kind: "autoMerge", pr: 3813, on: true, method: null }]);
		expect(tend.ticketRequests()).toEqual([]);
		expect(rebases(tend)).toEqual([]);
		expect(pushes(tend)).toEqual([]);
		await tend.tick();
		expect(ticketsFiled(tend)).toHaveLength(1);
		expect(merges(tend)).toHaveLength(1);
	});

	test("flaky, but the PR is a draft: nothing turns auto merge on, since GitHub refuses it for a draft", async () => {
		const tend = await judged(true, { isDraft: true });
		const [filed] = ticketsFiled(tend);
		tend.backlogAnswers(filed!.id, { state: "settled" });
		await tend.tick();
		await tend.tick();
		expect(merges(tend)).toEqual([]);
	});

	test("flaky, and Backlog refuses the filing: the PR waits under Needs you with the refusal and Retry, not back in the queue; Retry files it again, and its acceptance re-queues it", async () => {
		const tend = await judged(true);
		const [first] = ticketsFiled(tend);
		tend.backlogAnswers(first!.id, { state: "refused", refusal: "Backlog files in THE, not OPS." });
		await tend.tick();
		await tend.tick();
		expect(row(tend, 3813)).toMatchObject({ plate: "needsYou", press: "Retry", headline: "flake ticket refused · Backlog files in THE, not OPS.", tone: "bad" });
		expect(merges(tend)).toEqual([]);
		expect(tend.ticketRequests()).toEqual([]);
		await tend.press.refile(3813);
		const [, again] = ticketsFiled(tend);
		expect(again!.id).not.toBe(first!.id);
		expect(again!.input).toEqual(first!.input);
		tend.backlogAnswers(again!.id, { state: "settled" });
		await tend.tick();
		await tend.tick();
		expect(merges(tend)).toEqual([{ kind: "autoMerge", pr: 3813, on: true, method: null }]);
		expect(tend.ticketRequests()).toEqual([]);
	});

	test("a refused flake ticket stops asking for Retry once the PR is no longer out of the queue at that ejection", async () => {
		const tend = await judged(true);
		const [first] = ticketsFiled(tend);
		tend.backlogAnswers(first!.id, { state: "refused", refusal: "Backlog files in THE, not OPS." });
		await tend.tick();
		await tend.tick();
		expect(row(tend, 3813)).toMatchObject({ press: "Retry", headline: "flake ticket refused · Backlog files in THE, not OPS." });
		tend.github(3813, { dequeuedReason: undefined, isQueued: true, queuePosition: 1, isAutoMergeOn: true });
		await tend.tick();
		await tend.tick();
		expect(row(tend, 3813)).not.toMatchObject({ press: "Retry" });
		expect(row(tend, 3813).headline).not.toContain("flake ticket refused");
	});

	test("not flaky: GitHub rebases the branch, nothing is pushed and the approval stands; it goes back in the queue once CI is green at the rebased head", async () => {
		const tend = await judged(false);
		expect(rebases(tend)).toEqual([{ kind: "rebased", pr: 3813 }]);
		expect(pushes(tend)).toEqual([]);
		expect(ticketsFiled(tend)).toEqual([]);
		tend.github(3813, { ci: "running" });
		await tend.tick();
		await tend.tick();
		expect(merges(tend)).toEqual([]);
		expect(row(tend, 3813).gates?.review).toBe("ok");
		tend.github(3813, { ci: "green" });
		await tend.tick();
		expect(merges(tend)).toEqual([{ kind: "autoMerge", pr: 3813, on: true, method: null }]);
		await tend.tick();
		expect(merges(tend)).toHaveLength(1);
		expect(rebases(tend)).toHaveLength(1);
	});

	test("not flaky, and GitHub cannot rebase for conflicts: the PR's one author Worker, which gave the verdict, is told in a round of its own to rebase it, Fixing off; no second Worker starts", async () => {
		const tend = await judged(false, { conflictsOnRebase: true });
		await tend.tick();
		const [verdict, ...others] = started(tend);
		expect(others).toEqual([]);
		expect(spoken(tend).filter((event) => event.session === verdict!.session)).toMatchObject([{ words: expect.stringContaining("GitHub could not, because it conflicts") }]);
		expect(rebases(tend)).toEqual([]);
		expect(pushes(tend)).toEqual([]);
	});

	test("a verdict worker that gives up puts the PR under Needs you with Retry, and Retry asks for the verdict again", async () => {
		const tend = await standing({ prs: [ejected()] });
		await tend.tick();
		for (let crashes = 1; crashes <= 4; crashes += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		expect(row(tend, 3813)).toMatchObject({ plate: "needsYou", press: "Retry", headline: "station trouble · failed 4 times at this head · the program exited · with the lead", tone: "bad" });
		const asked = tend.happened.filter(isVerdictAsked).length;
		await tend.press.verdict(3813);
		await tend.tick();
		expect(tend.happened.filter(isVerdictAsked)).toHaveLength(asked + 1);
		expect(row(tend, 3813)).toMatchObject({ plate: "working", headline: "asking whether the queue's failure is flaky" });
	});

	test("a fixer on an ejected PR is told the station is judging the ejection, and not to rebase or re-queue for it", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [ejected({ ci: "failing", failingChecks: ["unit"], isApproved: false })] });
		await tend.tick();
		const fixer = started(tend).find((event) => event.goal.startsWith("Fix PR #3813"));
		expect(fixer?.goal).toContain("The merge queue ejected this PR");
		expect(fixer?.goal).toContain("do not rebase it or put it back in the queue");
	});

	test("the verdict is asked once per ejection at a head: not again on later ticks, nor after the head moves", async () => {
		const tend = await judged(false);
		tend.github(3813, { ci: "green" });
		await tend.tick();
		await tend.tick();
		expect(tend.happened.filter(isVerdictAsked)).toHaveLength(1);
	});

	test("a person taking it out of the queue themselves owes nothing", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [ejected({ dequeuedReason: "manual" })] });
		await tend.tick();
		expect(started(tend)).toEqual([]);
		expect(row(tend, 3813).headline).not.toContain("dropped from the merge queue");
	});
});

describe("a fixer's guided option runs on a cheaper model, in the fixer's checkout, without waking the fixer", () => {
	const GUIDED = { model: "cheap/flash", thinkingLevel: "low" };
	const GUIDANCE = "git fetch origin main and rebase onto FETCH_HEAD; in db/schema.ts keep main's column; run `bun test db`; commit; push with lease; file `pushed`.";
	const asked = async (guided: { model: string; thinkingLevel: string | null } = GUIDED) => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(3260)], guided });
		await tend.tick();
		await tend.reports.question("sess-1", {
			pr: 3260, question: "The rebase conflicts in db/schema.ts; keep main's column or ours?",
			options: [
				{ label: "Keep main's column", consequence: "A cheaper session rebases and keeps main's column.", press: "guided", guidance: GUIDANCE },
				{ label: "Keep ours", consequence: "The fixer rewrites the migration.", press: "say" },
			],
		});
		tend.worker("sess-1", "resting");
		await tend.tick();
		return tend;
	};

	test("picking it starts a fresh session on the guided model in the fixer's own checkout, briefed with the fixer's guidance", async () => {
		const tend = await asked();
		await tend.press.choose(3260, 0);
		expect(started(tend)).toHaveLength(2);
		const cheap = started(tend)[1]!;
		expect(cheap).toMatchObject({ pr: 3260, model: GUIDED.model, thinkingLevel: GUIDED.thinkingLevel, checkout: started(tend)[0]!.checkout });
		expect(cheap.goal).toContain(GUIDANCE);
		expect(cheap.goal).toContain("The person picked: Keep main's column");
		expect(spoken(tend)).toEqual([]);
		expect(tend.store().read().memories.get(3260)?.question).toBeNull();
	});

	test("its push lands as the fixer's own, and the fixer stays the PR's fixer", async () => {
		const tend = await asked();
		await tend.press.choose(3260, 0);
		await tend.reports.fix("sess-2", { pr: 3260, verdict: "fixed", pushed: PUSHED, head: PUSHED, why: "rebased, kept main's column, db tests green" });
		tend.worker("sess-2", "resting");
		tend.github(3260, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(row(tend, 3260)).toMatchObject({ plate: "landed" });
		expect(tend.store().read().memories.get(3260)?.sessions.fix?.id).toBe("sess-1");
		expect(spoken(tend)).toEqual([]);
	});

	test("when it asks, a second pass starts in the fixer's checkout with that as its handoff, and nothing is sent back to the fixer", async () => {
		const tend = await asked();
		await tend.press.choose(3260, 0);
		tend.drawAsk("sess-2");
		await tend.reports.question("sess-2", { pr: 3260, question: "`bun test db` fails on a test the guidance did not name; go on?", options: [] });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.tick();
		expect(spoken(tend)).toEqual([]);
		const second = tend.happened.filter((event): event is Started => event.kind === "started")[2]!;
		expect(second).toMatchObject({ checkout: started(tend)[0]!.checkout });
		expect(second.goal).toContain("You are the second pass.");
		expect(second.goal).toContain("it asked: `bun test db` fails on a test the guidance did not name; go on?");
		expect(tend.store().read().memories.get(3260)?.sessions.fix?.id).toBe("sess-1");
	});

	test("only a person sends a pick to the cheaper model", async () => {
		const tend = await asked();
		await expect(tend.press.choose(3260, 0, "agent")).rejects.toThrow("Only a person sends a pick to a cheaper model");
		expect(started(tend)).toHaveLength(1);
	});
});

test("explain with only a PR lists opening moves without starting work or changing the switches", async () => {
	const tend = await standing({ prs: [red(3675, { remembered: { selfReviewedAtHead: true } })] });
	const before = tend.seen();
	const fix = tend.explain(3675).lanes.fix;
	expect(fix.wouldOpen.map((entry) => entry.moves)).toEqual([["Fixing on"], ["Press Fix"]]);
	expect(fix.outstanding.map(idOf)).toEqual([`ci:${headOf(3675)}`]);
	expect(tend.seen()).toEqual(before);
	await tend.tick();
	expect(started(tend)).toEqual([]);
});

describe("a PR of mine an outside reviewer approved", () => {
	const APPROVAL = { id: "PRR_alpha", head: headOf(3900), by: "reviewer-alpha", state: "APPROVED" as const, body: "LGTM. Later, cover the retry edge in the client." };
	const approved = (over: Partial<WorldPull> = {}) => reviewed(mine(3900, { isApproved: true, recordedReviews: [APPROVAL], ...over }));
	const ticketsFiled = (tend: Tend) => tend.happened.filter((event) => event.kind === "ticketFiled");
	const lastAsked = (tend: Tend) => [...started(tend), ...spoken(tend)].map((event) => (event.kind === "started" ? event.goal : event.words)).at(-1)!;
	const quickWin = { title: "Cover the retry edge in the client", notes: "reviewer-alpha: cover the retry edge; client/retry.ts; a test that retries once and stops.", isQuickWin: true };
	const redesign = { title: "Rethink the retry policy", notes: "reviewer-alpha wants a broader retry redesign; scope unclear.", isQuickWin: false };
	const triaged = async (followups: (typeof quickWin)[]) => {
		const tend = await standing({ prs: [approved()] });
		await tend.tick();
		await tend.reports.followups("sess-1", { pr: 3900, followups });
		tend.worker("sess-1", "resting");
		await tend.tick();
		return tend;
	};

	test("an approved PR with no fix-now findings starts no fix lane: the bot's review comments at its head go to follow-ups, and Fixing on starts only the follow-ups read", async () => {
		const comments = { id: "PRR_bot", head: headOf(3900), by: "coderabbitai", state: "COMMENTED" as const, body: "Nitpick: rename this helper.", isBot: true };
		const tend = await standing({ prs: [approved({ recordedReviews: [APPROVAL, comments] })], switches: { fixing: "on" } });
		await tend.tick();
		expect(tend.explain(3900).lanes.fix.outstanding).toEqual([]);
		expect(started(tend).map((event) => event.goal)).toEqual([expect.stringContaining("was approved. Answer one question")]);
	});

	test("a followups worker with nothing to file files nothing: the lane closes as handled at the head, nothing gave up, and no second worker starts", async () => {
		const tend = await standing({ prs: [approved()] });
		await tend.tick();
		expect(started(tend)[0]!.goal).toContain("kind `nothing` with `reason`");
		await tend.reports.filed("sess-1", { kind: "nothing", reason: "the approval asks for nothing beyond the PR" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		const memory = tend.store().read().memories.get(3900)!;
		expect(memory.handled.followups).toBe(headOf(3900));
		expect(memory.failures).toEqual({});
		expect(started(tend)).toHaveLength(1);
		expect(ticketsFiled(tend)).toEqual([]);
	});

	test("a worker is asked only what follow-ups the approval asks for: it reads the approval and changes nothing, and the row says so", async () => {
		const tend = await standing({ prs: [approved({ ci: "running" })] });
		await tend.tick();
		const [reader] = started(tend);
		expect(reader).toMatchObject({ pr: 3900 });
		expect(reader!.goal).toContain("PR #3900 (brian/the-3900 → main) was approved");
		expect(reader!.goal).toContain(JSON.stringify(APPROVAL.body));
		expect(reader!.goal).toContain("kind `followups`");
		for (const deed of ["actions.backlog.collaborate", "Fix PR #3900", "--force-with-lease"]) expect(reader!.goal).not.toContain(deed);
		expect(row(tend, 3900)).toMatchObject({ plate: "working", headline: "reading the approvals for follow-ups", press: "Stop" });
	});

	const afterHead = Date.parse(NOW) - 60_000;
	const feedback = { comments: [{ id: "rabbit", at: afterHead, by: "coderabbitai", isBot: true, words: "The retry never backs off." }], threads: [{ by: "reviewer-alpha", in: "COMMENTED" as const }] };
	const fixIds = (tend: Tend) => {
		const { assigned, outstanding } = tend.explain(3900).lanes.fix;
		return [...assigned, ...outstanding].map(idOf);
	};

	test("while CI still runs on the approved head, its comments and threads start no fixer: the follow-ups worker reads them", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [approved({ ci: "running", ...feedback })] });
		await tend.tick();
		expect(fixIds(tend)).toEqual([]);
		expect(started(tend)).toHaveLength(1);
		expect(started(tend)[0]!.goal).toContain("kind `followups`");
	});

	test("an approved head whose CI fails owes the CI fix alone, and the fixer is not asked about the comments", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [approved({ ci: "failing", failingChecks: ["unit"], ...feedback })] });
		await tend.tick();
		expect(fixIds(tend)).toEqual([`ci:${headOf(3900)}`]);
		const fixer = started(tend).find((event) => event.goal.includes("CI is failing"));
		expect(fixer).toBeDefined();
		expect(fixer!.goal).not.toContain("@coderabbitai");
		expect(fixer!.goal).not.toContain("review threads await");
	});

	test("an approved head with changes requested at it still owes the change", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [approved({ changeRequestsAtHead: [{ id: "beta-change", by: "reviewer-beta" }] })] });
		await tend.tick();
		expect(fixIds(tend)).toEqual(["change:beta-change"]);
	});

	test("a PR nobody approved owes its comments and threads a fix", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [reviewed(mine(3900, { ci: "running", ...feedback }))] });
		await tend.tick();
		expect(fixIds(tend)).toEqual(["comment:rabbit", expect.stringMatching(/^thread:/)]);
	});

	test("a PR ready to land still stands with Merge while its approvals are read", async () => {
		const tend = await standing({ prs: [approved()] });
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		expect(row(tend, 3900)).toMatchObject({ plate: "ready" });
	});

	test("the station files each follow-up in Backlog: a quick win is built at once, anything else waits for Brian's spec conversation; the approval is read once", async () => {
		const tend = await triaged([quickWin, redesign]);
		const filed = ticketsFiled(tend);
		expect(filed.map((event) => event.input)).toEqual([
			{ title: quickWin.title, notes: expect.stringContaining(quickWin.notes), repository: "monorepo", placement: { kind: "backlog-default" }, flow: { kind: "build" }, filedAs: { kind: "followup", fromPr: 3900, generation: 1 } },
			{ title: redesign.title, notes: expect.stringContaining(redesign.notes), repository: "monorepo", placement: { kind: "backlog-default" }, flow: { kind: "file" }, filedAs: { kind: "followup", fromPr: 3900, generation: 1 } },
		]);
		expect(filed[0]!.input).toMatchObject({ notes: expect.stringContaining("@reviewer-alpha approved") });
		for (const event of filed) tend.backlogAnswers(event.id, { state: "settled" });
		await tend.tick();
		await tend.tick();
		expect(tend.ticketRequests()).toEqual([]);
		expect(started(tend)).toHaveLength(1);
		expect(ticketsFiled(tend)).toHaveLength(2);
	});

	test("a quick win from a PR built for a follow-up is not built at once: it waits for Brian's spec, counted one generation further, and the row says why while the PR stands", async () => {
		const followupTicket = { kind: "ticket" as const, id: "THE-1234", key: "THE-1234", title: "[Follow-up from THE-1000] Retry edge", isDone: false, url: "", repository: "monorepo", filedAs: { kind: "followup" as const, fromPr: 3800, generation: 1 } };
		const backlog = { source: "backlog", publishedAt: 0, items: [followupTicket], index: { prefixes: ["THE"], projects: [], tickets: [] } };
		const tend = await standing({ backlog, prs: [approved({ branch: "brian/the-1234-retry-edge" })] });
		await tend.tick();
		await tend.reports.followups("sess-1", { pr: 3900, followups: [quickWin] });
		tend.worker("sess-1", "resting");
		await tend.tick();
		const [filed] = ticketsFiled(tend);
		expect(filed!.input).toMatchObject({ flow: { kind: "file" }, filedAs: { kind: "followup", fromPr: 3900, generation: 2 }, notes: expect.stringContaining("follow-up of a follow-up (from #3900): waits for Brian's spec, not auto-built") });
		tend.backlogAnswers(filed!.id, { state: "settled" });
		await tend.tick();
		await tend.tick();
		expect(tend.rows().find((each) => each.number === 3900)!.followupsForSpec).toEqual([`“[Follow-up from THE-1234] ${quickWin.title}” waits for Brian's spec: this PR was itself built from a follow-up, so its follow-ups are not built at once`]);
	});

	test("a PR with no follow-up behind it files its quick win to be built at once, as the first generation, and the row names no follow-up for Brian's spec", async () => {
		const tend = await triaged([quickWin]);
		expect(ticketsFiled(tend)[0]!.input).toMatchObject({ flow: { kind: "build" }, filedAs: { kind: "followup", fromPr: 3900, generation: 1 } });
		expect(tend.rows().find((each) => each.number === 3900)!.followupsForSpec).toEqual([]);
	});

	test("a follow-up of a PR wearing a ticket is titled from it and related to it; one of a PR wearing none keeps its title", async () => {
		const backlog = { source: "backlog", publishedAt: 0, items: [], index: { prefixes: ["THE"], projects: [], tickets: [] } };
		const fileFrom = async (branch: string) => {
			const tend = await standing({ backlog, prs: [approved({ branch })] });
			await tend.tick();
			await tend.reports.followups("sess-1", { pr: 3900, followups: [{ ...quickWin, title: "Add X" }] });
			tend.worker("sess-1", "resting");
			await tend.tick();
			return ticketsFiled(tend).map((event) => event.input)
		};
		const [ticketed] = await fileFrom("brian/the-1234-retry-edge");
		expect(ticketed).toMatchObject({ title: "[Follow-up from THE-1234] Add X", relatedTo: "THE-1234", notes: expect.stringContaining("@reviewer-alpha approved") });
		const [bare] = await fileFrom("retry-edge");
		expect(bare!.title).toBe("Add X");
		expect(bare).not.toHaveProperty("relatedTo");
	});

	test("an approval that asks for nothing more files nothing, and a later approval by someone else is read on its own", async () => {
		const tend = await triaged([]);
		expect(ticketsFiled(tend)).toEqual([]);
		const later = { id: "PRR_beta", head: headOf(3900), by: "reviewer-beta", state: "APPROVED" as const, body: "Also add a metric for rejected retries." };
		tend.github(3900, { recordedReviews: [APPROVAL, later] });
		await tend.tick();
		const asked = lastAsked(tend);
		expect(asked).toContain(later.body);
		expect(asked).not.toContain(APPROVAL.body);
	});

	test("Backlog refusing a follow-up puts the PR under Needs you with the refusal and Retry; Retry files it again", async () => {
		const tend = await triaged([quickWin]);
		const [first] = ticketsFiled(tend);
		tend.backlogAnswers(first!.id, { state: "refused", refusal: "Backlog is not loaded here." });
		await tend.tick();
		await tend.tick();
		expect(row(tend, 3900)).toMatchObject({ plate: "needsYou", press: "Retry", headline: "follow-up ticket refused · Backlog is not loaded here.", tone: "bad" });
		await tend.press.refile(3900);
		const [, again] = ticketsFiled(tend);
		expect(again!.id).not.toBe(first!.id);
		expect(again!.input).toEqual(first!.input);
		tend.backlogAnswers(again!.id, { state: "settled" });
		await tend.tick();
		await tend.tick();
		expect(row(tend, 3900).headline).not.toContain("refused");
		expect(tend.ticketRequests()).toEqual([]);
	});

	const gaveUpReading = async (over: Partial<WorldPull> = {}) => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [approved({ ci: "running", ...over })] });
		await tend.tick();
		for (let attempt = 1; attempt <= 4; attempt += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		await tend.tick();
		return tend;
	};

	test("a follow-ups reader that gives up offers Retry for itself, and holds none of the PR's own work", async () => {
		const tend = await gaveUpReading();
		expect(row(tend, 3900)).toMatchObject({ plate: "needsYou", press: "Retry", headline: "station trouble · failed 4 times at this head · the program exited · with the lead" });
		tend.github(3900, { ci: "failing", failingChecks: ["unit"] });
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(spoken(tend).filter((event) => event.session === "sess-1").at(-1)!.words).toContain("Fix PR #3900");
	});

	test("a fixer that gave up holds the reader too: nothing more starts at that head, and the row offers Fix", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [approved({ ci: "failing", failingChecks: ["unit"] })] });
		await tend.tick();
		const fixer = started(tend)[0]!;
		expect(fixer.goal).toContain("Fix PR #3900");
		for (let attempt = 1; attempt <= 4; attempt += 1) {
			tend.worker(fixer.session, "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		await tend.tick();
		expect(started(tend).filter((event) => event.goal.includes("was approved"))).toEqual([]);
		expect(row(tend, 3900)).toMatchObject({ plate: "needsYou", press: "Fix", headline: "station trouble · failed 4 times at this head · the program exited · with the lead" });
	});

	test("Retry after the reader gave up reads the approvals again", async () => {
		const tend = await gaveUpReading();
		await tend.press.followups(3900);
		await tend.tick();
		const asked = lastAsked(tend);
		expect(asked).toContain(APPROVAL.body);
	});

	test("asking again once the approvals were read starts a reader for every standing approval", async () => {
		const tend = await triaged([]);
		await tend.press.followups(3900);
		await tend.tick();
		const asked = lastAsked(tend);
		expect(asked).toContain("was approved");
		expect(asked).toContain(APPROVAL.body);
		expect(row(tend, 3900).headline).not.toContain("Pending");
	});

	test("a ticket still names who approved when the approval was overruled while it was read", async () => {
		const tend = await standing({ prs: [approved()] });
		await tend.tick();
		tend.github(3900, { recordedReviews: [APPROVAL, { id: "PRR_change", head: headOf(3900), by: "reviewer-alpha", state: "CHANGES_REQUESTED" as const, body: "On second look, no." }] });
		await tend.reports.followups("sess-1", { pr: 3900, followups: [quickWin] });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(ticketsFiled(tend)[0]!.input).toMatchObject({ notes: expect.stringContaining("@reviewer-alpha approved") });
	});

	test("a bot's approval, or one the reviewer has since overruled with a change request, asks no one to read it", async () => {
		const bot = { ...APPROVAL, id: "PRR_bot", by: "coderabbitai", isBot: true };
		const overruled = { id: "PRR_change", head: headOf(3900), by: "reviewer-alpha", state: "CHANGES_REQUESTED" as const, body: "On second look, no." };
		const tend = await standing({ prs: [approved({ recordedReviews: [bot, APPROVAL, overruled] })] });
		await tend.tick();
		expect(started(tend).filter((event) => event.goal.includes("was approved"))).toEqual([]);
	});
});

describe("a PR whose manual fix is bound", () => {
	test("is not self-reviewed while the fix is on it, and the other PRs go on", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [mine(3044), mine(3045)] });
		await tend.press.fix(3044, "Brian approved restoring #3044");
		await tend.tick();
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([3044, 3045]);
		expect(tend.warnings()).toEqual([]);
	});

	test("is self-reviewed once its fix's worker has been dead past the stall and the fix is let go", async () => {
		const tend = await standing({ switches: { fixing: "off" }, prs: [mine(3044)] });
		await tend.press.fix(3044, "Brian approved restoring #3044");
		await tend.tick();
		await tend.rebootRemembering(3044, (memory) => ({ ...memory, pressed: false, pressedFor: null, asked: false, sessions: { fix: { ...memory.sessions.fix!, running: false } } }));
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		tend.wait(25);
		await tend.tick();
		expect(row(tend, 3044).refusal).toBe("#3044's fix worker died; its work was let go.");
		await tend.tick();
		expect(started(tend).map((event) => event.pr)).toEqual([3044, 3044]);
		expect(started(tend)[1]!.goal).not.toContain("Fix PR");
	});

	test("errors saved before card refusals moved to the roster, and a dead worker's once its lane holds nothing, show no red line after a reload", async () => {
		const tend = await standing({ prs: [mine(3605), mine(3837), mine(3900)] });
		await tend.tick();
		await tend.rebootRemembering(3605, (memory) => ({ ...memory, actionError: "Could not draw the worker card of sess-gone: The station \"prs\" was reloaded; this handle belongs to a retired activation." }));
		await tend.rebootRemembering(3837, (memory) => ({ ...memory, actionError: "#3837's fix worker died; its work was let go." }));
		await tend.rebootRemembering(3900, (memory) => ({ ...memory, actionError: "The rebase was pushed, but the PR was not marked ready." }));
		await tend.tick();
		expect([3605, 3837, 3900].map((number) => row(tend, number).refusal)).toEqual([null, null, "The rebase was pushed, but the PR was not marked ready."]);
	});
});

describe("station trouble the station recovers from or hands on", () => {
	const asked = (number: number): WorldPull => ({ number, ci: "green", requestedReviewers: [ME] });

	test("a review lane that gave up before trouble was kept is handed to the Fixers lead by the first pass after the install", async () => {
		const tend = await standing({ prs: [asked(7)] });
		await tend.rebootRemembering(7, (memory) => ({ ...memory, failures: { review: { at: headOf(7), count: 4, why: "the program exited", retryable: true, by: "worker", limitsKnown: true } }, troubles: [] }));
		await tend.tick();
		expect(tend.leadMails().map(({ body }) => body.split("\n")[0])).toEqual([`Station trouble on #7 at ${headOf(7).slice(0, 8)} (PR 7, review lane): its worker gave up.`]);
		expect(row(tend, 7).headline).toBe("station trouble · failed 4 times at this head · the program exited · with the lead");
	});

	test("a report the station could not take, whose trouble was lost across a restart, is handed on again as the station's, not as a worker that gave up", async () => {
		const tend = await standing({ prs: [asked(7)] });
		await tend.rebootRemembering(7, (memory) => ({ ...memory, failures: { review: { at: headOf(7), count: 1, why: "The worker's report cannot file pushed from the review assignment.", retryable: false, by: "station", limitsKnown: true } }, troubles: [] }));
		await tend.tick();
		expect(tend.leadMails().map(({ body }) => body.split("\n")[0])).toEqual([`Station trouble on #7 at ${headOf(7).slice(0, 8)} (PR 7, review lane): the station could not take its worker's report.`]);
	});

	test("a pass that hangs is let go once it is past the deadline: the next pass runs whole, and the Fixers lead hears of the hung one", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		const reached = Promise.withResolvers<void>();
		tend.whileGitHubAnswers(async () => {
			reached.resolve();
			await new Promise<void>(() => {});
		});
		void tend.tick();
		await reached.promise;
		tend.wait(11);
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 7 }]);
		expect(tend.leadMails().map(({ body }) => body.split("\n")[0])).toEqual(["Station trouble on the Fixers station: a pass of the station hung."]);
	});

	test("a reviewer whose report the station cannot take gives up as station trouble: no public withdrawal, the Fixers lead hears of it", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		const assignmentId = tend.store().read().engine.assignments.at(-1)!.id;
		tend.reports.unadmitted("sess-1", { kind: "pushed", head: PUSHED, summary: "done", why: "pushed from the review", assignmentId });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(commented(tend).filter((event) => event.body.includes("the claim is withdrawn"))).toEqual([]);
		expect(tend.leadMails().map(({ body }) => body.split("\n").slice(0, 2))).toEqual([[
			`Station trouble on #7 at ${headOf(7).slice(0, 8)} (PR 7, review lane): the station could not take its worker's report.`,
			"What failed: The worker's report cannot file pushed from the review assignment. Ask for a report matching this assignment.",
		]]);
		expect(row(tend, 7).plate).not.toBe("needsYou");
	});
});

describe("a fixer that went to Workers", () => {
	const landedThenMoved = async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(9, { remembered: { selfReviewedAtHead: true } })] });
		await tend.tick();
		expect(started(tend)).toMatchObject([{ pr: 9, session: "sess-1" }]);
		await tend.reports.fix("sess-1", { pr: 9, verdict: "fixed", pushed: PUSHED, head: PUSHED, why: "one-line fix" });
		tend.worker("sess-1", "resting");
		tend.github(9, { head: PUSHED, lastCommitBy: ME, ci: "running" });
		await tend.tick();
		expect(row(tend, 9)).toMatchObject({ plate: "landed", headline: "Pushed, waiting on review · one-line fix" });
		await tend.press.toWorkers(9);
		await tend.press.switch("fixing", "off");
		tend.github(9, { hasConflicts: true });
		await tend.tick();
		return tend;
	};

	test("leaves no Pushing behind: the row never says the fixer was told once no fixer is held", async () => {
		const tend = await landedThenMoved();
		expect(row(tend, 9).headline).not.toContain("Pushing");
		expect((await tend.store().read().memories.get(9))?.released ?? null).toBeNull();
	});

	const withStoppedSelfReview = async () => {
		const tend = await landedThenMoved();
		await tend.press.review(9);
		await tend.tick();
		await tend.reports.review("sess-3", { pr: 9, event: "REQUEST_CHANGES", hold: true, findings: ["the parser needs its guard"], why: "one finding" });
		tend.worker("sess-3", "resting");
		await tend.tick();
		return tend;
	};

	test("an agent's Fix on the conflicting draft its fixer left, with only a stopped self-review held, starts a rebase-only pass, never Pushing", async () => {
		const tend = await withStoppedSelfReview();
		expect(await tend.press.fix(9, "rebase onto main", "agent")).toMatchObject({ pr: 9, status: "pending", says: "the fix lane starts on its next pass", rebaseOnly: expect.stringContaining("Only a rebase runs on #9") });
		await tend.tick();
		const fixes = started(tend).filter((event) => event.goal.includes("Fix PR #9"));
		expect(fixes).toHaveLength(2);
		expect(fixes[1]!.goal).toContain("a rebase-only pass on a draft");
		expect(row(tend, 9).headline).not.toContain("Pushing");
	});

	test("Brian's Fix on that draft asks for it, and a fixer starts", async () => {
		const tend = await withStoppedSelfReview();
		expect(await tend.press.fix(9, "rebase onto main")).toEqual({ pr: 9, status: "pending", says: "the fix lane starts on its next pass" });
		await tend.tick();
		expect(started(tend).at(-1)).toMatchObject({ pr: 9, session: "sess-4", goal: expect.stringContaining("Fix PR #9") });
		expect(row(tend, 9).headline).not.toContain("Pushing");
	});

	test("a Fix pressed while a worker runs or a press waits is refused with the reason, and the caller is never told it took", async () => {
		const tend = await landedThenMoved();
		await tend.press.review(9);
		await tend.tick();
		await expect(tend.press.fix(9, "rebase onto main", "agent")).rejects.toThrow("#9 already has a worker running.");
		await tend.press.stop(9);
		tend.worker("sess-3", "resting");
		await tend.tick();
		expect(await tend.press.fix(9, "rebase onto main")).toEqual({ pr: 9, status: "pending", says: "the fix lane starts on its next pass" });
		await expect(tend.press.fix(9, "rebase onto main", "agent")).rejects.toThrow("A fix press is already pending on #9.");
	});
});

describe("a self-review that reports failed while the Safety checker is down (R-729)", () => {
	const OUT_OF_BUDGET = "Script failed\nWall time 5.5 seconds\nOutput:\nScript error:\nError: PERMISSION_CHECKER_UNAVAILABLE\nCall: bash rg filter\nDiagnostics: 422 budget_exceeded";
	const failedOnOutage = async (tend: Tend) => {
		await tend.tick();
		tend.checkerUnavailableFor("sess-1", OUT_OF_BUDGET);
		await tend.reports.filed("sess-1", { pr: 9, kind: "failed", reason: "Safety checker is out of budget" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
	};
	const briefs = (tend: Tend) => [...spoken(tend).map((event) => event.words), ...started(tend).slice(1).map((event) => String(event.goal))];

	test("is briefed to nobody while the head stays and the checker is down", async () => {
		const tend = await standing({ prs: [mine(9)] });
		await failedOnOutage(tend);
		for (let pass = 0; pass < 4; pass += 1) {
			tend.wait(5);
			await tend.tick();
		}
		expect(briefs(tend)).toEqual([]);
		expect(tend.leadMails().map((mail) => mail.body.split("\n")[0])).toEqual([`Station trouble on #9 at ${headOf(9).slice(0, 8)} (PR 9, self-review lane): waiting for the Safety checker; it retries when it answers.`]);
	});

	test("is briefed once when the checker answers again", async () => {
		const tend = await standing({ prs: [mine(9)] });
		await failedOnOutage(tend);
		tend.wait(5);
		tend.checkerBack();
		await tend.tick();
		await tend.tick();
		await tend.tick();
		expect(briefs(tend)).toHaveLength(1);
		expect(briefs(tend)[0]!.startsWith("What changed: the Safety checker may be answering again.")).toBe(true);
	});

	test("a new head briefs it again", async () => {
		const tend = await standing({ prs: [mine(9)] });
		await failedOnOutage(tend);
		tend.github(9, { head: PUSHED });
		await tend.tick();
		await tend.tick();
		expect(briefs(tend)).toHaveLength(1);
		expect(briefs(tend)[0]!.startsWith("What changed: the work moved on while it was waiting for the Safety checker")).toBe(true);
	});
});
