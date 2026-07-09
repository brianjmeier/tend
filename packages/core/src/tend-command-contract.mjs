import path from "node:path";
import { latestCursor, readRecentRecords, readRecords } from "./journal-core.mjs";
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
import { executeIntent } from "./tend-intent.mjs";
import { listModels } from "./tend-models.mjs";
import { listContextPrs } from "./tend-pr-list.mjs";
import { renameSession } from "./tend-rename.mjs";
import { suggestSessionName } from "./tend-session-name.mjs";
import { loadContextBoardState } from "./context-state-reader.mjs";
import { listAuthorizedSessionFiles, previewAuthorizedSessionFile } from "./tend-session-files.mjs";
import { transferAuthorizedSessionFileUpload } from "./tend-upload-transfer.mjs";
import { postAuthorizedSessionFeedback } from "./tend-feedback.mjs";
import { snapshotAuthorizedSessionReview, decideAuthorizedSessionReview } from "./tend-review.mjs";
import { focusedSessionRequest } from "./tend-authz.mjs";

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
		description: "Read git diffs from a session workspace and package review preview data. Local leg in @tend/core; remote is native Tauri.",
		handler: tendReviewSnapshot,
	},
	{
		name: "tend_session_review_decide",
		kind: "write-workspace",
		description: "Record an approve/reject decision against the exact focused-session diff hash. Local leg in @tend/core; remote is native Tauri.",
		handler: tendReviewDecide,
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
		description: "Transfer a local file into a remote Pi context session workspace. Local leg in @tend/core; remote is native Tauri.",
		handler: tendUploadTransfer,
	},
	{
		name: "tend_session_files_list",
		kind: "read-workspace",
		description: "Browse or search bounded workspace-relative files for a Pi context session. Local leg in @tend/core; remote is native Tauri.",
		handler: tendSessionFilesList,
	},
	{
		name: "tend_session_file_preview",
		kind: "read-workspace",
		description: "Read a bounded workspace-relative file preview for a Pi context session. Local leg in @tend/core; remote is native Tauri.",
		handler: tendSessionFilePreview,
	},
	{
		name: "tend_session_terminal_plan",
		kind: "session",
		description: "Compute the authorized, rehydrated attach request for a session terminal — core decides, the native PTY layer only spawns what this returns.",
		handler: tendSessionTerminalPlan,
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
		description: "Persist anchored human review feedback to the session workspace and deliver a one-line prompt. Local leg in @tend/core; remote is native Tauri.",
		handler: tendSessionFeedback,
	},
	{
		name: "tend_models",
		kind: "read",
		description: "List the models the local `pi` knows about (for the New-context model picker). Local only; remote is native Tauri.",
		handler: tendModels,
	},
	{
		name: "tend_execute_intent",
		kind: "write-state",
		description: "Resolve an allowlisted agent-authored UI intent id to its safe presentation action. Local only; remote is native Tauri.",
		handler: tendExecuteIntent,
	},
	{
		name: "tend_list_prs",
		kind: "read",
		description: "List open pull requests for a context's repo via the local `gh` CLI. Local only; remote (SSH) is native Tauri.",
		handler: tendListPrs,
	},
	{
		name: "tend_session_suggest_name",
		kind: "read",
		description: "Ask the local ollama model for a short kebab-case session name from PR/branch/prompt context. Local only; remote is native Tauri.",
		handler: tendSessionSuggestName,
	},
	{
		name: "tend_session_rename",
		kind: "write-state",
		description: "Atomically rewrite a local session record's name. Local only; remote is declined natively.",
		handler: tendSessionRename,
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
		const result = command.handler(normalizeRequest(request));
		// Most handlers are synchronous and return an envelope directly. A handler
		// that performs a bounded network call (tend_session_suggest_name) returns a
		// Promise; in that case we return a Promise resolving to the envelope so the
		// CLI entry (and any async caller) can await it. Synchronous callers of the
		// other commands are unaffected.
		if (isThenable(result)) {
			return result.then(ipcSuccess).catch(commandFailureEnvelope);
		}
		return ipcSuccess(result);
	} catch (error) {
		return commandFailureEnvelope(error);
	}
}

function commandFailureEnvelope(error) {
	return ipcError(error?.code ?? "TEND_COMMAND_FAILED", error?.message ?? String(error));
}

function isThenable(value) {
	return value != null && typeof value.then === "function";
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

// M4d/M4e: the LOCAL leg of these six session-scoped commands is handled in
// @tend/core. Each loads the trusted board state itself (via
// loadContextBoardState — the same state the Rust loader reads for LOCAL
// requests), rehydrates the authorized session through the ported tend-authz,
// then runs the ported local implementation. A request with an SSH target still
// belongs to the native remote transport, so each handler re-throws its original
// *_NATIVE_ONLY error before touching state.
function loadBoardStateForAuthz(request) {
	return loadContextBoardState(request);
}

function tendSessionTerminalPlan(request) {
	if (requestIsRemote(request)) {
		nativeOnly("TERMINAL_PLAN_NATIVE_ONLY", "Remote terminal attach plans are native Tauri commands.");
	}
	return focusedSessionRequest(request, loadBoardStateForAuthz(request), [], ["terminalTransport"]);
}

function tendSessionFilePreview(request) {
	if (requestIsRemote(request)) {
		nativeOnly("FILE_PREVIEW_NATIVE_ONLY", "Session file previews are native Tauri commands.");
	}
	return previewAuthorizedSessionFile(request, loadBoardStateForAuthz(request));
}

function tendSessionFilesList(request) {
	if (requestIsRemote(request)) {
		nativeOnly("FILES_LIST_NATIVE_ONLY", "Session file lists are native Tauri commands.");
	}
	return listAuthorizedSessionFiles(request, loadBoardStateForAuthz(request));
}

function tendSessionUploadPrepare(request) {
	return prepareSessionFileUpload(request);
}

function tendUploadTransfer(request) {
	if (requestIsRemote(request)) {
		nativeOnly("UPLOAD_TRANSFER_NATIVE_ONLY", "Remote session uploads are native Tauri commands.");
	}
	return transferAuthorizedSessionFileUpload(request, loadBoardStateForAuthz(request));
}

function tendReviewSnapshot(request) {
	if (requestIsRemote(request)) {
		nativeOnly("REVIEW_SNAPSHOT_NATIVE_ONLY", "Session review snapshots are native Tauri commands.");
	}
	return snapshotAuthorizedSessionReview(request, loadBoardStateForAuthz(request));
}

function tendReviewDecide(request) {
	if (requestIsRemote(request)) {
		nativeOnly("REVIEW_DECISION_NATIVE_ONLY", "Session review decisions are native Tauri commands.");
	}
	return decideAuthorizedSessionReview(request, loadBoardStateForAuthz(request));
}

function tendSessionFeedback(request) {
	if (requestIsRemote(request)) {
		nativeOnly("FEEDBACK_NATIVE_ONLY", "Session feedback posting is a native Tauri command.");
	}
	return postAuthorizedSessionFeedback(request, loadBoardStateForAuthz(request));
}

function tendNativeTerminalOnly() {
	const error = new Error("Pi session terminals are native Tauri commands.");
	error.code = "TERMINAL_NATIVE_ONLY";
	throw error;
}

// M4c: five commands with no prior Node implementation, ported from their Rust
// natives (tend_models.rs, tend_intent.rs, tend_pr.rs, tend_name.rs,
// tend_rename.rs). Each is a LOCAL-only leg: a request with an SSH target still
// belongs to the native transport, so the handler re-throws a *_NATIVE_ONLY
// error before running the local implementation, matching the delegated-command
// pattern above.
function tendModels(request) {
	if (requestIsRemote(request)) {
		nativeOnly("MODELS_NATIVE_ONLY", "Model listing is a native Tauri command for remote targets.");
	}
	return listModels(request);
}

function tendExecuteIntent(request) {
	if (requestIsRemote(request)) {
		nativeOnly("INTENT_NATIVE_ONLY", "Intent execution is a native Tauri command for remote targets.");
	}
	return executeIntent(request);
}

function tendListPrs(request) {
	if (requestIsRemote(request)) {
		nativeOnly("LIST_PRS_NATIVE_ONLY", "Remote PR listing is a native Tauri command.");
	}
	return listContextPrs(request);
}

function tendSessionSuggestName(request) {
	if (requestIsRemote(request)) {
		nativeOnly("SUGGEST_NAME_NATIVE_ONLY", "Session name suggestion is a native Tauri command for remote targets.");
	}
	return suggestSessionName(request);
}

function tendSessionRename(request) {
	if (requestIsRemote(request)) {
		nativeOnly("RENAME_NATIVE_ONLY", "Remote session rename is a native Tauri command.");
	}
	return renameSession(request);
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
	if (request.bootstrap) {
		return readRecentRecords(path.join(stateDir, "journal"), { limit: request.limit });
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
