import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { ContextStateError, loadContextBoardState, resolveContextStateDir } from "../src/context-state-reader.mjs";

test("reads contexts, sessions, focus, and context board sections", () => {
	const stateDir = fixtureStateDir();
	try {
		writeJson(stateDir, "contexts/working.json", {
			kind: "context",
			id: "working",
			name: "Working Context",
			createdAt: "2026-06-16T00:00:00.000Z",
			updatedAt: "2026-06-16T00:00:00.000Z",
		});
		writeJson(stateDir, "contexts/reviewers.json", {
			kind: "context",
			id: "reviewers",
			name: "The Reviewers Context",
			board: {
				sections: [
					{
						id: "review-queue",
						title: "Review queue",
						inboxId: "reviewers-inbox",
						statuses: ["pending", "routed"],
						limit: 3,
						fields: [{ label: "CI", path: "payload.event.ciLabel" }],
					},
				],
			},
			createdAt: "2026-06-16T00:00:00.000Z",
			updatedAt: "2026-06-16T00:00:01.000Z",
		});
		writeJson(stateDir, "contexts/babysit-prs.json", {
			kind: "context",
			id: "babysit-prs",
			name: "Babysit PRs Context",
			createdAt: "2026-06-16T00:00:00.000Z",
			updatedAt: "2026-06-16T00:00:02.000Z",
		});
		writeJson(stateDir, "inboxes/reviewers-inbox.json", {
			kind: "inbox",
			id: "reviewers-inbox",
			contextId: "reviewers",
			name: "Reviewers Inbox",
			createdAt: "2026-06-16T00:00:00.000Z",
			updatedAt: "2026-06-16T00:00:00.000Z",
		});
		writeJson(stateDir, "monitors/reviewers-github-prs.json", {
			kind: "monitor",
			id: "reviewers-github-prs",
			name: "Reviewers GitHub PRs",
			contextId: "reviewers",
			inboxId: "reviewers-inbox",
			enabled: true,
			intervalMs: 300000,
			routes: [{ event: "new_reviewable_pr", action: "context_session" }],
			lastTickAt: "2026-06-16T00:00:02.000Z",
			updatedAt: "2026-06-16T00:00:02.000Z",
		});
		writeJson(stateDir, "scheduler/reviewers-github-prs.json", {
			monitorId: "reviewers-github-prs",
			status: "running",
			intervalMs: 300000,
			lastTickAt: "2026-06-16T00:00:02.000Z",
			nextTickAt: "2026-06-16T00:05:02.000Z",
			updatedAt: "2026-06-16T00:00:02.000Z",
		});
		writeJson(stateDir, "events/reviewers-inbox/pr-12.json", {
			id: "pr-12",
			inboxId: "reviewers-inbox",
			contextId: "reviewers",
			type: "new_reviewable_pr",
			status: "pending",
			attempts: 0,
			payload: {
				title: "Review PR #12",
				event: { ciLabel: "green" },
			},
			createdAt: "2026-06-16T00:00:03.000Z",
			updatedAt: "2026-06-16T00:00:03.000Z",
		});
		writeJson(stateDir, "dead-letter/reviewers-inbox/pr-9.json", {
			id: "pr-9",
			inboxId: "reviewers-inbox",
			status: "dead_lettered",
			updatedAt: "2026-06-15T00:00:00.000Z",
		});
		writeJson(stateDir, "sessions/review-session.json", {
			id: "review-session",
			contextId: "reviewers",
			sessionKey: "review-pr:12",
			name: "Review PR #12",
			branch: "main",
			repoUrl: "git@github.com:example/repo.git",
			workspacePath: "/tmp/review-session",
			workspaceReused: false,
			workspaceIsolation: "shallow-clone",
			status: "running",
			startPolicy: "automatic",
			createdAt: "2026-06-16T00:00:04.000Z",
			updatedAt: "2026-06-16T00:00:04.000Z",
		});
		writeJson(stateDir, "focus.json", {
			sessionId: "review-session",
			updatedAt: "2026-06-16T00:00:05.000Z",
		});

		const board = loadContextBoardState({ stateDir });
		assert.equal(board.focus.sessionId, "review-session");
		assert.deepEqual(
			board.contexts.map((context) => context.id),
			["babysit-prs", "reviewers", "working"],
		);

		const reviewers = board.contexts.find((context) => context.id === "reviewers");
		assert.equal(reviewers.sessions.length, 1);
		assert.equal(reviewers.sessions[0].id, "review-session");
		assert.equal(reviewers.boardSections.length, 1);
		assert.equal(reviewers.boardSections[0].config.title, "Review queue");
		assert.deepEqual(reviewers.boardSections[0].config.fields, [
			{ label: "CI", path: "payload.event.ciLabel" },
		]);
		assert.equal(reviewers.boardSections[0].events.length, 1);
		assert.equal(reviewers.boardSections[0].events[0].payload.event.ciLabel, "green");
		assert.equal(reviewers.monitors.length, 1);
		assert.equal(reviewers.monitors[0].id, "reviewers-github-prs");
		assert.equal(reviewers.monitors[0].scheduler.status, "running");
		assert.equal(reviewers.monitors[0].scheduler.nextTickAt, "2026-06-16T00:05:02.000Z");
		assert.equal(reviewers.monitors[0].events.pending, 1);
		assert.equal(reviewers.monitors[0].events.deadLetters, 1);
	} finally {
		rmSync(stateDir, { recursive: true, force: true });
	}
});

test("rejects parent traversal in configured state directory", () => {
	assert.throws(
		() => resolveContextStateDir("../escape", { baseDir: "/tmp/pi-state" }),
		(error) => error instanceof ContextStateError && error.code === "STATE_DIR_ESCAPE",
	);
	assert.throws(
		() => loadContextBoardState({ stateDir: "/tmp/pi/../escape" }),
		(error) => error instanceof ContextStateError && error.code === "STATE_DIR_ESCAPE",
	);
});

function fixtureStateDir() {
	return mkdtempSync(path.join(tmpdir(), "pi-context-state-"));
}

function writeJson(root, relativePath, value) {
	const file = path.join(root, relativePath);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
