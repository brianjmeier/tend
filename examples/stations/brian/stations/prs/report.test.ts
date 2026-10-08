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

import { mailboxOf } from "./lib/lanes/mailbox";
import type { Report } from "./memory";
import { reportInput, reportOf, reportOnto, ReportRefused } from "./report";

const HEAD = "a".repeat(40);

const standingOf = () => {
	const refused: [number, string][] = [];
	return { refused, actions: { refuse: async (pr: number, why: string) => { refused.push([pr, why]); } } };
};

describe("a worker's report", () => {
	test("each kind decodes to the report the lane settles", () => {
		expect(reportOf({ kind: "pushed", head: HEAD, summary: "rebased", why: "one-line version bump, tests green" })).toEqual({ kind: "pushed", head: HEAD, summary: "rebased", why: "one-line version bump, tests green" });
		expect(reportOf({ kind: "ready", head: HEAD, summary: "rebased", why: "touches the deadline migration", heldFor: ["bigger-than-ask"] })).toEqual({ kind: "ready", head: HEAD, summary: "rebased", why: "touches the deadline migration", heldFor: ["bigger-than-ask"] });
		expect(reportOf({ kind: "reviewed", head: HEAD, verdict: "APPROVE", summary: "LGTM", findings: [], land: true, why: "two approvals already stand" })).toEqual({ kind: "reviewed", head: HEAD, verdict: "APPROVE", summary: "LGTM", findings: [], land: true, heldFor: [], why: "two approvals already stand" });
		expect(reportOf({ kind: "reviewed", head: HEAD, verdict: "REQUEST_CHANGES", land: false, why: "the first review on this repo", heldFor: ["first-time"] })).toEqual({ kind: "reviewed", head: HEAD, verdict: "REQUEST_CHANGES", summary: "", findings: [], land: false, heldFor: ["first-time"], why: "the first review on this repo" });
		expect(reportOf({ kind: "question", question: "Keep both migrations?" })).toEqual({ kind: "question", question: "Keep both migrations?", options: [] });
		expect(reportOf({ kind: "nothing", reason: "already green" })).toEqual({ kind: "nothing", reason: "already green" });
		expect(reportOf({ kind: "failed" })).toEqual({ kind: "failed", reason: "" });
	});

	test("a missing land or why is refused by name, like a missing head or verdict", () => {
		expect(() => reportOf({ kind: "pushed", summary: "rebased", why: "why" })).toThrow("needs `head`");
		expect(() => reportOf({ kind: "pushed", head: HEAD, summary: "rebased" })).toThrow("needs `why`");
		expect(() => reportOf({ kind: "pushed", head: HEAD, why: "" })).toThrow("needs `why`");
		expect(() => reportOf({ kind: "ready", summary: "rebased", why: "touches the deadline migration", heldFor: ["bigger-than-ask"] })).toThrow("needs `head`");
		expect(() => reportOf({ kind: "ready", head: HEAD, summary: "rebased" })).toThrow("needs `why`");
		expect(() => reportOf({ kind: "ready", head: HEAD, summary: "rebased", why: "touches the deadline migration" })).toThrow("needs `heldFor`");
		expect(() => reportOf({ kind: "reviewed", verdict: "APPROVE", land: true, why: "why" })).toThrow("needs `head`");
		expect(() => reportOf({ kind: "reviewed", head: HEAD, land: true, why: "why" })).toThrow("needs `verdict`");
		expect(() => reportOf({ kind: "reviewed", head: HEAD, verdict: "APPROVE", why: "why" })).toThrow("needs `land`");
		expect(() => reportOf({ kind: "reviewed", head: HEAD, verdict: "APPROVE", land: false })).toThrow("needs `why`");
		expect(() => reportOf({ kind: "question" })).toThrow("needs `question`");
	});

	test("a refusal is written onto the PR's row before the worker hears it — the shape the review skill's older example files, `needsBrian` for `land`, reads as `needs \\`land\\`` — and a report that reads writes nothing", async () => {
		const standing = standingOf();
		const filed = reportOnto(standing, 3462, { kind: "reviewed", head: HEAD, verdict: "APPROVE", summary: "LGTM", findings: [], why: "two approvals already stand", ...({ needsBrian: false } as object) });
		await expect(filed).rejects.toBeInstanceOf(ReportRefused);
		await expect(filed).rejects.toThrow("The report needs `land`.");
		expect(standing.refused).toEqual([[3462, "needs `land`"]]);
		await expect(reportOnto(standing, 3462, { kind: "reviewed", head: HEAD, verdict: "APPROVE", land: true, why: "two approvals already stand" })).resolves.toMatchObject({ kind: "reviewed", land: true });
		expect(standing.refused).toHaveLength(1);
	});

	test("a held review names the landing criteria it held for, by the judgment's own names; a landed one names none, whatever it filed", () => {
		const held = { kind: "reviewed", head: HEAD, verdict: "APPROVE", land: false, why: "19 checks still running at filing" } as const;
		expect(() => reportOf(held)).toThrow("needs `heldFor`");
		expect(() => reportOf({ ...held, heldFor: [] })).toThrow("needs `heldFor`");
		expect(reportOf({ ...held, heldFor: ["evidence-thin", "evidence-thin"] })).toMatchObject({ land: false, heldFor: ["evidence-thin"] });
		expect(reportOf({ ...held, land: true, heldFor: ["first-time"] })).toMatchObject({ land: true, heldFor: [] });
		expect(reportInput.heldFor.items.enum).toEqual(["reaches-someone", "bigger-than-ask", "disagree", "evidence-thin", "ci-pending", "first-time", "question-open"]);
	});

	test("a question carries up to three choices, each a label and what picking it does; a fourth, or a choice without its label, is refused", () => {
		const options = [
			{ label: " Keep warn-only ", consequence: "Drop the fix; matches the plan." },
			{ label: "Stop on stale", consequence: "Push the fix; a hotfix waits for the host." },
			{ label: "Warn, stop after 7 days", consequence: "The fixer rewrites it." },
		];
		expect(reportOf({ kind: "question", question: "Should a stale .env stop a deploy?", options })).toEqual({
			kind: "question", question: "Should a stale .env stop a deploy?",
			options: [{ label: "Keep warn-only", consequence: "Drop the fix; matches the plan." }, options[1]!, options[2]!],
		});
		expect(() => reportOf({ kind: "question", question: "?", options: [...options, { label: "Ask the author", consequence: "" }] })).toThrow("offers more than 3 `options`");
		expect(() => reportOf({ kind: "question", question: "?", options: [{ label: " ", consequence: "nothing" }] })).toThrow("names an option without its `label`");
	});

	test("a self-review cannot settle without its simplification decision", async () => {
		const standing = standingOf();
		const review = { kind: "reviewed", head: HEAD, verdict: "APPROVE", land: true, why: "ready" } as const;
		await expect(reportOnto(standing, 3462, review, true)).rejects.toThrow("needs `simplification`");
		expect(standing.refused).toEqual([[3462, "needs `simplification`"]]);
		await expect(reportOnto(standing, 3462, { ...review, simplification: "Kept the smaller parser; discarded the test churn." }, true)).resolves.toMatchObject({ simplification: "Kept the smaller parser; discarded the test churn." });
	});
	});

describe("the reports workers filed", () => {
	test("wait on disk until the tick that takes them, in the order filed, one session's never another's — and a station reloaded meanwhile finds them still there", async () => {
		const path = join(await mkdtemp(join(tmpdir(), "prs-reports-")), "state", "prs.reports.json");
		const mailbox = mailboxOf<Report>(path, stationIoFixture().io.newId);
		await Promise.all([
			mailbox.file("sess-1", { kind: "question", question: "Keep both migrations?", options: [] }),
			mailbox.file("sess-2", { kind: "nothing", reason: "already green" }),
			mailbox.file("sess-1", { kind: "failed", reason: "" }),
		]);
		expect(await mailbox.take("sess-3")).toBeNull();
		const reloaded = mailboxOf(path, stationIoFixture().io.newId);
		expect(await reloaded.take("sess-1")).toEqual({ kind: "question", question: "Keep both migrations?", options: [] });
		expect(await reloaded.take("sess-2")).toEqual({ kind: "nothing", reason: "already green" });
		expect(await reloaded.take("sess-1")).toEqual({ kind: "failed", reason: "" });
		expect(await reloaded.take("sess-1")).toBeNull();
	});

	test("a report remains on disk until its settled id is acknowledged, including after a reload", async () => {
		const path = join(await mkdtemp(join(tmpdir(), "prs-reports-")), "state", "prs.reports.json");
		const mailbox = mailboxOf<Report>(path, stationIoFixture().io.newId);
		await mailbox.file("reviewer", { kind: "failed", reason: "first" });
		await mailbox.file("reviewer", { kind: "failed", reason: "second" });
		const first = await mailbox.peek("reviewer");
		expect(first?.id).toBe("00000000-0000-4000-8000-000000000001");
		expect(first?.report).toEqual({ kind: "failed", reason: "first" });
		expect(await mailboxOf<Report>(path, stationIoFixture().io.newId).peek("reviewer")).toEqual(first);
		await mailbox.ack(first!.id);
		expect((await mailbox.peek("reviewer"))?.report).toEqual({ kind: "failed", reason: "second" });
	});
});

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
