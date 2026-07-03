import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import {
	WorkspaceResolverError,
	defaultManualSessionKey,
	planWorkspaceRefresh,
	refreshBlocksAutomaticStart,
	resolveSessionWorkspace,
} from "../src/workspace-resolver.mjs";

const NOW = "2026-06-16T12:00:00.000Z";
const STATE_DIR = "/tmp/pi-context-state";

test("manual Working Context defaults to main and a shallow-clone workspace under state", () => {
	const plan = resolveSessionWorkspace({
		context: { id: "working" },
		repoUrl: "git@github.com:example/repo.git",
		stateDir: STATE_DIR,
		now: NOW,
	});

	assert.equal(plan.contextId, "working");
	assert.equal(plan.branch, "main");
	assert.equal(plan.workspaceIsolation, "shallow-clone");
	assert.equal(plan.workspaceRefreshPolicy, "clean-only");
	assert.equal(plan.sessionKey, defaultManualSessionKey("working", "git@github.com:example/repo.git", "main"));
	assert.equal(plan.workspacePath, path.join(STATE_DIR, "workspaces", "working", plan.sessionId));
});

test("explicit branch and workspace base are honored without escaping the base", () => {
	const plan = resolveSessionWorkspace({
		context: {
			id: "reviewers",
			defaultBranch: "main",
			workspaceBaseDir: "/var/pi-workspaces",
			workspaceRefreshPolicy: "never",
		},
		branch: "feature/pr-12",
		repoUrl: "https://github.com/example/repo.git",
		sessionKey: "review-pr:12",
		stateDir: STATE_DIR,
		now: NOW,
	});

	assert.equal(plan.branch, "feature/pr-12");
	assert.equal(plan.workspaceRefreshPolicy, "never");
	assert.equal(plan.workspacePath, path.join("/var/pi-workspaces", "reviewers", plan.sessionId));
	assert.ok(plan.workspacePath.startsWith("/var/pi-workspaces/reviewers/"));
});

test("workspace resolver rejects traversal in branch, session key, and base paths", () => {
	assert.throws(
		() =>
			resolveSessionWorkspace({
				context: { id: "working" },
				branch: "../main",
				repoUrl: "repo",
				stateDir: STATE_DIR,
			}),
		(error) => error instanceof WorkspaceResolverError && error.code === "INVALID_BRANCH",
	);
	assert.throws(
		() =>
			resolveSessionWorkspace({
				context: { id: "working" },
				sessionKey: "../bad",
				repoUrl: "repo",
				stateDir: STATE_DIR,
			}),
		(error) => error instanceof WorkspaceResolverError && error.code === "INVALID_SESSION_KEY",
	);
	assert.throws(
		() =>
			resolveSessionWorkspace({
				context: { id: "working", workspaceBaseDir: "../outside" },
				repoUrl: "repo",
				stateDir: STATE_DIR,
			}),
		(error) => error instanceof WorkspaceResolverError && error.code === "WORKSPACE_PATH_ESCAPE",
	);
});

test("reused clean workspace can refresh and records fast-forward result", () => {
	const refresh = planWorkspaceRefresh({
		policy: "clean-only",
		exists: true,
		healthy: true,
		dirty: false,
		running: false,
		repoUrl: "repo",
		origin: "repo",
		beforeHead: "abc",
		afterHead: "def",
		now: NOW,
	});

	assert.deepEqual(refresh, {
		policy: "clean-only",
		status: "fast-forwarded",
		at: NOW,
		beforeHead: "abc",
		afterHead: "def",
	});
	assert.equal(refreshBlocksAutomaticStart(refresh), false);
});

test("dirty and running workspaces are preserved under clean-only policy", () => {
	const dirty = planWorkspaceRefresh({
		policy: "clean-only",
		exists: true,
		healthy: true,
		dirty: true,
		beforeHead: "abc",
		now: NOW,
	});
	const running = planWorkspaceRefresh({
		policy: "clean-only",
		exists: true,
		healthy: true,
		running: true,
		beforeHead: "abc",
		now: NOW,
	});

	assert.equal(dirty.status, "skipped-dirty");
	assert.equal(dirty.reason, "workspace has local changes");
	assert.equal(running.status, "skipped-running");
	assert.equal(running.reason, "workspace is attached to a running context session");
});

test("failed refresh blocks automatic start", () => {
	const missingGit = planWorkspaceRefresh({
		policy: "clean-only",
		exists: true,
		healthy: false,
		now: NOW,
	});
	const wrongOrigin = planWorkspaceRefresh({
		policy: "clean-only",
		exists: true,
		healthy: true,
		origin: "wrong",
		repoUrl: "repo",
		now: NOW,
	});

	assert.equal(missingGit.status, "failed");
	assert.equal(wrongOrigin.status, "failed");
	assert.equal(refreshBlocksAutomaticStart(missingGit), true);
	assert.equal(refreshBlocksAutomaticStart(wrongOrigin), true);
});

test("never policy skips refresh without blocking automatic start", () => {
	const refresh = planWorkspaceRefresh({
		policy: "never",
		exists: true,
		healthy: false,
		dirty: true,
		now: NOW,
	});

	assert.equal(refresh.status, "skipped-never");
	assert.equal(refreshBlocksAutomaticStart(refresh), false);
});
