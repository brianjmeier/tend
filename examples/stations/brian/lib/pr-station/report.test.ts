import { stationIoFixture } from "../../testing/station-io";
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}


import { describe, expect, test } from "bun:test";

import { mkdtemp as createTemporaryDirectory } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONSEQUENCE_CHARS, LABEL_CHARS, QUESTION_CHARS } from "./ask-shape";
import { Refusal } from "../refusal";
import { mailboxFiles, mailboxOf } from "../lanes/mailbox";
import { HELD_SECTION, type Report } from "./memory";
import { admissionRefusal, reportInput, reportOf, reportOnto, ReportRefused } from "./report";

const HEAD = "a".repeat(40);

const standingOf = () => {
	const refused: [number, string][] = [];
	return { refused, actions: { refuse: async (pr: number, why: string) => { refused.push([pr, why]); } } };
};

describe("a worker's report", () => {
	test("each kind decodes to the report the lane settles", () => {
		expect(reportOf({ kind: "pushed", head: HEAD, summary: "rebased", why: "one-line version bump, tests green" }, "fix")).toEqual({ kind: "pushed", head: HEAD, summary: "rebased", why: "one-line version bump, tests green" });
		expect(reportOf({ kind: "ready", head: HEAD, summary: "rebased", why: "touches the deadline migration", heldFor: ["bigger-than-ask"] }, "fix")).toEqual({ kind: "ready", head: HEAD, summary: "rebased", why: "touches the deadline migration", heldFor: ["bigger-than-ask"] });
		expect(reportOf({ kind: "reviewed", head: HEAD, verdict: "APPROVE", summary: "LGTM", findings: [], land: true, why: "two approvals already stand" }, "review")).toEqual({ kind: "reviewed", head: HEAD, verdict: "APPROVE", summary: "LGTM", findings: [], land: true, heldFor: [], why: "two approvals already stand" });
		expect(reportOf({ kind: "reviewed", head: HEAD, verdict: "REQUEST_CHANGES", land: false, why: "the first review on this repo", heldFor: ["first-time"] }, "review")).toEqual({ kind: "reviewed", head: HEAD, verdict: "REQUEST_CHANGES", summary: "", findings: [], land: false, heldFor: ["first-time"], why: "the first review on this repo" });
		expect(reportOf({ kind: "question", question: "Keep both migrations?" }, "fix")).toEqual({ kind: "question", question: "Keep both migrations?", options: [], prepared: { kind: "nothing" } });
		expect(reportOf({ kind: "nothing", reason: "already green" }, "fix")).toEqual({ kind: "nothing", reason: "already green" });
		expect(reportOf({ kind: "failed" }, "fix")).toEqual({ kind: "failed", reason: "" });
	});

	test("a missing land or why is refused by name, like a missing head or verdict", () => {
		expect(() => reportOf({ kind: "pushed", summary: "rebased", why: "why" }, "fix")).toThrow("needs `head`");
		expect(() => reportOf({ kind: "pushed", head: HEAD, summary: "rebased" }, "fix")).toThrow("needs `why`");
		expect(() => reportOf({ kind: "pushed", head: HEAD, why: "" }, "fix")).toThrow("needs `why`");
		expect(() => reportOf({ kind: "ready", summary: "rebased", why: "touches the deadline migration", heldFor: ["bigger-than-ask"] }, "fix")).toThrow("needs `head`");
		expect(() => reportOf({ kind: "ready", head: HEAD, summary: "rebased" }, "fix")).toThrow("needs `why`");
		expect(() => reportOf({ kind: "ready", head: HEAD, summary: "rebased", why: "touches the deadline migration" }, "fix")).toThrow("needs `heldFor`");
		expect(() => reportOf({ kind: "reviewed", verdict: "APPROVE", land: true, why: "why" }, "review")).toThrow("needs `head`");
		expect(() => reportOf({ kind: "reviewed", head: HEAD, land: true, why: "why" }, "review")).toThrow("needs `verdict`");
		expect(() => reportOf({ kind: "reviewed", head: HEAD, verdict: "APPROVE", why: "why" }, "review")).toThrow("needs `land`");
		expect(() => reportOf({ kind: "reviewed", head: HEAD, verdict: "APPROVE", land: false }, "review")).toThrow("needs `why`");
		expect(() => reportOf({ kind: "question" }, "fix")).toThrow("needs `question`");
	});

	test("a refusal is written onto the PR's row before the worker hears it — the shape the review skill's older example files, `needsBrian` for `land`, reads as `needs \\`land\\`` — and a report that reads writes nothing", async () => {
		const standing = standingOf();
		const filed = reportOnto(standing, 3462, { kind: "reviewed", head: HEAD, verdict: "APPROVE", summary: "LGTM", findings: [], why: "two approvals already stand", ...({ needsBrian: false } as object) }, "review", { canGuide: false, askDrawn: () => Promise.resolve(true), isCommitsOnly: false });
		await expect(filed).rejects.toBeInstanceOf(ReportRefused);
		await expect(filed).rejects.toThrow("The report needs `land`.");
		expect(standing.refused).toEqual([[3462, "needs `land`"]]);
		await expect(reportOnto(standing, 3462, { kind: "reviewed", head: HEAD, verdict: "APPROVE", land: true, why: "two approvals already stand" }, "review", { canGuide: false, askDrawn: () => Promise.resolve(true), isCommitsOnly: false })).resolves.toMatchObject({ kind: "reviewed", land: true });
		expect(standing.refused).toHaveLength(1);
	});

	test("a held review names the landing criteria it held for, by the judgment's own names; a landed one names none, whatever it filed", () => {
		const held = { kind: "reviewed", head: HEAD, verdict: "APPROVE", land: false, why: "19 checks still running at filing" } as const;
		expect(() => reportOf(held, "review")).toThrow("needs `heldFor`");
		expect(() => reportOf({ ...held, heldFor: [] }, "review")).toThrow("needs `heldFor`");
		expect(reportOf({ ...held, heldFor: ["evidence-thin", "evidence-thin"] }, "review")).toMatchObject({ land: false, heldFor: ["evidence-thin"] });
		expect(reportOf({ ...held, land: true, heldFor: ["first-time"] }, "review")).toMatchObject({ land: true, heldFor: [] });
		expect(reportInput.heldFor.items.enum).toEqual(["reaches-someone", "bigger-than-ask", "disagree", "evidence-thin", "ci-pending", "first-time", "question-open"]);
	});

	test("a question carries up to three choices, each a label and what picking it does; a fourth, or a choice without its label, is refused", () => {
		const options = [
			{ label: " Keep warn-only ", consequence: "Drop the fix; matches the plan.", press: "say" as const },
			{ label: "Stop on stale", consequence: "Push the fix; a hotfix waits for the host.", press: "say" as const },
			{ label: "Warn, stop after 7 days", consequence: "The fixer rewrites it.", press: "say" as const },
		];
		expect(reportOf({ kind: "question", question: "Should a stale .env stop a deploy?", options }, "fix")).toEqual({
			kind: "question", question: "Should a stale .env stop a deploy?",
			options: [{ label: "Keep warn-only", consequence: "Drop the fix; matches the plan.", press: null, guidance: null }, { ...options[1], press: null, guidance: null }, { ...options[2], press: null, guidance: null }],
			prepared: { kind: "nothing" },
		});
		expect(() => reportOf({ kind: "question", question: "?", options: [...options, { label: "Ask the author", consequence: "", press: "say" }] }, "fix")).toThrow("offers more than 3 `options`");
		expect(() => reportOf({ kind: "question", question: "?", options: [{ label: " ", consequence: "nothing", press: "say" }] }, "fix")).toThrow("names an option without its `label`");
	});

	test("an option armed with a press brings the work it acts on, and only the worker that owns that work arms it", () => {
		const push = [{ label: "Push it", consequence: "It goes up.", press: "push" as const }];
		const approve = [{ label: "Approve", consequence: "It is approved.", press: "approve" as const }];
		expect(reportOf({ kind: "question", question: "Push?", options: push, head: HEAD }, "fix")).toMatchObject({ options: [{ press: "push" }], prepared: { kind: "commit", head: HEAD } });
		expect(() => reportOf({ kind: "question", question: "Push?", options: push }, "fix")).toThrow("needs `head`");
		expect(() => reportOf({ kind: "question", question: "Push?", options: push, head: HEAD }, "review")).toThrow("only a fixer's question carries");
		expect(reportOf({ kind: "question", question: "Approve?", options: approve, head: HEAD, verdict: "APPROVE", summary: "reads right", findings: [] }, "review")).toMatchObject({ prepared: { kind: "review", head: HEAD, verdict: "APPROVE", summary: "reads right", findings: [] } });
		expect(() => reportOf({ kind: "question", question: "Approve?", options: approve, head: HEAD }, "review")).toThrow("needs `verdict`");
		expect(() => reportOf({ kind: "question", question: "Approve?", options: approve, head: HEAD, verdict: "APPROVE" }, "self-review")).toThrow("only a reviewer's question on someone else's PR carries");
		expect(() => reportOf({ kind: "question", question: "Approve?", options: approve, head: HEAD, verdict: "APPROVE" }, "fix")).toThrow("only a reviewer's question on someone else's PR carries");
		const requestChanges = [{ label: "Send it back", consequence: "It is posted with that verdict.", press: "request-changes" as const }];
		expect(reportOf({ kind: "question", question: "Send it back?", options: requestChanges, head: HEAD, verdict: "REQUEST_CHANGES", summary: "one finding", findings: ["the guard is untested"] }, "review")).toMatchObject({ prepared: { kind: "review", head: HEAD, verdict: "REQUEST_CHANGES", summary: "one finding", findings: ["the guard is untested"] } });
		expect(() => reportOf({ kind: "question", question: "Send it back?", options: requestChanges, head: HEAD, verdict: "REQUEST_CHANGES" }, "fix")).toThrow("only a reviewer's question on someone else's PR carries");
	});

	test("a guided option carries its guidance, only a fixer offers one, and a station without a guided model refuses it", async () => {
		const guided = [{ label: "Keep main's column", consequence: "A cheaper session rebases.", press: "guided" as const, guidance: "rebase; keep main's column; file pushed" }];
		expect(reportOf({ kind: "question", question: "Which column?", options: guided }, "fix")).toMatchObject({ options: [{ press: "guided", guidance: "rebase; keep main's column; file pushed" }] });
		expect(() => reportOf({ kind: "question", question: "Which column?", options: [{ ...guided[0]!, guidance: " " }] }, "fix")).toThrow("without its `guidance`");
		expect(() => reportOf({ kind: "question", question: "Which column?", options: [{ label: "Keep ours", consequence: "", press: "say" as const, guidance: "do it" }] }, "fix")).toThrow("which is not a guided option");
		expect(() => reportOf({ kind: "question", question: "Which column?", options: guided }, "review")).toThrow("only a fixer's question carries");
		const standing = standingOf();
		await expect(reportOnto(standing, 3462, { kind: "question", question: "Which column?", options: guided }, "fix", { canGuide: false, askDrawn: () => Promise.resolve(true), isCommitsOnly: false })).rejects.toThrow("no guided model is set");
		await expect(reportOnto(standing, 3462, { kind: "question", question: "Which column?", options: guided }, "fix", { canGuide: true, askDrawn: () => Promise.resolve(true), isCommitsOnly: false })).resolves.toMatchObject({ kind: "question" });
	});

	test("a self-review cannot settle without its simplification decision", async () => {
		const standing = standingOf();
		const review = { kind: "reviewed", head: HEAD, verdict: "APPROVE", land: true, why: "ready" } as const;
		await expect(reportOnto(standing, 3462, review, "self-review", { canGuide: false, askDrawn: () => Promise.resolve(true), isCommitsOnly: false })).rejects.toThrow("needs `simplification`");
		expect(standing.refused).toEqual([[3462, "needs `simplification`"]]);
		await expect(reportOnto(standing, 3462, { ...review, simplification: "Kept the smaller parser; discarded the test churn." }, "self-review", { canGuide: false, askDrawn: () => Promise.resolve(true), isCommitsOnly: false })).resolves.toMatchObject({ simplification: "Kept the smaller parser; discarded the test churn." });
	});

	test("a question longer than one line is refused with the shape it wants — the bound, and where the depth goes — and one at the bound reads", () => {
		const wall = "Does the companion migration belong in this PR? ".repeat(40).trim();
		expect(() => reportOf({ kind: "question", question: wall }, "fix")).toThrow(`asks a ${wall.length}-character question`);
		expect(() => reportOf({ kind: "question", question: wall }, "fix")).toThrow(`one glance at the decision, at most ${QUESTION_CHARS} characters`);
		expect(() => reportOf({ kind: "question", question: wall }, "fix")).toThrow(`the depth belongs in the board's \`${HELD_SECTION.ask}\` section`);
		const atTheBound = "q".repeat(QUESTION_CHARS);
		expect(reportOf({ kind: "question", question: atTheBound }, "fix")).toEqual({ kind: "question", question: atTheBound, options: [], prepared: { kind: "nothing" } });
		expect(() => reportOf({ kind: "question", question: "q".repeat(QUESTION_CHARS + 1) }, "fix")).toThrow(`${QUESTION_CHARS + 1}-character question`);
	});

	test("an option past one line is refused: the label names the idea, the consequence says what the pick does", () => {
		expect(() => reportOf({ kind: "question", question: "Which column?", options: [{ label: "l".repeat(LABEL_CHARS + 1), consequence: "", press: "say" as const }] }, "fix")).toThrow(`a label is at most ${LABEL_CHARS} characters`);
		expect(() => reportOf({ kind: "question", question: "Which column?", options: [{ label: "Keep ours", consequence: "c".repeat(CONSEQUENCE_CHARS + 1), press: "say" as const }] }, "fix")).toThrow(`a consequence is at most ${CONSEQUENCE_CHARS} characters`);
		const long = { kind: "question" as const, question: "Which proof?", options: [{ label: "C. Build aal2 proof (move to Workers)", consequence: "c".repeat(147), press: "say" as const }] };
		expect(() => reportOf(long, "fix")).toThrow("The report gives “C. Build aal2 proof (move to Workers)” a 147-character `consequence`, and a consequence is at most 140 characters");
		expect(() => reportOf(long, "fix")).toThrow(Refusal);
		expect(reportOf({ kind: "question", question: "Which column?", options: [{ label: "l".repeat(LABEL_CHARS), consequence: "c".repeat(CONSEQUENCE_CHARS), press: "say" as const }] }, "fix")).toEqual({ kind: "question", question: "Which column?", options: [{ label: "l".repeat(LABEL_CHARS), consequence: "c".repeat(CONSEQUENCE_CHARS), press: null, guidance: null }], prepared: { kind: "nothing" } });
	});

	test("a question the person answers in words is refused until its ask is drawn, and the refusal is what the row shows", async () => {
		const standing = standingOf();
		const undrawn = reportOnto(standing, 3462, { kind: "question", question: "Which column should the id keep?" }, "fix", { canGuide: true, askDrawn: () => Promise.resolve(false), isCommitsOnly: false });
		await expect(undrawn).rejects.toBeInstanceOf(ReportRefused);
		await expect(undrawn).rejects.toThrow("The report asks in words without drawing the ask: draw the `held-ask` section on your board before you file, so a person decides beside it.");
		expect(standing.refused).toEqual([[3462, "asks in words without drawing the ask: draw the `held-ask` section on your board before you file, so a person decides beside it"]]);
		await expect(reportOnto(standing, 3462, { kind: "question", question: "Which column should the id keep?" }, "fix", { canGuide: true, askDrawn: () => Promise.resolve(true), isCommitsOnly: false })).resolves.toMatchObject({ kind: "question" });
		expect(standing.refused).toHaveLength(1);
	});

	test("a question with options stands without a board, and a report that asks nothing never reads one", async () => {
		const options = [{ label: "Keep ours", consequence: "The id stays as it is.", press: "say" as const }];
		await expect(reportOnto(standingOf(), 3462, { kind: "question", question: "Which id?", options }, "fix", { canGuide: true, askDrawn: () => Promise.resolve(false), isCommitsOnly: false })).resolves.toMatchObject({ kind: "question" });
		await expect(reportOnto(standingOf(), 3462, { kind: "nothing", reason: "already green" }, "fix", { canGuide: true, askDrawn: () => { throw new Error("a report that asks nothing must not read the board"); }, isCommitsOnly: false })).resolves.toMatchObject({ kind: "nothing" });
		await expect(reportOnto(standingOf(), 3462, { kind: "ready", head: HEAD, summary: "rebased", why: "touches the deadline migration", heldFor: ["bigger-than-ask"] }, "fix", { canGuide: true, askDrawn: () => { throw new Error("a held report must not read the board"); }, isCommitsOnly: false })).resolves.toMatchObject({ kind: "ready" });
	});
	});

describe("assignment identity in filed reports", () => {
	test("no report kind carries an assignment from the agent", () => {
		const kinds: Parameters<typeof reportOf>[0][] = [
			{ kind: "pushed", head: HEAD, why: "fixed" },
			{ kind: "ready", head: HEAD, why: "held", heldFor: ["first-time"] },
			{ kind: "reviewed", head: HEAD, verdict: "APPROVE", land: true, why: "approved" },
			{ kind: "question", question: "which way?" },
			{ kind: "nothing", reason: "none" },
			{ kind: "failed", reason: "failed" },
		];
		for (const entry of kinds) expect(reportOf(entry, "fix")).not.toHaveProperty("assignmentId");
	});
});

describe("the reports workers filed", () => {
	test("wait on disk until the tick that takes them, in the order filed, one session's never another's — and a station reloaded meanwhile finds them still there", async () => {
		const path = join(await mkdtemp(join(tmpdir(), "prs-reports-")), "state", "prs.reports.json");
		const io = { next: stationIoFixture().io.newId, file: mailboxFiles, log: () => {}, now: () => 0 };
		const mailbox = mailboxOf<Report>(path, io);
		await Promise.all([
			mailbox.file("sess-1", { kind: "question", question: "Keep both migrations?", options: [], prepared: { kind: "nothing" } }),
			mailbox.file("sess-2", { kind: "nothing", reason: "already green" }),
			mailbox.file("sess-1", { kind: "failed", reason: "" }),
		]);
		expect(await mailbox.take("sess-3")).toBeNull();
		const reloaded = mailboxOf(path, io);
		expect(await reloaded.take("sess-1")).toEqual({ kind: "question", question: "Keep both migrations?", options: [], prepared: { kind: "nothing" } });
		expect(await reloaded.take("sess-2")).toEqual({ kind: "nothing", reason: "already green" });
		expect(await reloaded.take("sess-1")).toEqual({ kind: "failed", reason: "" });
		expect(await reloaded.take("sess-1")).toBeNull();
	});

	test("a report remains on disk until its settled id is acknowledged, including after a reload", async () => {
		const path = join(await mkdtemp(join(tmpdir(), "prs-reports-")), "state", "prs.reports.json");
		const io = { next: stationIoFixture().io.newId, file: mailboxFiles, log: () => {}, now: () => 0 };
		const mailbox = mailboxOf<Report>(path, io);
		await mailbox.file("reviewer", { kind: "failed", reason: "first" });
		await mailbox.file("reviewer", { kind: "failed", reason: "second" });
		const first = await mailbox.peek("reviewer");
		expect(first?.id).toBe("00000000-0000-4000-8000-000000000001");
		expect(first?.report).toEqual({ kind: "failed", reason: "first" });
		expect(await mailboxOf<Report>(path, io).peek("reviewer")).toEqual(first);
		await mailbox.ack(first!.id);
		expect((await mailbox.peek("reviewer"))?.report).toEqual({ kind: "failed", reason: "second" });
	});
});

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})

describe("a report the station refuses", () => {
	test("a stale or unknown-assignment report goes back to its worker alone; only a malformed one marks the pull request", () => {
		expect(admissionRefusal(3580, { kind: "stale", assignmentId: "588", staleness: { why: "closed" } })).toMatchObject({ marksPr: false });
		expect(admissionRefusal(3580, { kind: "refused", why: "needs `land`" })).toEqual({ why: "needs `land`", marksPr: true });
		expect(admissionRefusal(3580, { kind: "unknown" })).toEqual({ why: "comes from a session with no current assignment on #3580; actions.fixers.explain shows what #3580 owes now", marksPr: false });
		expect(admissionRefusal(3580, { kind: "unknown" }).why).not.toMatch(/\bID\b|assignmentId/);
	});

	test.each([
		[{ why: "settled" } as const, "already settled its assignment"],
		[{ why: "replaced", by: "612" } as const, "for an assignment this session no longer works"],
		[{ why: "closed" } as const, "the station closed this session's assignment"],
		[{ why: "reopened" } as const, "the lane reopened"],
		[{ why: "not-held" } as const, "continues a report nothing holds"],
	])("a stale report says why it no longer counts and where to look next (%o)", (staleness, says) => {
		const { why } = admissionRefusal(3580, { kind: "stale", assignmentId: "588", staleness });
		expect(why).not.toMatch(/assignmentId|\bID\b/);
		expect(why).toContain(says);
		expect(why).not.toContain("stale");
		if (staleness.why !== "replaced") expect(why).toContain("actions.fixers.explain shows what #3580 owes now");
	});
});
