import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
	enterSession,
	leaveSession,
	loadContextsAppState,
	moveSession,
	prepareSessionFileUpload,
	prepareSessionReview,
	prepareWorkingSession,
} from "../src/tend-app-api.mjs";

const NOW = "2026-06-16T00:00:00.000Z";

test("loads app board state with focused and background session summary", () => {
	const stateDir = makeStateFixture();
	const state = loadContextsAppState({ stateDir });
	assert.equal(state.summary.contexts, 2);
	assert.equal(state.summary.sessions, 2);
	assert.equal(state.summary.monitors, 1);
	assert.equal(state.summary.runningSchedulers, 1);
	assert.equal(state.summary.backgroundSessions, 1);
	assert.equal(state.summary.focusedSessionId, "review-1");
	assert.equal(state.focusedSession.id, "review-1");
	assert.equal(state.contexts.find((context) => context.id === "reviewers").boardSections[0].events.length, 1);
	assert.equal(state.contexts.find((context) => context.id === "reviewers").monitors[0].scheduler.status, "running");
});

test("enters and leaves a session without stopping its process", () => {
	const state = loadContextsAppState({ stateDir: makeStateFixture() });
	const entered = enterSession({
		state,
		sessionId: "work-1",
		isPidAlive: (pid) => pid === 42,
		now: NOW,
	});

	assert.equal(entered.focus.sessionId, "work-1");
	assert.equal(entered.session.status, "focused");
	assert.equal(entered.sessions.find((session) => session.id === "review-1").status, "running");

	const left = leaveSession({
		state: { ...state, focus: entered.focus, contexts: entered.contexts },
		sessionId: "work-1",
		background: { pid: 99, rpc: { socket: "session.sock" }, startedAt: NOW },
		prompt: "keep working",
		now: NOW,
	});

	assert.equal(left.focus.sessionId, undefined);
	assert.equal(left.session.status, "running");
	assert.equal(left.session.pid, 99);
	assert.equal(left.session.lastPrompt, "keep working");
	assert.equal(left.shouldKeepProcessRunning, true);
});

test("prepares working session workspace, review, and upload specs", () => {
	const workspace = mkdtempSync(path.join(tmpdir(), "pi-contexts-app-api-ws-"));
	const upload = path.join(tmpdir(), `pi-contexts-app-api-${Date.now()}.txt`);
	writeFileSync(upload, "hi");

	const working = prepareWorkingSession({
		context: { id: "working", defaultBranch: "main" },
		repoUrl: "git@github.com:example/repo.git",
		stateDir: path.join(tmpdir(), "pi-contexts-state"),
		now: NOW,
	});
	assert.equal(working.workspace.branch, "main");
	assert.equal(working.workspace.workspaceIsolation, "shallow-clone");
	assert.equal(working.canStartAutomatically, true);

	const session = {
		id: "work-1",
		contextId: "working",
		workspacePath: workspace,
	};
	const review = prepareSessionReview({
		session,
		baseRef: "origin/main",
		workingDiff: "",
		rangeDiff: "",
		generatedAt: NOW,
	});
	assert.deepEqual(review.commands.map((command) => command.args), [["diff", "HEAD"], ["diff", "origin/main...HEAD"]]);
	assert.equal(review.preview.sources.length, 2);

	const plannedUpload = prepareSessionFileUpload({
		session,
		localPath: upload,
		now: NOW,
	});
	assert.equal(plannedUpload.relativePath, "uploads/2026-06-16T00-00-00.000Z-pi-contexts-app-api-" + path.basename(upload).split("pi-contexts-app-api-")[1]);
	assert.deepEqual(plannedUpload.composerReference, { path: plannedUpload.relativePath, source: "upload" });
});

test("moves a session to another context without changing its workspace identity", () => {
	const state = loadContextsAppState({ stateDir: makeStateFixture() });
	const moved = moveSession({
		state,
		sessionId: "work-1",
		contextId: "reviewers",
		now: NOW,
	});

	assert.equal(moved.fromContextId, "working");
	assert.equal(moved.toContextId, "reviewers");
	assert.equal(moved.session.id, "work-1");
	assert.equal(moved.session.contextId, "reviewers");
	assert.equal(moved.session.piSessionFile, "/tmp/work-1.json");
	assert.equal(moved.contexts.find((context) => context.id === "working").sessions.length, 0);
	assert.ok(moved.contexts.find((context) => context.id === "reviewers").sessions.some((session) => session.id === "work-1"));
});

function makeStateFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-contexts-app-state-"));
	mkdirSync(path.join(root, "contexts"), { recursive: true });
	mkdirSync(path.join(root, "sessions"), { recursive: true });
	mkdirSync(path.join(root, "inboxes"), { recursive: true });
	mkdirSync(path.join(root, "monitors"), { recursive: true });
	mkdirSync(path.join(root, "scheduler"), { recursive: true });
	mkdirSync(path.join(root, "events", "review-inbox"), { recursive: true });
	writeJson(path.join(root, "contexts", "working.json"), {
		kind: "context",
		id: "working",
		name: "Working Context",
	});
	writeJson(path.join(root, "contexts", "reviewers.json"), {
		kind: "context",
		id: "reviewers",
		name: "Reviewers Context",
		board: { sections: [{ id: "needs-review", inboxId: "review-inbox", statuses: ["ready"], limit: 3 }] },
	});
	writeJson(path.join(root, "inboxes", "review-inbox.json"), {
		kind: "inbox",
		id: "review-inbox",
		name: "Review Inbox",
	});
	writeJson(path.join(root, "monitors", "review-monitor.json"), {
		kind: "monitor",
		id: "review-monitor",
		contextId: "reviewers",
		inboxId: "review-inbox",
		enabled: true,
		intervalMs: 300000,
	});
	writeJson(path.join(root, "scheduler", "review-monitor.json"), {
		monitorId: "review-monitor",
		status: "running",
		intervalMs: 300000,
		nextTickAt: "2026-06-16T00:05:00.000Z",
	});
	writeJson(path.join(root, "events", "review-inbox", "evt-1.json"), {
		id: "evt-1",
		inboxId: "review-inbox",
		status: "ready",
		updatedAt: NOW,
	});
	writeJson(path.join(root, "sessions", "work-1.json"), {
		id: "work-1",
		contextId: "working",
		sessionKey: "manual:main",
		status: "running",
		piSessionFile: "/tmp/work-1.json",
		updatedAt: "2026-06-15T00:00:00.000Z",
	});
	writeJson(path.join(root, "sessions", "review-1.json"), {
		id: "review-1",
		contextId: "reviewers",
		sessionKey: "review:1",
		status: "focused",
		pid: 42,
		piSessionFile: "/tmp/review-1.json",
		updatedAt: NOW,
	});
	writeJson(path.join(root, "focus.json"), { sessionId: "review-1", updatedAt: NOW });
	return root;
}

function writeJson(file, value) {
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
