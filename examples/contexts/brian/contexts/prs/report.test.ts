/**
 * What a worker's last word decodes to, and what is refused by name: a
 * pushed without its head or its why, a ready without its why, a reviewed
 * without its head, its verdict, its land or its why, a question without
 * the question.
 */

import { describe, expect, test } from "bun:test";

import { reportOf } from "./context";

const HEAD = "a".repeat(40);

describe("a worker's report", () => {
	test("each kind decodes to the report the lane settles", () => {
		expect(reportOf({ kind: "pushed", head: HEAD, summary: "rebased", why: "one-line version bump, tests green" })).toEqual({ kind: "pushed", head: HEAD, summary: "rebased", why: "one-line version bump, tests green" });
		expect(reportOf({ kind: "ready", summary: "rebased", why: "touches the deadline migration" })).toEqual({ kind: "ready", summary: "rebased", why: "touches the deadline migration" });
		expect(reportOf({ kind: "reviewed", head: HEAD, verdict: "APPROVE", summary: "LGTM", findings: [], land: true, why: "two approvals already stand" })).toEqual({ kind: "reviewed", head: HEAD, verdict: "APPROVE", summary: "LGTM", findings: [], land: true, why: "two approvals already stand" });
		expect(reportOf({ kind: "reviewed", head: HEAD, verdict: "REQUEST_CHANGES", land: false, why: "the first review on this repo" })).toEqual({ kind: "reviewed", head: HEAD, verdict: "REQUEST_CHANGES", summary: "", findings: [], land: false, why: "the first review on this repo" });
		expect(reportOf({ kind: "question", question: "Keep both migrations?" })).toEqual({ kind: "question", question: "Keep both migrations?" });
		expect(reportOf({ kind: "nothing", reason: "already green" })).toEqual({ kind: "nothing", reason: "already green" });
		expect(reportOf({ kind: "failed" })).toEqual({ kind: "failed", reason: "" });
	});

	test("a missing land or why is refused by name, like a missing head or verdict", () => {
		expect(() => reportOf({ kind: "pushed", summary: "rebased", why: "why" })).toThrow("needs `head`");
		expect(() => reportOf({ kind: "pushed", head: HEAD, summary: "rebased" })).toThrow("needs `why`");
		expect(() => reportOf({ kind: "pushed", head: HEAD, why: "" })).toThrow("needs `why`");
		expect(() => reportOf({ kind: "ready", summary: "rebased" })).toThrow("needs `why`");
		expect(() => reportOf({ kind: "reviewed", verdict: "APPROVE", land: true, why: "why" })).toThrow("needs `head`");
		expect(() => reportOf({ kind: "reviewed", head: HEAD, land: true, why: "why" })).toThrow("needs `verdict`");
		expect(() => reportOf({ kind: "reviewed", head: HEAD, verdict: "APPROVE", why: "why" })).toThrow("needs `land`");
		expect(() => reportOf({ kind: "reviewed", head: HEAD, verdict: "APPROVE", land: false })).toThrow("needs `why`");
		expect(() => reportOf({ kind: "question" })).toThrow("needs `question`");
	});
});
