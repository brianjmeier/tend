import { afterEach, describe, expect, test } from "bun:test";

import { COMMITS_ONLY_REF } from "../commits-only";
import { wordsVerdict } from "../reviewer-requests";
import { secondPassBrief } from "./second-pass";
import { isSecondPassOwed } from "./rules";
import { tendOf, PREPARED_HEAD, type Tend } from "./testing/tend";
import { headOf, ME, type Happened, type WorldPull } from "./testing/world";
import { factsOf } from "./testing/board";
import { EMPTY_MEMORY, NO_CLIMB } from "./memory"
import { NO_BOT_ROUNDS } from "./testing/world";
import { NO_KEPT_BOT_ROUNDS } from "./bot-rounds";

const TAKEN_OVER = "c".repeat(40);
const stands: Tend[] = [];
afterEach(() => { for (const tend of stands.splice(0)) tend.dispose(); });
const standing = async (prs: WorldPull[]): Promise<Tend> => {
	const tend = await tendOf({ switches: { fixing: "on" }, prs });
	stands.push(tend);
	return tend;
};
const red = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "failing", failingChecks: ["unit"], remembered: { selfReviewedAtHead: true }, ...over });
const started = (tend: Tend) => tend.happened.filter((event) => event.kind === "started");
type Spoken = Extract<Happened, { kind: "spoken" }>;
const spoken = (tend: Tend) => tend.happened.filter((event): event is Spoken => event.kind === "spoken");
const spokenTo = (tend: Tend, session: string) => spoken(tend).filter((event) => event.session === session);
const pushed = (tend: Tend) => tend.happened.filter((event) => event.kind === "gitPushed");
const row = (tend: Tend, number: number) => tend.seen().find((each) => each.number === number)!;

const committedThenPassed = async (pr: WorldPull = red(1)) => {
	const tend = await standing([pr]);
	await tend.tick();
	await tend.reports.committed("sess-1", { pr: pr.number });
	tend.worker("sess-1", "resting");
	await tend.tick();
	await tend.tick();
	return tend;
};

describe("the first line commits; a fresh second pass reads it in the same clone; the station pushes", () => {
	test("committed starts one fresh session in the first line's checkout, with no model override, wearing commits-only", async () => {
		const tend = await committedThenPassed();
		const [first, second] = started(tend);
		expect(second).toMatchObject({ pr: 1, checkout: first!.checkout });
		expect(second!.session).not.toBe(first!.session);
		expect(second).not.toHaveProperty("model");
		expect(second!.goal).toContain("You are the second pass.");
		expect(second!.goal).toContain(`The first line committed ${PREPARED_HEAD.slice(0, 7)}`);
		expect(tend.spawnedRefs(second!.session)).toContainEqual({ kind: COMMITS_ONLY_REF, id: "1" });
		expect(row(tend, 1)).toMatchObject({ plate: "working", headline: "second pass" });
	});

	test("filed land:true, the station pushes exactly that commit once, credits the fix, and starts no further second pass", async () => {
		const tend = await committedThenPassed();
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(pushed(tend)).toEqual([expect.objectContaining({ local: PREPARED_HEAD, remoteHead: headOf(1), rebases: false })]);
		tend.github(1, { ci: "running", failingChecks: [] });
		await tend.tick();
		await tend.tick();
		expect(pushed(tend)).toHaveLength(1);
		expect(started(tend)).toHaveLength(2);
		expect(tend.store().read().memories.get(1)?.landing).toMatchObject({ by: "fix", land: true, stamp: PREPARED_HEAD });
	});

	test("no back and forth: after the second pass files, the first line has heard nothing", async () => {
		const tend = await committedThenPassed();
		const before = spokenTo(tend, "sess-1").length;
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.tick();
		expect(spokenTo(tend, "sess-1")).toHaveLength(before);
	});

	test("a takeover's own commit is what the station pushes", async () => {
		const tend = await committedThenPassed();
		await tend.reports.secondPass("sess-2", { pr: 1, head: TAKEN_OVER, land: true, summary: "the first line's guard was wrong; replaced it" });
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(pushed(tend)).toEqual([expect.objectContaining({ local: TAKEN_OVER })]);
	});

	test("escalate starts the same lane in the same checkout, its brief carrying what was tried, and the first line gets nothing more", async () => {
		const tend = await standing([red(1)]);
		await tend.tick();
		await tend.reports.escalate("sess-1", { pr: 1, tried: "rebased onto main twice", why: "the migration order is a design call" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		const [first, second] = started(tend);
		expect(second).toMatchObject({ checkout: first!.checkout });
		expect(second!.goal).toContain("What it tried: rebased onto main twice");
		expect(second!.goal).toContain("Why it stopped: the migration order is a design call");
		expect(spokenTo(tend, "sess-1")).toEqual([]);
	});

	test("land:false holds at Fix ready, and Brian's Push pushes that commit", async () => {
		const tend = await committedThenPassed();
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.tick();
		expect(pushed(tend)).toEqual([]);
		expect(row(tend, 1)).toMatchObject({ plate: "needsYou", press: "Push", headline: "Fix ready · held: touches the deadline migration" });
		await tend.press.push(1);
		expect(pushed(tend)).toEqual([expect.objectContaining({ local: PREPARED_HEAD })]);
	});

	test("an ADR holds even when the second pass lands it; a lead's Push is refused and Brian's pushes", async () => {
		const tend = await committedThenPassed(red(1, { isAdr: true }));
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.tick();
		expect(pushed(tend)).toEqual([]);
		expect(row(tend, 1)).toMatchObject({ plate: "needsYou", press: "Push" });
		await expect(tend.press.push(1, "agent")).rejects.toThrow("Only a person can approve pushing");
		await tend.press.push(1);
		expect(pushed(tend)).toEqual([expect.objectContaining({ local: PREPARED_HEAD })]);
	});

	test("the head moved before the push: nothing is pushed, the same second pass is told once, and its new head pushes", async () => {
		const tend = await committedThenPassed();
		const moved = "b".repeat(40);
		tend.github(1, { head: moved });
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(pushed(tend)).toEqual([]);
		expect(spokenTo(tend, "sess-2").filter((event) => event.words.includes("could not push what you filed"))).toHaveLength(1);
		expect(started(tend)).toHaveLength(2);
		await tend.reports.secondPass("sess-2", { pr: 1, head: TAKEN_OVER, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(pushed(tend)).toEqual([expect.objectContaining({ local: TAKEN_OVER, remoteHead: moved })]);
		expect(spokenTo(tend, "sess-2").filter((event) => event.words.includes("could not push what you filed"))).toHaveLength(1);
	});

	test("a bot-only round counts once, however its fix is passed", async () => {
		const codex = { id: "f1", lastId: "f1-c", by: "chatgpt-codex-connector", isBot: true, severity: "P2" as const, path: "src/guard.ts", line: 12, words: "Guard f1" };
		const tend = await standing([{ number: 1, author: ME, ci: "green", reviewBot: "reviewedHead", threads: [codex] }]);
		await tend.tick();
		await tend.reports.committed("sess-1", { pr: 1 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.tick();
		expect(tend.store().read().subjects.find((pr) => pr.gh.number === 1)?.botRounds.count).toBe(1);
	});

	test("a crash after the push and before its credit: the next tick credits it, and nothing is pushed twice", async () => {
		const tend = await committedThenPassed();
		tend.fileReportFailsOnce("the daemon stopped");
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick().catch(() => {});
		await tend.reboot();
		await tend.tick();
		await tend.tick();
		expect(pushed(tend)).toHaveLength(1);
		expect(tend.store().read().memories.get(1)?.landing).toMatchObject({ by: "fix", land: true, stamp: PREPARED_HEAD });
		expect(spokenTo(tend, "sess-2").filter((event) => event.words.includes("could not push"))).toEqual([]);
	});

	test("a later fix round at a new head wakes the first line, never the second pass", async () => {
		const tend = await committedThenPassed();
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.tick();
		tend.github(1, { ci: "failing", failingChecks: ["e2e"] });
		await tend.tick();
		await tend.tick();
		const woken = spoken(tend).filter((event) => event.words.includes("Fix PR #1"));
		expect(woken.map((event) => event.session)).toEqual(["sess-1"]);
		expect(started(tend)).toHaveLength(2);
	});

	test("a second pass that keeps dying gives up on the fix, mails the lead once, pushes nothing; Fix presses a new second pass, not a new first-line round", async () => {
		const tend = await committedThenPassed();
		for (let attempt = 1; attempt <= 4; attempt += 1) {
			tend.worker("sess-2", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		await tend.tick();
		expect(pushed(tend)).toEqual([]);
		expect(row(tend, 1)).toMatchObject({ plate: "needsYou", press: "Fix", tone: "bad" });
		expect(tend.leadMails()).toHaveLength(1);
		const firstLineBriefs = spokenTo(tend, "sess-1").length;
		tend.wait(1);
		await tend.press.fix(1);
		await tend.tick();
		expect(started(tend).map((event) => event.goal.includes("You are the second pass."))).toEqual([false, true, true]);
		expect(spokenTo(tend, "sess-1")).toHaveLength(firstLineBriefs);
	});

	test("an agent's Fix with Brian's words on a PR owing a second pass keeps his quote, and the new second pass hears the words", async () => {
		const tend = await committedThenPassed();
		for (let attempt = 1; attempt <= 4; attempt += 1) {
			tend.worker("sess-2", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		await tend.tick();
		tend.wait(1);
		const WORDS = "keep the guard, only fix the failing unit test";
		const QUOTE = "fix the unit test on 1 but keep the guard";
		await tend.press.fix(1, WORDS, "agent", wordsVerdict("sandy-bear", QUOTE));
		await tend.tick();
		expect(tend.store().read().memories.get(1)!.instruction).toMatchObject({ by: "agent", brian: { quote: QUOTE, to: "sandy-bear" }, text: WORDS });
		const all = started(tend);
		const latest = all[all.length - 1]!;
		expect(latest.goal).toContain("You are the second pass.");
		expect(spokenTo(tend, latest.session).map((event) => event.words)).toContain(WORDS);
	});

	test("a second pass shows the words its round was pressed with, with Brian's quote", () => {
		const pull = { number: 1, author: ME };
		const instruction = { by: "agent" as const, callsign: "amber-otter", sessionId: "sess-a", brian: { quote: "keep the guard", to: "sandy-bear" }, text: "only fix the unit test" };
		const brief = secondPassBrief({ gh: factsOf(pull, { prs: [pull] }), memory: EMPTY_MEMORY, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }, { handoff: { kind: "committed", head: "a".repeat(40), summary: "s" }, said: instruction });
		expect(brief).toContain("Brian, in words to sandy-bear: “keep the guard”");
		expect(brief).toContain("amber-otter says, for him: only fix the unit test");
	});

	test("no second-pass brief carries a session id, a lane name or a fallback", () => {
		const pull = { number: 1, author: ME };
		const brief = secondPassBrief({ gh: factsOf(pull, { prs: [pull] }), memory: EMPTY_MEMORY, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }, { handoff: { kind: "committed", head: "a".repeat(40), summary: "s" }, said: null });
		expect(brief).not.toMatch(/sess-|second-pass lane|\bif no\b|fallback/i);
		expect(brief).not.toMatch(/git push\b/);
	});
});

describe("the station puts commits-only on the first line and takes it off when the work leaves", () => {
	const COMMITS_ONLY = { kind: COMMITS_ONLY_REF, id: "1" };

	test("a new first-line spawn wears it, and woken for a later round it is the same session still wearing it", async () => {
		const tend = await standing([red(1)]);
		await tend.tick();
		expect(tend.spawnedRefs("sess-1")).toContainEqual(COMMITS_ONLY);
		await tend.reports.fix("sess-1", { pr: 1, verdict: "already-fixed", summary: "flaky" });
		tend.worker("sess-1", "resting");
		tend.github(1, { head: "d".repeat(40), ci: "failing", failingChecks: ["e2e"] });
		await tend.tick();
		await tend.tick();
		expect(started(tend).map((event) => event.session)).toEqual(["sess-1"]);
		expect(tend.wornRefs("sess-1")).toContainEqual(COMMITS_ONLY);
	});

	test("a self-review spawn does not wear it", async () => {
		const tend = await standing([{ number: 1, author: ME }]);
		await tend.tick();
		const [review] = started(tend);
		expect(review!.goal).toContain("self-review");
		expect(tend.spawnedRefs(review!.session)).not.toContainEqual(COMMITS_ONLY);
	});

	test("a Worker that hands its PR over is adopted wearing it", async () => {
		const tend = await standing([red(1, { isDraft: true })]);
		await tend.adopt(1, "author-1");
		expect(tend.wornRefs("author-1")).toContainEqual(COMMITS_ONLY);
	});

	test("sent to Workers, the first line takes it off before it moves", async () => {
		const tend = await standing([red(1)]);
		await tend.tick();
		await tend.press.toWorkers(1);
		expect(tend.wornRefs("sess-1")).toContainEqual(COMMITS_ONLY);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(tend.happened).toContainEqual({ kind: "movedToWorkers", session: "sess-1" });
		expect(tend.wornRefs("sess-1")).not.toContainEqual(COMMITS_ONLY);
	});
});

describe("the second pass's thread replies wait for the push", () => {
	const REPLIES = [
		{ threadId: "PRRT_bot", outcome: "fixed" as const, body: "the guard now covers the empty split.", resolve: true },
		{ threadId: "PRRT_alice", outcome: "no-change" as const, body: "the retry is bounded by the caller.", resolve: false },
	];
	const replied = (tend: Tend) => tend.happened.filter((event) => event.kind === "replied");

	test("nothing is posted when the second pass files; after the station pushes, one reply per thread, opened with its outcome and the pushed commit", async () => {
		const tend = await committedThenPassed();
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true, replies: REPLIES });
		expect(replied(tend)).toEqual([]);
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(pushed(tend)).toHaveLength(1);
		expect(replied(tend)).toEqual([{ kind: "replied", pr: 1, replies: [
			{ threadId: "PRRT_bot", body: `🌿 Fixed in ${PREPARED_HEAD.slice(0, 7)}: the guard now covers the empty split.`, resolve: true },
			{ threadId: "PRRT_alice", body: "🌿 No change: the retry is bounded by the caller.", resolve: false },
		] }]);
	});

	test("a held second pass posts nothing until Brian's Push, then posts its replies once", async () => {
		const tend = await committedThenPassed();
		tend.drawAsk("sess-2");
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: false, heldFor: ["bigger-than-ask"], replies: REPLIES });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.tick();
		expect(pushed(tend)).toEqual([]);
		expect(replied(tend)).toEqual([]);
		await tend.press.push(1);
		expect(pushed(tend)).toHaveLength(1);
		expect(replied(tend)).toHaveLength(1);
		expect(replied(tend)[0]).toMatchObject({ pr: 1, replies: [{ threadId: "PRRT_bot" }, { threadId: "PRRT_alice" }] });
		await tend.tick();
		expect(replied(tend)).toHaveLength(1);
	});
});

describe("the second pass carries the round it finishes", () => {
	const WORDS = "keep the guard, only fix the failing unit test";
	const QUOTE = "fix the unit test on 1 but keep the guard";
	const secondOf = (tend: Tend) => started(tend).find((event) => event.goal.startsWith("Second pass on PR"));
	const commitWith = async (tend: Tend) => {
		await tend.tick();
		await tend.reports.committed("sess-1", { pr: 1 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
	};

	test("an agent's words pressed with Fix reach the second pass's brief, with Brian's quote", async () => {
		const tend = await standing([red(1)]);
		await tend.press.fix(1, WORDS, "agent", wordsVerdict("sandy-bear", QUOTE));
		await commitWith(tend);
		expect(secondOf(tend)?.goal).toContain(`Brian, in words to sandy-bear: “${QUOTE}”`);
		expect(secondOf(tend)?.goal).toContain(`says, for him: ${WORDS}`);
	});

	test("a person's words pressed with Fix are said to the second pass", async () => {
		const tend = await standing([red(1)]);
		await tend.press.fix(1, WORDS, "user");
		await commitWith(tend);
		expect(spokenTo(tend, secondOf(tend)!.session).map((event) => event.words)).toContain(WORDS);
	});

	test("the second pass waits until the first line's turn has ended in the clone they share", async () => {
		const tend = await standing([red(1)]);
		await tend.tick();
		await tend.reports.committed("sess-1", { pr: 1 });
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(started(tend)).toHaveLength(2);
	});

	test("while the second pass is owed, a new failing check wakes no first-line round", async () => {
		const tend = await committedThenPassed();
		const before = spokenTo(tend, "sess-1").length;
		tend.github(1, { failingChecks: ["unit", "e2e"] });
		await tend.tick();
		await tend.tick();
		expect(spokenTo(tend, "sess-1")).toHaveLength(before);
		expect(started(tend)).toHaveLength(2);
	});

	test("a second pass waits while the PR's lease is with another session, and the station does not push past it", async () => {
		const tend = await tendOf({ switches: { fixing: "on" }, prs: [red(1, { branch: "brian/the-1" })] });
		stands.push(tend);
		await tend.tick();
		await tend.reports.committed("sess-1", { pr: 1 });
		tend.worker("sess-1", "resting");
		tend.leases.worker("sess-puffin", "windy-puffin", "brian/the-1");
		await tend.press.reassignLease(1, "sess-puffin");
		await tend.tick();
		await tend.tick();
		expect(started(tend)).toHaveLength(1);
	});

	test("a lease taken while the second pass reads holds its commit for Push instead of pushing it", async () => {
		const tend = await tendOf({ switches: { fixing: "on" }, prs: [red(1, { branch: "brian/the-1" })] });
		stands.push(tend);
		await tend.tick();
		await tend.reports.committed("sess-1", { pr: 1 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		const pass = started(tend).at(-1)!;
		tend.leases.worker("sess-puffin", "windy-puffin", "brian/the-1");
		await tend.press.reassignLease(1, "sess-puffin");
		await tend.reports.secondPass(pass.session, { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker(pass.session, "resting");
		await tend.tick();
		await tend.tick();
		expect(pushed(tend)).toEqual([]);
		expect(row(tend, 1)).toMatchObject({ press: "Push" });
	});

	test("a commit refused as not building on the unmoved head goes back to the second pass with the refusal, never station trouble", async () => {
		const tend = await committedThenPassed();
		tend.gitRefusesPushOnce("the prepared commit does not build on the branch's head");
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(pushed(tend)).toEqual([]);
		const told = spokenTo(tend, "sess-2").filter((event) => event.words.includes("could not push what you filed"));
		expect(told).toHaveLength(1);
		expect(told[0]!.words).toContain("does not build on the branch's head");
		expect(told[0]!.words).toContain(`head ${headOf(1).slice(0, 7)}`);
		expect(told[0]!.words).toContain("when it needs a rebase");
		expect(tend.store().read().memories.get(1)?.failures["second-pass"]).toBeUndefined();
		expect(started(tend)).toHaveLength(2);
	});

	test("a commit pushed as a rebase onto the base says so where the force-push shows", async () => {
		const tend = await committedThenPassed();
		tend.gitPushesAsRebase();
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(pushed(tend)).toEqual([expect.objectContaining({ local: PREPARED_HEAD, rebases: false })]);
		await tend.tick();
		expect(tend.store().read().memories.get(1)?.landing).toMatchObject({ stamp: PREPARED_HEAD, why: expect.stringContaining("pushed as a rebase onto main @ ") });
	});

	test("a git push that fails is station trouble: the second pass hears once that its commit is accepted, is not re-briefed, and the station pushes it later", async () => {
		const tend = await committedThenPassed();
		const heardBefore = spokenTo(tend, "sess-2").length;
		tend.gitPushFailsOnce("git push failed: fatal: could not read Username for 'https://github.com'");
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		const failed = tend.store().read().memories.get(1)!;
		expect(pushed(tend)).toEqual([]);
		expect(failed.failures["second-pass"]).toBeUndefined();
		expect(failed.troubles).toContainEqual(expect.objectContaining({ kind: "station", lane: "second-pass", why: expect.stringContaining("fatal: could not read Username") }));
		const heard = spokenTo(tend, "sess-2").slice(heardBefore);
		expect(heard).toHaveLength(1);
		expect(heard[0]!.words).toContain("accepted");
		expect(heard[0]!.words).toContain("the station will push it");
		await tend.tick();
		await tend.tick();
		await tend.tick();
		expect(pushed(tend)).toEqual([expect.objectContaining({ local: PREPARED_HEAD, remoteHead: headOf(1) })]);
		expect(spokenTo(tend, "sess-2").slice(heardBefore)).toHaveLength(1);
		expect(started(tend)).toHaveLength(2);
		const settled = tend.store().read().memories.get(1)!;
		expect(settled.troubles.filter((trouble) => trouble.kind === "station")).toEqual([]);
		expect(settled.landing).toMatchObject({ by: "fix", land: true, stamp: PREPARED_HEAD });
		expect(settled.failures["second-pass"]).toBeUndefined();
	});

	test("while the station owes a failed push, a press of Fix retries just the push", async () => {
		const tend = await committedThenPassed();
		tend.gitPushFailsOnce("git push failed: fatal: could not read Username for 'https://github.com'");
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.press.fix(1);
		expect(pushed(tend)).toEqual([expect.objectContaining({ local: PREPARED_HEAD })]);
		expect(started(tend)).toHaveLength(2);
	});

	test("a second pass that files nothing puts the clone back at the branch's head, so no later round builds on the rejected commit", async () => {
		const tend = await committedThenPassed();
		const [first] = started(tend);
		await tend.reports.filed("sess-2", { kind: "nothing", reason: "the first line's guard was wrong and nothing else is owed" });
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(tend.happened).toContainEqual({ kind: "folderReset", checkout: first!.checkout, branch: expect.any(String), head: headOf(1) });
		expect(pushed(tend)).toEqual([]);
	});

	test("an agent's Fix round mails it once, when the second pass pushes, with the second pass's summary", async () => {
		const tend = await standing([red(1)]);
		await tend.press.fix(1, WORDS, "agent", wordsVerdict("sandy-bear", QUOTE));
		await commitWith(tend);
		expect(tend.callerMails()).toEqual([]);
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true, summary: "kept the guard; fixed the unit test" });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.tick();
		expect(pushed(tend)).toHaveLength(1);
		const mails = tend.callerMails();
		expect(mails).toHaveLength(1);
		expect(mails[0]!.body).toContain("kept the guard; fixed the unit test");
	});

	test("an agent's Fix round mails it when the second pass asks a question", async () => {
		const tend = await standing([red(1)]);
		await tend.press.fix(1, WORDS, "agent", wordsVerdict("sandy-bear", QUOTE));
		await commitWith(tend);
		tend.drawAsk("sess-2");
		await tend.reports.question("sess-2", { pr: 1, question: "the guard and the test disagree; which wins?" });
		tend.worker("sess-2", "resting");
		await tend.tick();
		const mails = tend.callerMails();
		expect(mails).toHaveLength(1);
		expect(mails[0]!.body).toContain("asks a question");
		expect(mails[0]!.body).toContain("which wins?");
	});

	test("two Fix rounds from the same caller on the same fixer each get their mail", async () => {
		const tend = await standing([red(1)]);
		await tend.press.fix(1, WORDS, "agent", wordsVerdict("sandy-bear", QUOTE));
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 1, verdict: "fixed", head: PREPARED_HEAD, summary: "round one" });
		tend.github(1, { head: PREPARED_HEAD, ci: "green", failingChecks: [] });
		await tend.tick();
		await tend.tick();
		await tend.press.fix(1, "and tidy the guard", "agent", wordsVerdict("sandy-bear", QUOTE));
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 1, verdict: "fixed", head: TAKEN_OVER, summary: "round two" });
		await tend.tick();
		await tend.tick();
		expect(tend.callerMails().map((mail) => mail.body)).toEqual([expect.stringContaining("round one"), expect.stringContaining("round two")]);
	});

	test("an agent's Fix on a PR already owing a second pass hears back how it ended", async () => {
		const tend = await committedThenPassed();
		for (let attempt = 1; attempt <= 4; attempt += 1) {
			tend.worker("sess-2", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		await tend.tick();
		tend.wait(1);
		await tend.press.fix(1, WORDS, "agent", wordsVerdict("sandy-bear", QUOTE));
		await tend.tick();
		const latest = started(tend).at(-1)!;
		await tend.reports.secondPass(latest.session, { pr: 1, head: PREPARED_HEAD, land: true, summary: "pushed after the retry" });
		tend.worker(latest.session, "resting");
		await tend.tick();
		await tend.tick();
		expect(tend.callerMails().map((mail) => mail.body)).toEqual([expect.stringContaining("pushed after the retry")]);
	});

	test("a bot-round pause does not hold an owed second pass: it still pushes, and no new first-line round starts", async () => {
		const codex = (id: string) => ({ id, lastId: `${id}-c`, by: "chatgpt-codex-connector", isBot: true, severity: "P2" as const, path: "src/guard.ts", line: 12, words: `Guard ${id}` });
		const tend = await standing([{ number: 1, author: ME, ci: "green", reviewBot: "reviewedHead", threads: [codex("f1")] }]);
		await tend.tick();
		await tend.reports.committed("sess-1", { pr: 1 });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		tend.writeBotRounds({ 1: { ...NO_KEPT_BOT_ROUNDS, paused: true } });
		await tend.reboot();
		expect(tend.store().read().subjects.find((pr) => pr.gh.number === 1)?.botRounds.isPaused).toBe(true);
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		expect(pushed(tend)).toHaveLength(1);
		const firstLine = spokenTo(tend, "sess-1").length;
		tend.github(1, { head: PREPARED_HEAD, threads: [codex("f2")] });
		await tend.tick();
		await tend.tick();
		expect(spokenTo(tend, "sess-1")).toHaveLength(firstLine);
		expect(started(tend)).toHaveLength(2);
	});
});

describe("the second-pass record and the fix lane stay in step", () => {
	const owesPass = (tend: Tend) => isSecondPassOwed(tend.store().read().subjects.find((pr) => pr.gh.number === 1)!);
	const troublesOf = (tend: Tend) => tend.store().read().memories.get(1)?.troubles ?? [];

	test("a refused blocked filing, a land whose push fails, and a refile at the moved head: the station pushes the refiled head pinned to the head it read", async () => {
		const tend = await committedThenPassed();
		const moved = "b".repeat(40);
		await expect(tend.reports.blocked("sess-2", { pr: 1, reason: "waits on #2", waitsOn: { kind: "pr-merged", pr: 2 } })).rejects.toThrow("cannot file blocked from the second-pass assignment");
		tend.gitPushFailsOnce("the remote hung up");
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		tend.github(1, { head: moved });
		await tend.tick();
		await tend.tick();
		const pass = started(tend).at(-1)!;
		expect(pass.goal).toContain("You are the second pass.");
		await tend.reports.secondPass(pass.session, { pr: 1, head: TAKEN_OVER, land: true });
		tend.worker(pass.session, "resting");
		await tend.tick();
		await tend.tick();
		expect(pushed(tend)).toEqual([expect.objectContaining({ local: TAKEN_OVER, remoteHead: moved })]);
		expect(owesPass(tend)).toBe(false);
	});

	test("the fix round's commit is already on GitHub: no second pass starts for it", async () => {
		const tend = await standing([red(1)]);
		await tend.tick();
		await tend.reports.committed("sess-1", { pr: 1 });
		tend.github(1, { head: PREPARED_HEAD, ci: "running", failingChecks: [] });
		tend.worker("sess-1", "resting");
		await tend.tick();
		await tend.tick();
		expect(started(tend).filter((event) => event.goal.includes("You are the second pass."))).toEqual([]);
		expect(owesPass(tend)).toBe(false);
	});

	test("a second pass that files after its fix round closed ends handled at the current head, with no station trouble", async () => {
		const tend = await committedThenPassed();
		tend.github(1, { head: PREPARED_HEAD, ci: "running", failingChecks: [] });
		await tend.tick();
		await tend.tick();
		await tend.reports.secondPass("sess-2", { pr: 1, head: PREPARED_HEAD, land: true });
		tend.worker("sess-2", "resting");
		await tend.tick();
		await tend.tick();
		expect(troublesOf(tend)).toEqual([]);
		expect(tend.store().read().memories.get(1)?.failures).toEqual({});
		expect(row(tend, 1).plate).not.toBe("stuck");
		expect(pushed(tend)).toEqual([]);
	});
});
