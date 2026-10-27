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
const posted = (tend: Tend) => tend.happened.filter((event): event is Extract<Happened, { kind: "posted" }> => event.kind === "posted");
const headerOf = (body: string) => body.split("\n")[1];
const goalOf = (tend: Tend) => tend.happened.find((event): event is Extract<Happened, { kind: "started" }> => event.kind === "started")!.goal;

describe("a review of someone else's PR keeps one progress comment: its claim", () => {
	test("the claim is posted once, progress only edits it, its marker line stays first and the end says the review is posted", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
		const claim = commented(tend)[0]!;
		expect(claim.body.split("\n")[0]).toBe(`<!-- tend:claim head=${headOf(7)} -->`);
		expect(claim.body).toContain("  Write the review");
		expect(goalOf(tend)).toContain("actions.prs.progress");
		await tend.reports.progress("sess-1", { pr: 7, step: "Understand the change", done: true, outcome: "PDF chunks are registered with their page ranges" });
		await tend.reports.progress("sess-1", { pr: 7, step: "Exercise the changed behavior", experiment: { kind: "fuzzing", line: "fed the parser random ranges: no crash" } });
		await tend.tick();
		expect(edited(tend).length).toBeGreaterThan(0);
		for (const edit of edited(tend)) {
			expect(edit.id).toBe(claim.id);
			expect(edit.body.split("\n")[0]).toBe(`<!-- tend:claim head=${headOf(7)} -->`);
		}
		expect(edited(tend).at(-1)!.body).toContain(" 🍃 fed the parser random ranges: no crash");
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
		expect(headerOf(edited(tend).at(-1)!.body)).toBe(`🌿 Tend (running as @brian) reviewed head ${headOf(7).slice(0, 7)}: the review is posted and approves.`);
		expect(posted(tend)[0]!.body).toContain("🌿 Understand the change: PDF chunks are registered with their page ranges");
	});

	test("a review posted with what it checked, whose response was lost, is matched on GitHub by the next pass and not posted twice", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		await tend.reports.progress("sess-1", { pr: 7, step: "Understand the change", done: true, outcome: "read the graph commit" });
		tend.githubRefusesPostAfterEffectOnce("response lost");
		await tend.reports.review("sess-1", { pr: 7, event: "APPROVE" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(posted(tend)[0]!.body).toContain("🌿 Understand the change: read the graph commit");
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
		expect(headerOf(edited(tend).at(-1)!.body)).toBe(`☘️ Tend (running as @brian) reviewed head ${headOf(7).slice(0, 7)}: the review is waiting for @brian to read it.`);
	});

	test("a review that gives up ends its comment with a 🍂 line", async () => {
		const tend = await standing({ switches: { reviewing: "on" }, prs: [asked(7)] });
		await tend.tick();
		for (let wakes = 1; wakes <= 4; wakes += 1) {
			tend.worker("sess-1", "failed", { category: "crash", message: "the program exited", retryable: true });
			await tend.tick();
		}
		expect(headerOf(edited(tend).at(-1)!.body)).toStartWith(`🍂 Tend (running as @brian) stopped at head ${headOf(7).slice(0, 7)}:`);
	});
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
		expect(edited(tend).at(-1)!.body).toContain("🌱 Make unit green: the empty split returns no rows");
		await tend.reports.fix("sess-1", { pr: 7, verdict: "fixed", pushed: PUSHED, head: PUSHED, summary: "guards the empty split" });
		tend.github(7, { head: PUSHED, lastCommitBy: ME, ci: "green", failingChecks: [] });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(headerOf(edited(tend).at(-1)!.body)).toBe(`🌿 Tend (running as @brian) pushed eeeeeee on head ${headOf(7).slice(0, 7)}: guards the empty split.`);
		tend.github(7, { ci: "failing", failingChecks: ["unit"] });
		await tend.tick();
		await tend.tick();
		expect(commented(tend)).toHaveLength(1);
		expect(edited(tend).at(-1)!.id).toBe(comment.id);
		expect(edited(tend).at(-1)!.body.split("\n")[0]).toBe(`<!-- tend:progress lane=fix head=${PUSHED} -->`);
	});

	test("a fix run that stops ends with a 🍂 line", async () => {
		const tend = await standing({ switches: { fixing: "on" }, prs: [red(7)] });
		await tend.tick();
		await tend.reports.fix("sess-1", { pr: 7, verdict: "already-fixed", summary: "the failing check passes on a rerun" });
		tend.worker("sess-1", "resting");
		await tend.tick();
		expect(headerOf(edited(tend).at(-1)!.body)).toBe(`🍂 Tend (running as @brian) stopped at head ${headOf(7).slice(0, 7)}: the failing check passes on a rerun.`);
	});
});

describe("actions.prs.progress is the lane holder's alone", () => {
	test("a self-review round is refused and posts nothing", async () => {
		const tend = await standing({ prs: [{ number: 7, author: ME, ci: "green" }] });
		await tend.press.review(7);
		await tend.tick();
		expect(tend.store().subjectOfSession("sess-1")?.lane).toBe("self-review");
		await expect(tend.reports.progress("sess-1", { pr: 7, step: "Understand the change" })).rejects.toThrow(/self-review/i);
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
