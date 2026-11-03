import { afterEach, describe, expect, test } from "bun:test";

import { tendOf, type Tend } from "./testing/tend";
import { headOf, ME, type Happened, type World, type WorldPull } from "./testing/world";

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world);
	stands.push(tend);
	return tend;
};

const PUSHED = "e".repeat(40);
const asked = (number: number): WorldPull => ({ number, requestedReviewers: [ME] });
const red = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "failing", failingChecks: ["unit"], ...over });
const commented = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "commented" }> => event.kind === "commented");
const edited = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "commentEdited" }> => event.kind === "commentEdited");
const deleted = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "commentDeleted" }> => event.kind === "commentDeleted");
const keptOf = (tend: Tend, lane: "review" | "fix") => tend.keptRunComments().find((entry) => entry.pr === 7 && entry.lane === lane);
const posted = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "posted" }> => event.kind === "posted");
const headerOf = (body: string) => body.split("\n")[1];
const goalOf = (tend: Tend) => tend.happened.find((event): event is Extract<Happened, { kind: "started" }> => event.kind === "started")!.goal;

describe("a review of someone else's PR keeps one progress comment: its claim", () => {
	test("the claim is posted once, progress only edits it, its marker line stays first, and the posted review deletes it", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
		const claim = commented(tend)[0]!;
		expect(claim.body.split("\n")[0]).toBe(`<!-- tend:claim head=${headOf(7)} -->`);
		expect(headerOf(claim.body)).toMatch(new RegExp(`^🌱 Tend is .+ in head ${headOf(7).slice(0, 7)} · 0 of 8 steps$`));
		expect(goalOf(tend)).toContain("actions.reviewers.progress");
		await tend.reports.progress("sess-1", { pr: 7, step: "Understand the change", done: true, outcome: "PDF chunks are registered with their page ranges" });
		await tend.reports.progress("sess-1", { pr: 7, step: "Exercise the changed behavior", experiment: { kind: "fuzzing", line: "fed the parser random ranges: no crash" } });
		await tend.tick();
		expect(edited(tend).length).toBeGreaterThan(0);
		for (const edit of edited(tend)) {
			expect(edit.id).toBe(claim.id);
			expect(edit.body.split("\n")[0]).toBe(`<!-- tend:claim head=${headOf(7)} -->`);
		}
		expect(edited(tend).at(-1)!.body).toContain("\n🍃 fed the parser random ranges: no crash");
		const editsBefore = edited(tend).length;
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
		expect(edited(tend)).toHaveLength(editsBefore);
		expect(deleted(tend)).toEqual([{ kind: "commentDeleted", pr: 7, id: claim.id }]);
		expect(keptOf(tend, "review")?.id ?? null).toBeNull();
		expect(posted(tend)).toHaveLength(1);
		expect(posted(tend)[0]!.body).toContain("\nUnderstand the change: PDF chunks are registered with their page ranges");
	});

	test("a review posted with what it checked, whose response was lost, is matched on GitHub by the next pass and not posted twice", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		await tend.reports.progress("sess-1", { pr: 7, step: "Understand the change", done: true, outcome: "read the graph commit" });
		tend.githubRefusesPostAfterEffectOnce("response lost");
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)[0]!.body).toContain("\nUnderstand the change: read the graph commit");
		tend.github(7, { recordedReviews: [{ id: "github-review-1", head: headOf(7), by: ME, state: "APPROVED", body: posted(tend)[0]!.body }] });
		await tend.reboot();
		await tend.tick();
		await tend.tick();
		expect(posted(tend)).toHaveLength(1);
	});

	test("a held review ends waiting for Brian, and nothing before it lands names findings, their count or the verdict", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		await expect(tend.reports.progress("sess-1", { pr: 7, step: "Security boundaries", detail: "RLS lets B read A's chunks", finding: true })).rejects.toThrow(/finding/);
		await tend.reports.progress("sess-1", { pr: 7, step: "Security boundaries", detail: "can another workspace read pdf_chunks through RLS?" });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 7, event: "REQUEST_CHANGES", findings: ["a.ts:1 — leak"], hold: true });
		const before = [commented(tend)[0]!.body, ...edited(tend).map((edit) => edit.body)];
		for (const body of before) expect(body).not.toMatch(/RLS lets B|leak|approves|asks for changes|finding/i);
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)).toHaveLength(0);
		expect(headerOf(edited(tend).at(-1)!.body)).toBe(`☘️ Tend reviewed head ${headOf(7).slice(0, 7)}: the review is waiting for @brian to read it.`);
		expect(deleted(tend)).toEqual([]);
	});

	test("a review that gives up ends its comment with a 🍂 line", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		for (let wakes = 1; wakes <= 4; wakes += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		expect(headerOf(edited(tend).at(-1)!.body)).toStartWith(`🍂 Tend stopped at head ${headOf(7).slice(0, 7)}:`);
		expect(deleted(tend)).toEqual([]);
		expect(keptOf(tend, "review")?.id).toBe(commented(tend)[0]!.id);
	});
});

describe("a posted review leaves only itself on the PR", () => {
	const reviewed = async (over: { hold?: boolean } = {}) => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		await tend.reports.progress("sess-1", { pr: 7, step: "Understand the change", done: true, outcome: "read the graph commit" });
		await tend.tick();
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE", ...over });
		tend.worker("sess-1", "resting");
		await tend.tick();
		return { tend, claim: commented(tend)[0]! };
	};
	const tendArtifacts = (tend: Tend) => [...commented(tend).filter((comment) => !deleted(tend).some((gone) => gone.id === comment.id)), ...posted(tend)];

	test("after an approval posts, the only Tend artifact left on the PR is the review, and later passes never repost the claim", async () => {
		const { tend } = await reviewed();
		expect(tendArtifacts(tend)).toEqual([expect.objectContaining({ kind: "posted", pr: 7 })]);
		await tend.tick();
		await tend.reports.progress("sess-1", { pr: 7, step: "Write the review", done: true }).catch(() => undefined);
		await tend.tick();
		tend.github(7, { recordedReviews: [{ id: "github-review-1", head: headOf(7), by: ME, state: "APPROVED", body: posted(tend)[0]!.body }] });
		await tend.reboot();
		await tend.tick();
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
		expect(deleted(tend)).toHaveLength(1);
		expect(tendArtifacts(tend)).toHaveLength(1);
	});

	test("the claim reader reads a PR whose claim was deleted after our review as unclaimed", async () => {
		const { tend } = await reviewed();
		await tend.tick();
		expect(tend.store().read().subjects.find((pr) => pr.gh.number === 7)?.gh.reviewClaim).toBeNull();
	});

	test("a review waiting for Brian keeps its comment, and Brian's Post deletes it", async () => {
		const { tend, claim } = await reviewed({ hold: true });
		expect(posted(tend)).toHaveLength(0);
		expect(deleted(tend)).toEqual([]);
		expect(headerOf(edited(tend).at(-1)!.body)).toBe(`☘️ Tend reviewed head ${headOf(7).slice(0, 7)}: the review is waiting for @brian to read it.`);
		await tend.press.post(7);
		await tend.tick();
		expect(posted(tend)).toHaveLength(1);
		expect(deleted(tend)).toEqual([{ kind: "commentDeleted", pr: 7, id: claim.id }]);
		expect(keptOf(tend, "review")?.id ?? null).toBeNull();
	});

	for (const [answer, refuse] of [["404", (tend: Tend, claim: { id: number }) => tend.githubDeletesComment(claim.id)], ["500", (tend: Tend) => tend.githubRefusesCommentDeletes("HTTP 500: Server Error")]] as const) {
		test(`a delete GitHub answers with ${answer} is logged, the comment is forgotten, and the review stands`, async () => {
			const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
			await tend.tick();
			refuse(tend, commented(tend)[0]!);
			await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
			tend.worker("sess-1", "resting");
			await tend.tick();
			await tend.tick();
			expect(posted(tend)).toHaveLength(1);
			expect(keptOf(tend, "review")?.id ?? null).toBeNull();
			expect(commented(tend)).toHaveLength(1);
			expect(tend.store().read().memories.get(7)?.failures.review).toBeUndefined();
			expect(tend.warnings().filter((line) => line.startsWith("#7's review progress comment"))).toHaveLength(1);
		});
	}
});

describe("a fix run on Brian's PR keeps one progress comment", () => {
	test("the fixer's start posts one tend:progress comment; progress and the push edit it, and the next run on a new head edits the same one", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(7)] });
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
		const comment = commented(tend)[0]!;
		expect(comment.body.split("\n")[0]).toBe(`<!-- tend:progress lane=fix head=${headOf(7)} -->`);
		expect(goalOf(tend)).toContain("one step per plan item, plus one for the tests you ran");
		expect(goalOf(tend)).toContain("`fixed` with the commit, `no-change` or `asked`");
		await tend.reports.progress("sess-1", { pr: 7, step: "Make unit green", detail: "the empty split returns no rows" });
		await tend.tick();
		expect(edited(tend).at(-1)!.body).toContain("\nMake unit green: the empty split returns no rows");
		await tend.reports.fix("sess-1", { pr: 7, verdict: "fixed", pushed: PUSHED, head: PUSHED, summary: "guards the empty split" });
		tend.github(7, { head: PUSHED, lastCommitBy: ME, ci: "green", failingChecks: [] });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(headerOf(edited(tend).at(-1)!.body)).toBe(`🌿 Tend pushed eeeeeee on head ${headOf(7).slice(0, 7)}: guards the empty split.`);
		tend.github(7, { ci: "failing", failingChecks: ["unit"] });
		await tend.tick();
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
		expect(edited(tend).at(-1)!.id).toBe(comment.id);
		expect(edited(tend).at(-1)!.body.split("\n")[0]).toBe(`<!-- tend:progress lane=fix head=${PUSHED} -->`);
		expect(deleted(tend)).toEqual([]);
	});

	test("a fix run that stops ends with a 🍂 line", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(7)] });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 7, verdict: "already-fixed", summary: "the failing check passes on a rerun" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(headerOf(edited(tend).at(-1)!.body)).toBe(`🍂 Tend stopped at head ${headOf(7).slice(0, 7)}: the failing check passes on a rerun.`);
		expect(deleted(tend)).toEqual([]);
		expect(keptOf(tend, "fix")?.id).toBe(commented(tend)[0]!.id);
	});
});

describe("actions.fixers.progress is the lane holder's alone", () => {
	test("a self-review round is answered quietly and posts nothing", async () => {
		const tend = await standing({ prs: [{ number: 7, author: ME, ci: "green" }] });
		await tend.press.review(7);
		await tend.tick();
		expect(tend.store().subjectOfSession("sess-1")?.lane).toBe("self-review");
		expect(await tend.reports.progress("sess-1", { pr: 7, step: "Understand the change" })).toEqual({ accepted: false, why: "a self-review keeps no comment" });
		expect(commented(tend).filter((event) => event.body.includes("tend:"))).toEqual([]);
		expect(edited(tend)).toEqual([]);
	});

	test("a session that holds no review or fix lane on the PR is refused", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7), asked(8)] });
		await tend.tick();
		await expect(tend.reports.progress("sess-404", { pr: 7, step: "Understand the change" })).rejects.toThrow(/holds no review or fix/);
		await expect(tend.reports.progress("sess-1", { pr: 8, step: "Understand the change" })).rejects.toThrow(/#7/);
	});
});
