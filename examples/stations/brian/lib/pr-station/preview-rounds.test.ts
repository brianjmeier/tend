import { afterEach, describe, expect, test } from "bun:test";
import type { SessionAskRequest } from "tend";

import { rulesHoldOf } from "./leases";
import { advanced, type Round } from "./preview-rounds";
import { PR_4452_PREVIEW_COMMENTS } from "./testing/preview-comments-4452";
import { SELF_REVIEW_PREVIEW } from "./briefs";
import { LEAD_SESSION, tendOf, type Tend } from "./testing/tend";
import { headOf, ME, type World, type WorldPull } from "./testing/world";

const BRANCH = "brian/the-5272";
const PUFFIN = "sess-puffin";
const NEW_HEAD = "c".repeat(40);
const MINUTE_MS = 60_000;
const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world, { workers: [{ sessionId: PUFFIN, slot: "windy-puffin", branch: BRANCH, ahead: 1 }] });
	stands.push(tend);
	await tend.tick();
	return tend;
};
const pr4310 = (over: Partial<WorldPull> = {}): WorldPull => ({ number: 4310, author: ME, ci: "green", isDraft: false, isApproved: true, approvals: 1, branch: BRANCH, remembered: { selfReviewedAtHead: true }, ...over });
const HOLDER = { kind: "session", id: PUFFIN, isLead: false } as const;
const LEAD = { kind: "session", id: LEAD_SESSION, isLead: true } as const;
const STRANGER = { kind: "session", id: "sess-stranger", isLead: false } as const;

const comment = (id: string, at: number, words: string) => ({ id, at, isBot: true, by: "github-actions[bot]", words });
const deploying = (at: number) => comment("c-deploying", at, "<!-- theo-preview-environment:status -->\n## 🟡 Preview deploying\n\n**Commit:** `aaaaaaa` · **Stack:** `preview-pr-4310`");
const live = (at: number) => comment("c-live", at, "<!-- theo-preview-environment -->\n## 🚀 Preview live\n\n| **Dashboard** | https://pr-4310-dashboard.preview.theoai.ai |");
const tornDown = (at: number) => comment("c-down", at, "<!-- theo-preview-environment:teardown -->\n## ✅ Preview torn down — all clear\n\n**Stack:** `preview-pr-4310`");

const commented = (tend: Tend, body: string) => tend.happened.filter((event) => event.kind === "commented" && event.pr === 4310 && event.body === body);
const mailsTo = (tend: Tend, sessionId: string) => tend.callerMails().filter((mail) => mail.sessionId === sessionId).map((mail) => mail.body);
const mergeHold = async (tend: Tend, head = headOf(4310)) => rulesHoldOf(await tend.leases.book(), 4310, "merge", head);
const roundOf = async (tend: Tend) => {
	await tend.refresh();
	return tend.store().rows().find((row) => row.number === 4310)!.preview;
};
const goesLive = async (tend: Tend) => {
	const at = tend.now();
	tend.github(4310, { comments: [deploying(at + MINUTE_MS)] });
	await tend.tick();
	tend.github(4310, { comments: [deploying(at + MINUTE_MS), live(at + 2 * MINUTE_MS)] });
	await tend.tick();
};
const armed = async (tend: Tend, caller: Parameters<Tend["press"]["startPreview"]>[1] = HOLDER) => {
	await tend.press.startPreview(4310, caller);
	await tend.tick();
};
const PASSED = { outcome: "passed", report: "Every check passed on real storage and mail.", tested: [{ check: "(a) fresh bytes, once", result: "PASS", evidence: "run 01J" }, { check: "Email intake", result: "PASS", evidence: "router span 9f" }] } as const;

describe("a preview round is a recorded step that holds the merge", () => {
	test("(a) starting a round comments /preview and sets the preview rule, so a live round keeps #4310 from merging or auto-merging", async () => {
		const tend = await standing({ prs: [pr4310()] });
		expect(await mergeHold(tend)).toBeNull();

		await tend.press.startPreview(4310, HOLDER);
		await tend.tick();
		expect(commented(tend, "/preview")).toHaveLength(1);
		expect((await tend.store().mergeRules.read(4310)).rules).toEqual([{ rule: "a preview round passed at this head", setBy: PUFFIN }]);
		await goesLive(tend);

		expect(await roundOf(tend)).toBe(`Preview round: live at ${headOf(4310).slice(0, 7)}`);
		expect(await mergeHold(tend)).toContain("a preview round passed at this head");
		await expect(tend.press.autoMerge(4310, true)).rejects.toThrow("a preview round passed at this head");
	});

	test("(b) the deploy comment moves the round to live and mails the runner once; the teardown comment moves it to torn down", async () => {
		const tend = await standing({ prs: [pr4310()] });
		await armed(tend);
		await goesLive(tend);
		await tend.tick();

		expect(mailsTo(tend, PUFFIN).filter((body) => body.includes("is live"))).toHaveLength(1);
		const at = tend.now();
		tend.github(4310, { comments: [deploying(at - 3 * MINUTE_MS), live(at - 2 * MINUTE_MS), tornDown(at + MINUTE_MS)] });
		await tend.tick();
		expect(await roundOf(tend)).toBe(`Preview round: torn down at ${headOf(4310).slice(0, 7)}`);
		expect(mailsTo(tend, PUFFIN).filter((body) => body.includes("torn down"))).toHaveLength(1);
	});

	test("(c) a /preview comment with no deploy reply in 10 minutes is retried once, then the runner hears it never armed", async () => {
		const tend = await standing({ prs: [pr4310()] });
		await armed(tend);
		tend.wait(9);
		await tend.tick();
		expect(commented(tend, "/preview")).toHaveLength(2);
		tend.wait(11);
		await tend.tick();
		await tend.tick();

		expect(commented(tend, "/preview")).toHaveLength(2);
		expect(mailsTo(tend, PUFFIN).filter((body) => body.includes("never armed"))).toHaveLength(1);
		expect(await roundOf(tend)).toBe(`Preview round: never armed at ${headOf(4310).slice(0, 7)}`);
	});

	test("(d) previewAsk puts the question on Brian's board, the round waits on Brian, and his answer reaches the runner", async () => {
		const tend = await standing({ prs: [pr4310()] });
		await armed(tend);
		await goesLive(tend);
		const asked: SessionAskRequest[] = [];
		let answer: string | null = null;
		const asker = { ask: async (request: SessionAskRequest) => { asked.push(request); return { id: "ask-7" }; }, answerOf: (id: string) => (id === "ask-7" ? answer : null), isOpen: (id: string) => id === "ask-7" && answer === null, withdraw: null, raised: () => [] };

		await tend.press.previewAsk(4310, HOLDER, "Send two test emails to intake+acme+pr-4310+preview@email.theoai.ai", asker);
		expect(asked).toHaveLength(1);
		expect(asked[0]!.questions[0]!.question).toContain("Send two test emails");
		expect(await roundOf(tend)).toBe(`Preview round: waiting on Brian at ${headOf(4310).slice(0, 7)}`);

		await tend.climb(asker);
		expect(mailsTo(tend, PUFFIN).filter((body) => body.includes("Brian answered"))).toEqual([]);
		answer = "Sent both at 10:02.";
		await tend.climb(asker);
		await tend.climb(asker);
		expect(mailsTo(tend, PUFFIN).filter((body) => body.includes("Brian answered"))).toEqual([expect.stringContaining("Sent both at 10:02.")]);
		expect(await roundOf(tend)).toBe(`Preview round: live at ${headOf(4310).slice(0, 7)}`);
	});

	test("(e) a pass at the head records the proof, posts the tested comment once, comments /preview down, and the rule is met", async () => {
		const tend = await standing({ prs: [pr4310()] });
		await armed(tend);
		await goesLive(tend);

		await tend.press.finishPreview(4310, HOLDER, PASSED);
		await expect(tend.press.finishPreview(4310, HOLDER, PASSED)).rejects.toThrow("already finished");
		await tend.tick();

		const tested = tend.happened.filter((event) => event.kind === "commented" && event.pr === 4310 && event.body.startsWith("## How this PR was tested"));
		expect(tested).toHaveLength(1);
		expect(tested[0]).toMatchObject({ body: expect.stringContaining("| Email intake | PASS | router span 9f |") });
		expect(commented(tend, "/preview down")).toHaveLength(1);
		const rules = await tend.store().mergeRules.read(4310);
		expect(rules.proofs).toEqual([expect.objectContaining({ kind: "preview", head: headOf(4310), link: expect.stringMatching(/^https:\/\/github\.com\/acme\/repo\/pull\/4310#issuecomment-\d+$/) })]);
		expect(await mergeHold(tend)).toBeNull();
		expect(await roundOf(tend)).toBe(`Preview round: passed at ${headOf(4310).slice(0, 7)}`);
	});

	test("(f) a push after the pass makes the round stale and the rule unmet", async () => {
		const tend = await standing({ prs: [pr4310()] });
		await armed(tend);
		await goesLive(tend);
		await tend.press.finishPreview(4310, HOLDER, PASSED);
		await tend.tick();

		tend.github(4310, { head: NEW_HEAD });
		await tend.tick();
		expect(await roundOf(tend)).toBe(`Preview round: stale, passed at ${headOf(4310).slice(0, 7)}; the head is ccccccc`);
		expect(await mergeHold(tend, NEW_HEAD)).toContain("a preview round passed at this head");
	});

	test("(g) only the lease holder, the self-reviewer, the Lead or Brian may start or finish a round", async () => {
		const tend = await standing({ prs: [pr4310()] });
		await expect(tend.press.startPreview(4310, STRANGER)).rejects.toThrow("Only #4310's lease holder, its self-reviewer, the Lead or Brian");
		expect(commented(tend, "/preview")).toEqual([]);

		await armed(tend, LEAD);
		await expect(tend.press.finishPreview(4310, STRANGER, PASSED)).rejects.toThrow("Only #4310's lease holder, its self-reviewer, the Lead or Brian");
		await tend.press.finishPreview(4310, { kind: "brian" }, { ...PASSED, outcome: "failed" });
		expect(await roundOf(tend)).toBe(`Preview round: failed at ${headOf(4310).slice(0, 7)}`);
		expect(await mergeHold(tend)).toContain("a preview round passed at this head");
	});
});

test("(h) the self-review brief says when a round is wanted and runs it with startPreview and finishPreview", () => {
	const brief = SELF_REVIEW_PREVIEW;
	expect(brief).toContain("actions.fixers.startPreview");
	expect(brief).toContain("actions.fixers.finishPreview");
	expect(brief).toMatch(/upload|fingerprint/);
	expect(brief).toContain("arms itself by commenting /preview once required CI is green");
});

describe("a round moves only on its own head's deploy", () => {
	const HEAD_4452 = "b63605f46".padEnd(40, "0");
	const ASKED_AT = Date.parse("2026-11-12T15:10:00Z");
	const round4452: Round = { pr: 4452, head: HEAD_4452, runner: "sess-quiet-jackal", deploy: "requested", askedAt: ASKED_AT, retried: false, seen: null, ask: null, result: null };
	const factsOf = (comments: readonly { id: string; at: number; body: string }[]) => ({ head: HEAD_4452, isCiGreen: true, comments });
	const failedAt054931e = { id: "c-failed", at: ASKED_AT + MINUTE_MS, body: "<!-- theo-preview-environment:status -->\n## ❌ Preview failed\n\n**Commit:** `054931e` · **Stack:** `preview-pr-4452`" };
	const liveAtB63605f = { id: "6827771227", at: ASKED_AT + 2 * MINUTE_MS, body: PR_4452_PREVIEW_COMMENTS["6827771227"]! };

	test("a round at b63605f stays requested when a failed comment names 054931e", () => {
		const moved = advanced(round4452, factsOf([failedAt054931e]), ASKED_AT + 2 * MINUTE_MS);
		expect(moved.round.deploy).toBe("requested");
		expect(moved.mail).toBeNull();
	});

	test("it goes live on the live comment naming b63605f, and mails the runner", () => {
		const moved = advanced(round4452, factsOf([failedAt054931e, liveAtB63605f]), ASKED_AT + 3 * MINUTE_MS);
		expect(moved.round.deploy).toBe("live");
		expect(moved.mail).toBe("#4452's preview is live (round at b63605f).");
	});

	test("a round wrongly marked failed on the live comment re-reads as live on the next pass", () => {
		const moved = advanced({ ...round4452, deploy: "failed", seen: "6827771227" }, factsOf([liveAtB63605f]), ASKED_AT + 3 * MINUTE_MS);
		expect(moved.round.deploy).toBe("live");
	});
});

test("startPreview at the same head is allowed again after a failed deploy with no result", async () => {
	const tend = await standing({ prs: [pr4310()] });
	await armed(tend);
	const at = tend.now();
	tend.github(4310, { comments: [comment("c-failed", at + MINUTE_MS, `<!-- theo-preview-environment:status -->\n## ❌ Preview failed\n\n**Commit:** \`${headOf(4310).slice(0, 7)}\``)] });
	await tend.tick();
	expect(await roundOf(tend)).toBe(`Preview round: failed at ${headOf(4310).slice(0, 7)}`);

	tend.wait(2);
	await armed(tend);
	expect(commented(tend, "/preview")).toHaveLength(2);
	expect(await roundOf(tend)).toBe(`Preview round: requested at ${headOf(4310).slice(0, 7)}`);
});

describe("a preview round waits for green CI at its head before it comments /preview", () => {
	const short = (head: string) => head.slice(0, 7);
	const neverArmed = (tend: Tend) => mailsTo(tend, PUFFIN).filter((body) => body.includes("never armed"));

	test("(a) startPreview with CI running comments nothing, and the round waits for CI", async () => {
		const tend = await standing({ prs: [pr4310({ ci: "running" })] });
		await tend.press.startPreview(4310, HOLDER);
		await tend.tick();

		expect(commented(tend, "/preview")).toEqual([]);
		expect(await roundOf(tend)).toBe(`Preview round: waiting for CI at ${short(headOf(4310))}`);
		expect((await tend.store().mergeRules.read(4310)).rules).toEqual([{ rule: "a preview round passed at this head", setBy: PUFFIN }]);
	});

	test("(b) when CI turns green at the head, the next pass comments /preview once", async () => {
		const tend = await standing({ prs: [pr4310({ ci: "running" })] });
		await tend.press.startPreview(4310, HOLDER);
		await tend.tick();
		tend.github(4310, { ci: "green" });
		await tend.tick();
		await tend.tick();

		expect(commented(tend, "/preview")).toHaveLength(1);
		expect(await roundOf(tend)).toBe(`Preview round: requested at ${short(headOf(4310))}`);
	});

	test("(c) with CI red the round never times out or mails never armed, and the CI fix lane is still offered", async () => {
		const tend = await standing({ prs: [pr4310({ ci: "failing", failingChecks: ["unit"] })] });
		await tend.press.startPreview(4310, HOLDER);
		for (const _ of [1, 2, 3]) {
			tend.wait(11);
			await tend.tick();
		}

		expect(commented(tend, "/preview")).toEqual([]);
		expect(neverArmed(tend)).toEqual([]);
		expect(await roundOf(tend)).toBe(`Preview round: waiting for CI at ${short(headOf(4310))}`);
		expect(tend.explain(4310).lanes.fix.outstanding.map((each) => each.id)).toContain(`ci:${headOf(4310)}`);
	});

	test("(d) a new head while waiting moves the round to it, and it arms on that head's green", async () => {
		const tend = await standing({ prs: [pr4310({ ci: "failing", failingChecks: ["unit"] })] });
		await tend.press.startPreview(4310, HOLDER);
		await tend.tick();
		tend.github(4310, { head: NEW_HEAD, ci: "running" });
		await tend.tick();
		expect(await roundOf(tend)).toBe(`Preview round: waiting for CI at ${short(NEW_HEAD)}`);

		tend.github(4310, { head: NEW_HEAD, ci: "green" });
		await tend.tick();
		expect(commented(tend, "/preview")).toHaveLength(1);
		expect(await roundOf(tend)).toBe(`Preview round: requested at ${short(NEW_HEAD)}`);
	});

	test("(f) a round stuck never armed on a red head goes back to waiting for CI", () => {
		const head = "d".repeat(40);
		const stuck: Round = { pr: 4310, head, runner: PUFFIN, deploy: "never armed", askedAt: 0, retried: true, seen: null, ask: null, result: null };
		const moved = advanced(stuck, { head, isCiGreen: false, comments: [] }, 60 * MINUTE_MS);
		expect(moved).toEqual({ round: { ...stuck, deploy: "waiting for CI", retried: false }, mail: null, asks: false });
	});
});
