/**
 * The board's Needs-you plate and the app's Inbox count the same rows
 * (PR-02): every Your-call row this context publishes says `unresolved`
 * out loud, because the daemon reads attention off that fact and never off
 * `kind` (CFG-04) — a silent `pr` row is news, and the Inbox would print
 * "0 need you" under a plate that says otherwise.
 */

import { describe, expect, test } from "bun:test";

import { elapsedOf, inboxRowsOf, type Glance, type Head, type YourCallRow } from "./view-model";

const head: Head = { author: "octocat", initials: "OC", waitingHours: null };
const glance = (word: string): Glance => ({ dot: "warn", word, tone: "warning", verb: null });

/** A stopped fix and an open question: the two Your-call shapes that carry no
 *  draft, so the row's `at` comes from the lane or the draw. */
const stopped: YourCallRow = {
	stack: null,
	region: "your-call",
	rowKind: "stop",
	pr: 3467,
	url: "https://github.com/acme/repo/pull/3467",
	title: "Report unanswered",
	head,
	glance: glance("report unanswered"),
	steps: [],
	branch: "fix/3467",
	reason: "the worker stopped without a report",
	sessionId: null,
	ctas: [],
};
const asked: YourCallRow = {
	stack: null,
	region: "your-call",
	rowKind: "question",
	pr: 3470,
	url: "https://github.com/acme/repo/pull/3470",
	title: "Which schema?",
	head,
	glance: glance("asks"),
	steps: [],
	branch: "feat/3470",
	question: "keep both columns?",
	sessionId: "worker:1",
	hand: { sessionId: "worker:1" },
	ctas: [],
};

describe("the rows the Inbox is told about", () => {
	test("every Your-call row needs Brian, and opens on its PR's desk", () => {
		const rows = inboxRowsOf([stopped, asked], new Map([[3467, "2026-09-11T08:00:00Z"]]), "2026-09-11T09:00:00Z");
		expect(rows).toHaveLength(2);
		expect(rows.map((row) => [row.id, row.kind, row.what, row.at, row.unresolved, row.target])).toEqual([
			["pr:3467", "pr", "report unanswered", "2026-09-11T08:00:00Z", true, { kind: "desk", key: "3467" }],
			["pr:3470", "pr", "asks", "2026-09-11T09:00:00Z", true, { kind: "desk", key: "3470" }],
		]);
	});

	test("no call, no row", () => {
		expect(inboxRowsOf([], new Map(), "2026-09-11T09:00:00Z")).toEqual([]);
	});
});

/* A lane's clock says days from 36 hours, as the Workers rows do (PR-07):
   '37h' beside '2d' was a sum, not a glance. */
describe("elapsedOf", () => {
	const now = Date.parse("2026-09-11T12:00:00Z");
	const since = (minutes: number): string => new Date(now - minutes * 60_000).toISOString();
	test.each([
		[14, "14m"],
		[120, "2h"],
		[125, "2h5m"],
		[35 * 60 + 30, "35h30m"],
		[36 * 60, "2d"],
		[37 * 60 + 12, "2d"],
		[8 * 24 * 60, "8d"],
	])("%s minutes prints %s", (minutes, printed) => {
		expect(elapsedOf(since(minutes), now)).toBe(printed);
	});
});
