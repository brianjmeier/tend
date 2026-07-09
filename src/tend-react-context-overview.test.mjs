import assert from "node:assert/strict";
import test from "node:test";

import { buildContextOverview, sessionTarget } from "../react-app/src/state/contextOverview.js";

const NOW = Date.parse("2026-07-07T12:00:00.000Z");
const ago = (mins) => new Date(NOW - mins * 60_000).toISOString();

function boardFixture() {
	return {
		contexts: [
			{
				id: "reviewers",
				name: "Reviewers",
				sessions: [
					{
						id: "review-1",
						name: "Review PR #12",
						status: "failed",
						lastError: "rpc process is no longer running",
						updatedAt: ago(90),
					},
					{
						id: "review-2",
						name: "Draft release notes",
						status: "running",
						activity: "idle",
						lastActivityAt: ago(15),
						lastFocusedAt: ago(1),
					},
				],
				monitors: [
					{
						id: "github-prs",
						name: "GitHub PRs",
						scheduler: { status: "running", nextTickAt: ago(-5) },
						events: { open: 2, deadLetters: 1 },
						pollTool: "github-prs",
						watchedPrs: [12],
					},
				],
				boardSections: [
					{
						config: { id: "review-queue", title: "Review queue" },
						events: [{ id: "pr-12" }, { id: "pr-13" }],
					},
				],
				newSession: { input: "pr", label: "Review PR" },
			},
		],
	};
}

test("React context overview maps board context sessions, monitors, sections, and session targets", () => {
	const overview = buildContextOverview({
		board: boardFixture(),
		contextId: "reviewers",
		now: NOW,
	});

	assert.equal(overview.id, "reviewers");
	assert.equal(overview.name, "Reviewers");
	assert.equal(overview.sessionCount, 2);

	assert.deepEqual(
		overview.slabs.map((slab) => [slab.label, slab.members.map((member) => member.id)]),
		[["Agent process lost", ["review-1"]]],
	);
	assert.deepEqual(
		overview.groups.map((group) => [group.key, group.rows.map((row) => row.id)]),
		[["idle", ["review-2"]]],
	);
	assert.deepEqual(overview.monitors, [
		{
			id: "github-prs",
			title: "GitHub PRs",
			status: "running",
			running: true,
			meta: "2 open events - 1 dead-letter - watching 1 PR",
			actions: ["Pause", "Run now", "Watch PRs"],
			watchedPrs: [12],
		},
	]);
	assert.deepEqual(overview.sections, [{ id: "review-queue", title: "Review queue", count: 2 }]);
	assert.deepEqual(overview.newSession, {
		input: "pr",
		label: "Review PR",
		defaultValue: "",
		placeholder: "PR head ref",
	});
	assert.deepEqual(sessionTarget("reviewers", "review-2"), {
		level: "session",
		contextId: "reviewers",
		sessionId: "review-2",
	});
});

test("React context overview returns an empty state for quiet or missing contexts", () => {
	const empty = buildContextOverview({ board: { contexts: [{ id: "quiet", name: "Quiet" }] }, contextId: "quiet" });
	assert.equal(empty.emptyText, "No sessions, monitors, or board sections yet.");

	assert.equal(buildContextOverview({ board: boardFixture(), contextId: "missing" }), null);
});

test("React context overview maps branch new-session defaults into editable form values", () => {
	const overview = buildContextOverview({
		board: {
			contexts: [
				{
					id: "working",
					name: "Working",
					newSession: { input: "branch", defaultBranch: "release/next", label: "New Working session" },
				},
			],
		},
		contextId: "working",
	});

	assert.deepEqual(overview.newSession, {
		input: "branch",
		label: "New Working session",
		defaultValue: "release/next",
		placeholder: "Branch",
	});
});
