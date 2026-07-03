import assert from "node:assert/strict";
import test from "node:test";

import {
	SessionLifecycleError,
	attachSessionFocus,
	closeSession,
	detachSession,
	replaceSession,
} from "../src/session-lifecycle.mjs";

const NOW = "2026-06-16T12:00:00.000Z";

test("attach focuses the selected session and demotes the previous focused session", () => {
	const sessions = [
		session({ id: "old", status: "focused", pid: 111 }),
		session({ id: "next", status: "waiting" }),
	];

	const result = attachSessionFocus({
		sessions,
		focus: { sessionId: "old", updatedAt: "before" },
		sessionId: "next",
		now: NOW,
		isPidAlive: (pid) => pid === 111,
	});

	assert.deepEqual(result.focus, { sessionId: "next", updatedAt: NOW });
	assert.equal(result.session.status, "focused");
	assert.equal(result.session.lastFocusedAt, NOW);
	assert.equal(result.sessions.find((candidate) => candidate.id === "old").status, "running");
});

test("attach demotes stale focused sessions to waiting when no process is alive", () => {
	const sessions = [
		session({ id: "old", status: "focused", pid: 111 }),
		session({ id: "next", status: "waiting" }),
	];

	const result = attachSessionFocus({
		sessions,
		focus: { sessionId: "old" },
		sessionId: "next",
		now: NOW,
		isPidAlive: () => false,
	});

	assert.equal(result.sessions.find((candidate) => candidate.id === "old").status, "waiting");
});

test("attach rejects sessions without a Pi session file", () => {
	assert.throws(
		() =>
			attachSessionFocus({
				sessions: [session({ id: "missing-file", piSessionFile: undefined })],
				sessionId: "missing-file",
				now: NOW,
			}),
		(error) => error instanceof SessionLifecycleError && error.code === "SESSION_NOT_ATTACHABLE",
	);
});

test("detach keeps the session running and clears focus without closing it", () => {
	const current = session({
		id: "review-pr-12",
		status: "focused",
		pid: 111,
		closedAt: undefined,
		archivedAt: undefined,
	});

	const result = detachSession({
		session: current,
		focus: { sessionId: "review-pr-12", updatedAt: "before" },
		background: {
			pid: 222,
			startedAt: "2026-06-16T12:00:01.000Z",
			rpc: { fifoPath: "/tmp/review-pr-12.fifo", detached: true },
		},
		prompt: " continue the review ",
		now: NOW,
	});

	assert.deepEqual(result.focus, { sessionId: undefined, updatedAt: NOW });
	assert.equal(result.session.status, "running");
	assert.equal(result.session.pid, 222);
	assert.equal(result.session.lastPrompt, "continue the review");
	assert.equal(result.session.lastError, undefined);
	assert.equal(result.session.closedAt, undefined);
	assert.equal(result.session.archivedAt, undefined);
	assert.equal(result.shouldKeepProcessRunning, true);
});

test("detach preserves unrelated focus when detaching a background session", () => {
	const current = session({ id: "background", status: "running" });

	const result = detachSession({
		session: current,
		focus: { sessionId: "foreground", updatedAt: "before" },
		now: NOW,
	});

	assert.deepEqual(result.focus, { sessionId: "foreground", updatedAt: "before" });
	assert.equal(result.session.status, "running");
});

test("close stops the session and clears focus", () => {
	const current = session({ id: "focused", status: "focused", pid: 333 });

	const result = closeSession({
		session: current,
		focus: { sessionId: "focused", updatedAt: "before" },
		now: NOW,
	});

	assert.deepEqual(result.focus, { sessionId: undefined, updatedAt: NOW });
	assert.equal(result.session.status, "closed");
	assert.equal(result.session.pid, undefined);
	assert.equal(result.session.closedAt, NOW);
	assert.equal(result.session.archivedAt, undefined);
	assert.equal(result.shouldStopProcess, true);
});

test("archive stops the session and records archivedAt without overwriting closedAt", () => {
	const current = session({
		id: "done",
		status: "running",
		pid: 333,
		closedAt: "2026-06-15T12:00:00.000Z",
	});

	const result = closeSession({
		action: "archive",
		session: current,
		focus: { sessionId: "someone-else", updatedAt: "before" },
		now: NOW,
	});

	assert.deepEqual(result.focus, { sessionId: "someone-else", updatedAt: "before" });
	assert.equal(result.session.status, "archived");
	assert.equal(result.session.closedAt, "2026-06-15T12:00:00.000Z");
	assert.equal(result.session.archivedAt, NOW);
	assert.equal(result.shouldStopProcess, true);
});

test("replaceSession updates exactly one known session", () => {
	const sessions = [session({ id: "a" }), session({ id: "b" })];
	const updated = session({ id: "b", status: "running" });

	assert.deepEqual(replaceSession(sessions, updated), [sessions[0], updated]);
	assert.throws(
		() => replaceSession(sessions, session({ id: "c" })),
		(error) => error instanceof SessionLifecycleError && error.code === "SESSION_NOT_FOUND",
	);
});

function session(overrides = {}) {
	return {
		id: "session-1",
		contextId: "reviewers",
		sessionKey: "review-pr:12",
		name: "Review PR #12",
		branch: "main",
		repoUrl: "git@github.com:example/repo.git",
		workspacePath: "/tmp/review-pr-12",
		workspaceReused: false,
		workspaceIsolation: "shallow-clone",
		piSessionFile: "/tmp/review-pr-12/pi-session.json",
		status: "waiting",
		startPolicy: "manual",
		createdAt: "2026-06-16T00:00:00.000Z",
		updatedAt: "2026-06-16T00:00:00.000Z",
		...overrides,
	};
}
