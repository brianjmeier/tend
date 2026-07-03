import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { dispatchTendCommand, ipcError, ipcSuccess, listTendCommands } from "../src/tend-command-contract.mjs";

const NOW = "2026-06-16T00:00:00.000Z";

test("lists stable contexts command names without old habitat or engine vocabulary", () => {
	const commands = listTendCommands();
	assert.deepEqual(
		commands.map((command) => command.name),
		[
			"tend_board_get",
			"tend_session_enter",
			"tend_session_detach",
			"tend_session_move",
			"tend_session_close",
			"tend_scaffold",
			"tend_working_session_prepare",
			"tend_working_session_start",
			"tend_monitor_runtime",
			"tend_session_review_prepare",
			"tend_session_review_snapshot",
			"tend_session_review_decide",
			"tend_session_upload_prepare",
			"tend_session_upload_transfer",
			"tend_session_files_list",
			"tend_session_file_preview",
			"tend_session_terminal_plan",
		"tend_session_terminal_attach",
			"tend_session_terminal_write",
			"tend_session_terminal_resize",
			"tend_session_terminal_close",
			"tend_journal_get",
			"tend_session_feedback",
			"tend_models",
			"tend_execute_intent",
			"tend_list_prs",
			"tend_session_suggest_name",
			"tend_session_rename",
		],
	);
	assert.ok(commands.every((command) => command.name.startsWith("tend_")));
	assert.ok(commands.every((command) => !/habitat|engine|sidecar/.test(command.name)));
});

test("dispatches board, enter, detach, and move commands through IPC-style envelopes", () => {
	const board = dispatchTendCommand("tend_board_get", { stateDir: makeStateFixture() });
	assert.equal(board.ok, true);
	assert.equal(board.data.summary.sessions, 2);
	assert.equal(board.data.focusedSession.id, "review-1");

	const entered = dispatchTendCommand("tend_session_enter", {
		state: board.data,
		sessionId: "work-1",
		alivePids: [42],
		now: NOW,
	});
	assert.equal(entered.ok, true);
	assert.equal(entered.data.focus.sessionId, "work-1");
	assert.equal(entered.data.session.status, "focused");
	assert.equal(entered.data.sessions.find((session) => session.id === "review-1").status, "running");

	const detached = dispatchTendCommand("tend_session_detach", {
		state: { ...board.data, focus: entered.data.focus, contexts: entered.data.contexts },
		sessionId: "work-1",
		background: { pid: 99, rpc: { socket: "work.sock" } },
		now: NOW,
	});
	assert.equal(detached.ok, true);
	assert.equal(detached.data.focus.sessionId, undefined);
	assert.equal(detached.data.shouldKeepProcessRunning, true);
	assert.equal(detached.data.session.pid, 99);

	const moved = dispatchTendCommand("tend_session_move", {
		state: { ...board.data, focus: detached.data.focus, contexts: detached.data.contexts },
		sessionId: "work-1",
		contextId: "reviewers",
		now: NOW,
	});
	assert.equal(moved.ok, true);
	assert.equal(moved.data.fromContextId, "working");
	assert.equal(moved.data.toContextId, "reviewers");
	assert.equal(moved.data.session.workspacePath, "/tmp/work-1");
});

test("dispatches planning commands for workspaces, review, and uploads", () => {
	const workspace = mkdtempSync(path.join(tmpdir(), "pi-contexts-commands-ws-"));
	const upload = path.join(tmpdir(), `pi-contexts-commands-${Date.now()}.txt`);
	writeFileSync(upload, "hello");

	const working = dispatchTendCommand("tend_working_session_prepare", {
		context: { id: "working", defaultBranch: "main" },
		repoUrl: "git@github.com:example/repo.git",
		stateDir: path.join(tmpdir(), "pi-contexts-state"),
		now: NOW,
	});
	assert.equal(working.ok, true);
	assert.equal(working.data.workspace.workspaceIsolation, "shallow-clone");

	const session = { id: "work-1", contextId: "working", workspacePath: workspace };
	const review = dispatchTendCommand("tend_session_review_prepare", {
		session,
		workspacePath: workspace,
		baseRef: "origin/main",
		workingDiff: "",
		rangeDiff: "",
		generatedAt: NOW,
	});
	assert.equal(review.ok, true);
	assert.deepEqual(review.data.commands.map((command) => command.id), ["working-tree", "branch-range"]);

	const uploadPlan = dispatchTendCommand("tend_session_upload_prepare", {
		session,
		localPath: upload,
		now: NOW,
	});
	assert.equal(uploadPlan.ok, true);
	assert.equal(uploadPlan.data.composerReference.source, "upload");
});

test("serializes unknown commands and domain errors into shared error envelopes", () => {
	assert.deepEqual(ipcSuccess({ value: 1 }), { ok: true, data: { value: 1 } });
	assert.deepEqual(ipcError("NOPE", "nope"), { ok: false, code: "NOPE", message: "nope" });

	const unknown = dispatchTendCommand("terrarium_habitat_run", {});
	assert.equal(unknown.ok, false);
	assert.equal(unknown.code, "UNKNOWN_COMMAND");

	const invalid = dispatchTendCommand("tend_session_review_prepare", {
		session: { id: "work-1", contextId: "working", workspacePath: "/tmp/work" },
		baseRef: "main..evil",
	});
	assert.equal(invalid.ok, false);
	assert.equal(invalid.code, "INVALID_BASE_REF");

	// M4b: the local leg of these commands delegates to the `tend` CLI (covered
	// by tend-cli-delegate.test.mjs against a fake binary). A request carrying an
	// SSH target still belongs to the native remote transport and must re-throw
	// its original *_NATIVE_ONLY error rather than delegate.
	const workingStart = dispatchTendCommand("tend_working_session_start", { sshTarget: "devbox" });
	assert.equal(workingStart.ok, false);
	assert.equal(workingStart.code, "WORKING_SESSION_START_NATIVE_ONLY");

	const monitorRuntime = dispatchTendCommand("tend_monitor_runtime", {
		action: "status",
		transport: { target: "devbox" },
	});
	assert.equal(monitorRuntime.ok, false);
	assert.equal(monitorRuntime.code, "MONITOR_RUNTIME_NATIVE_ONLY");

	const sessionClose = dispatchTendCommand("tend_session_close", { sshTarget: "devbox", sessionId: "s-1" });
	assert.equal(sessionClose.ok, false);
	assert.equal(sessionClose.code, "SESSION_CLOSE_NATIVE_ONLY");

	const scaffold = dispatchTendCommand("tend_scaffold", { id: "x", sshTarget: "devbox" });
	assert.equal(scaffold.ok, false);
	assert.equal(scaffold.code, "SCAFFOLD_NATIVE_ONLY");

	// M4d/M4e: the local leg of these six session-scoped commands now runs in
	// @tend/core (covered by their own test suites against temp workspaces/git
	// repos). A request carrying an SSH target still belongs to the native remote
	// transport and must re-throw its original *_NATIVE_ONLY error.
	const reviewSnapshot = dispatchTendCommand("tend_session_review_snapshot", { sshTarget: "devbox" });
	assert.equal(reviewSnapshot.ok, false);
	assert.equal(reviewSnapshot.code, "REVIEW_SNAPSHOT_NATIVE_ONLY");

	const reviewDecision = dispatchTendCommand("tend_session_review_decide", {
		transport: { target: "devbox" },
	});
	assert.equal(reviewDecision.ok, false);
	assert.equal(reviewDecision.code, "REVIEW_DECISION_NATIVE_ONLY");

	const terminal = dispatchTendCommand("tend_session_terminal_attach", {});
	assert.equal(terminal.ok, false);
	assert.equal(terminal.code, "TERMINAL_NATIVE_ONLY");

	const uploadTransfer = dispatchTendCommand("tend_session_upload_transfer", { sshTarget: "devbox" });
	assert.equal(uploadTransfer.ok, false);
	assert.equal(uploadTransfer.code, "UPLOAD_TRANSFER_NATIVE_ONLY");

	const filesList = dispatchTendCommand("tend_session_files_list", { sshTarget: "devbox" });
	assert.equal(filesList.ok, false);
	assert.equal(filesList.code, "FILES_LIST_NATIVE_ONLY");

	const filePreview = dispatchTendCommand("tend_session_file_preview", { sshTarget: "devbox" });
	assert.equal(filePreview.ok, false);
	assert.equal(filePreview.code, "FILE_PREVIEW_NATIVE_ONLY");

	const feedback = dispatchTendCommand("tend_session_feedback", { sshTarget: "devbox" });
	assert.equal(feedback.ok, false);
	assert.equal(feedback.code, "FEEDBACK_NATIVE_ONLY");
});

function makeStateFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-contexts-command-state-"));
	mkdirSync(path.join(root, "contexts"), { recursive: true });
	mkdirSync(path.join(root, "sessions"), { recursive: true });
	writeJson(path.join(root, "contexts", "working.json"), {
		kind: "context",
		id: "working",
		name: "Working Context",
	});
	writeJson(path.join(root, "contexts", "reviewers.json"), {
		kind: "context",
		id: "reviewers",
		name: "Reviewers Context",
	});
	writeJson(path.join(root, "sessions", "work-1.json"), {
		id: "work-1",
		contextId: "working",
		sessionKey: "manual:main",
		status: "running",
		workspacePath: "/tmp/work-1",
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
