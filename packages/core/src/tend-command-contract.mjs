import path from "node:path";
import { latestCursor, readRecords } from "./journal-core.mjs";
import {
	closeContextSession,
	runMonitorRuntime,
	scaffoldContext,
	startWorkingContextSession,
} from "./tend-cli-delegate.mjs";
import {
	enterSession,
	leaveSession,
	loadContextsAppState,
	moveSession,
	prepareSessionFileUpload,
	prepareSessionReview,
	prepareWorkingSession,
} from "./tend-app-api.mjs";

export const TEND_COMMANDS = [
	{
		name: "tend_board_get",
		kind: "read",
		description: "Load the context board, focused session, sessions, inboxes, and board sections.",
		handler: tendBoardGet,
	},
	{
		name: "tend_session_enter",
		kind: "write-state",
		description: "Focus an existing context session without stopping any other live session.",
		handler: tendSessionEnter,
	},
	{
		name: "tend_session_detach",
		kind: "write-state",
		description: "Return from a focused session to the board while keeping the Pi process running.",
		handler: tendSessionDetach,
	},
	{
		name: "tend_session_move",
		kind: "write-state",
		description: "Move a context session to another context without moving its workspace.",
		handler: tendSessionMove,
	},
	{
		name: "tend_session_close",
		kind: "write-remote",
		description: "Stop a session from the board (kill its process, mark closed) or archive an already-terminal one.",
		handler: tendNativeSessionCloseOnly,
	},
	{
		name: "tend_scaffold",
		kind: "write-remote",
		description: "Create a new context as an editable code recipe by delegating to `tend scaffold`. Native Tauri only for remote targets.",
		handler: tendScaffold,
	},
	{
		name: "tend_working_session_prepare",
		kind: "plan",
		description: "Resolve branch and shallow-clone workspace metadata for a manual working context run.",
		handler: tendWorkingSessionPrepare,
	},
	{
		name: "tend_working_session_start",
		kind: "write-remote",
		description: "Create/reuse and start a manual Working Context session through the Pi tend runtime. Native Tauri only.",
		handler: tendNativeWorkingSessionStartOnly,
	},
	{
		name: "tend_monitor_runtime",
		kind: "write-remote",
		description: "Run monitor runtime operator actions through the Pi tend runtime. Native Tauri only.",
		handler: tendNativeMonitorRuntimeOnly,
	},
	{
		name: "tend_session_review_prepare",
		kind: "plan",
		description: "Plan git diff commands and package review preview data for a session workspace.",
		handler: tendSessionReviewPrepare,
	},
	{
		name: "tend_session_review_snapshot",
		kind: "read-workspace",
		description: "Read git diffs from a session workspace and package review preview data. Native Tauri only.",
		handler: tendNativeReviewSnapshotOnly,
	},
	{
		name: "tend_session_review_decide",
		kind: "write-workspace",
		description: "Record an approve/reject decision against the exact focused-session diff hash. Native Tauri only.",
		handler: tendNativeReviewDecisionOnly,
	},
	{
		name: "tend_session_upload_prepare",
		kind: "plan",
		description: "Plan a safe local-file upload into a session workspace.",
		handler: tendSessionUploadPrepare,
	},
	{
		name: "tend_session_upload_transfer",
		kind: "write-remote",
		description: "Transfer a local file into a remote Pi context session workspace. Native Tauri only.",
		handler: tendNativeUploadTransferOnly,
	},
	{
		name: "tend_session_files_list",
		kind: "read-workspace",
		description: "Browse or search bounded workspace-relative files for a Pi context session. Native Tauri only.",
		handler: tendNativeFilesListOnly,
	},
	{
		name: "tend_session_file_preview",
		kind: "read-workspace",
		description: "Read a bounded workspace-relative file preview for a Pi context session. Native Tauri only.",
		handler: tendNativeFilePreviewOnly,
	},
	{
		name: "tend_session_terminal_attach",
		kind: "session",
		description: "Attach a live PTY to a Pi context session. Native Tauri only.",
		handler: tendNativeTerminalOnly,
	},
	{
		name: "tend_session_terminal_write",
		kind: "session",
		description: "Write input to a live Pi context session terminal. Native Tauri only.",
		handler: tendNativeTerminalOnly,
	},
	{
		name: "tend_session_terminal_resize",
		kind: "session",
		description: "Resize a live Pi context session terminal. Native Tauri only.",
		handler: tendNativeTerminalOnly,
	},
	{
		name: "tend_session_terminal_close",
		kind: "session",
		description: "Explicitly close a live Pi context session terminal. Native Tauri only.",
		handler: tendNativeTerminalOnly,
	},
	{
		name: "tend_journal_get",
		kind: "read",
		description: "Read journal records from a cursor (the durable event spine tail).",
		handler: tendJournalGet,
	},
	{
		name: "tend_session_feedback",
		kind: "write-remote",
		description: "Persist anchored human review feedback to the session workspace and deliver a one-line prompt. Native Tauri only.",
		handler: tendNativeFeedbackOnly,
	},
];

const COMMANDS_BY_NAME = new Map(TEND_COMMANDS.map((command) => [command.name, command]));

export function listTendCommands() {
	return TEND_COMMANDS.map(({ name, kind, description }) => ({ name, kind, description }));
}

export function dispatchTendCommand(name, request = {}) {
	const command = COMMANDS_BY_NAME.get(requireCommandName(name));
	if (!command) {
		return ipcError("UNKNOWN_COMMAND", `Unknown tend command: ${name}`);
	}
	try {
		return ipcSuccess(command.handler(normalizeRequest(request)));
	} catch (error) {
		return ipcError(error?.code ?? "TEND_COMMAND_FAILED", error?.message ?? String(error));
	}
}

export function ipcSuccess(data) {
	return { ok: true, data };
}

export function ipcError(code, message) {
	return {
		ok: false,
		code: typeof code === "string" && code.trim() ? code.trim() : "TEND_COMMAND_FAILED",
		message: typeof message === "string" && message.trim() ? message.trim() : "Tend command failed",
	};
}

function tendBoardGet(request) {
	return loadContextsAppState(request);
}

function tendSessionEnter(request) {
	return enterSession({
		state: request.state,
		sessionId: request.sessionId,
		now: request.now,
		isPidAlive: alivePidPredicate(request.alivePids),
	});
}

function tendSessionDetach(request) {
	return leaveSession({
		state: request.state,
		sessionId: request.sessionId,
		background: request.background,
		prompt: request.prompt,
		now: request.now,
	});
}

function tendSessionMove(request) {
	return moveSession({
		state: request.state,
		sessionId: request.sessionId ?? request.id,
		contextId: request.contextId ?? request.targetContextId,
		now: request.now,
	});
}

function tendWorkingSessionPrepare(request) {
	return prepareWorkingSession(request);
}

// M4b: the LOCAL leg of these four `tend`-shelling commands is handled in
// @tend/core (tend-cli-delegate.mjs), matching the Rust natives argv-for-argv.
// A request with an SSH target still belongs to the native remote transport, so
// each handler re-throws its original *_NATIVE_ONLY error before delegating.
function requestIsRemote(request) {
	const sshTarget = typeof request?.sshTarget === "string" ? request.sshTarget.trim() : "";
	if (sshTarget) return true;
	const transportTarget =
		request?.transport && typeof request.transport.target === "string" ? request.transport.target.trim() : "";
	return Boolean(transportTarget);
}

function nativeOnly(code, message) {
	const error = new Error(message);
	error.code = code;
	throw error;
}

function tendNativeWorkingSessionStartOnly(request) {
	if (requestIsRemote(request)) {
		nativeOnly("WORKING_SESSION_START_NATIVE_ONLY", "Working Context session starts are native Tauri commands.");
	}
	return startWorkingContextSession(request);
}

function tendNativeMonitorRuntimeOnly(request) {
	if (requestIsRemote(request)) {
		nativeOnly("MONITOR_RUNTIME_NATIVE_ONLY", "Monitor runtime actions are native Tauri commands.");
	}
	return runMonitorRuntime(request);
}

function tendNativeSessionCloseOnly(request) {
	if (requestIsRemote(request)) {
		nativeOnly(
			"SESSION_CLOSE_NATIVE_ONLY",
			"Board-level session close/archive is a native Tauri command (it kills processes).",
		);
	}
	return closeContextSession(request);
}

function tendScaffold(request) {
	if (requestIsRemote(request)) {
		nativeOnly("SCAFFOLD_NATIVE_ONLY", "Context scaffolds for remote targets are native Tauri commands.");
	}
	return scaffoldContext(request);
}

function tendSessionReviewPrepare(request) {
	return prepareSessionReview(request);
}

function tendNativeReviewSnapshotOnly() {
	const error = new Error("Session review snapshots are native Tauri commands.");
	error.code = "REVIEW_SNAPSHOT_NATIVE_ONLY";
	throw error;
}

function tendNativeReviewDecisionOnly() {
	const error = new Error("Session review decisions are native Tauri commands.");
	error.code = "REVIEW_DECISION_NATIVE_ONLY";
	throw error;
}

function tendSessionUploadPrepare(request) {
	return prepareSessionFileUpload(request);
}

function tendNativeUploadTransferOnly() {
	const error = new Error("Remote session uploads are native Tauri commands.");
	error.code = "UPLOAD_TRANSFER_NATIVE_ONLY";
	throw error;
}

function tendNativeFilesListOnly() {
	const error = new Error("Session file lists are native Tauri commands.");
	error.code = "FILES_LIST_NATIVE_ONLY";
	throw error;
}

function tendNativeFilePreviewOnly() {
	const error = new Error("Session file previews are native Tauri commands.");
	error.code = "FILE_PREVIEW_NATIVE_ONLY";
	throw error;
}

function tendNativeTerminalOnly() {
	const error = new Error("Pi session terminals are native Tauri commands.");
	error.code = "TERMINAL_NATIVE_ONLY";
	throw error;
}

function tendNativeFeedbackOnly() {
	const error = new Error("Session feedback posting is a native Tauri command.");
	error.code = "FEEDBACK_NATIVE_ONLY";
	throw error;
}

function tendJournalGet(request) {
	const stateDir = typeof request.stateDir === "string" ? request.stateDir.trim() : "";
	if (!stateDir) {
		const error = new Error("tend_journal_get requires a stateDir to locate the journal.");
		error.code = "JOURNAL_STATE_DIR_REQUIRED";
		throw error;
	}
	if (request.latest) {
		// Anchor a tail point without reading history: the cursor at the journal's
		// current end, from which the next append is visible.
		return { records: [], cursor: latestCursor(path.join(stateDir, "journal")), hasMore: false };
	}
	return readRecords(path.join(stateDir, "journal"), { cursor: request.cursor, limit: request.limit });
}

function alivePidPredicate(alivePids) {
	const pids = new Set(Array.isArray(alivePids) ? alivePids.filter(Number.isInteger) : []);
	return (pid) => pids.has(pid);
}

function normalizeRequest(value) {
	if (value == null) return {};
	if (isPlainObject(value)) return value;
	throw new TypeError("request object is required");
}

function requireCommandName(value) {
	if (typeof value !== "string" || !value.trim()) {
		throw new TypeError("command name is required");
	}
	return value.trim();
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
