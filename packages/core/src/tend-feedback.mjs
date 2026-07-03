// Local leg of tend_session_feedback, ported from src-tauri/src/tend_feedback.rs
// (the feedback spine, Spec A of docs/review-surfaces-plan.md; M4).
//
// One command, one ledger format, one delivery path for both review surfaces.
// Feedback is durable-first, prompt-second: the full payload is persisted to the
// session workspace `.pi/review-feedback/` (with the same symlink guards Rust
// uses) and the RPC prompt is a one-line pointer delivered through the one-shot
// `tend send` CLI. Delivery failure is NOT a command failure — the ledger is the
// source of truth. The remote (SSH stdin-stream) persist + delivery legs stay
// native; this module implements the LOCAL profile only.

import { lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { appendRecord, makeRecord } from "./journal-core.mjs";
import { focusedSessionRequest, AuthzError } from "./tend-authz.mjs";

const DEFAULT_TEND_COMMAND = "tend";
const MAX_ITEMS = 200;
const MIN_ITEMS = 1;
const MAX_ITEM_TEXT = 10_000;
const MAX_PAYLOAD_BYTES = 256 * 1024;

const ALLOWED_SOURCES = ["code-review", "doc", "ask"];
const ALLOWED_KINDS = ["comment", "answer", "check"];

export class FeedbackError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "FeedbackError";
		this.code = code;
	}
}

/**
 * Authorize + persist + deliver, driving the real `tend send` runner. The
 * contract's local handler calls this. Remote requests never reach here (the
 * contract's remote guard throws FEEDBACK_NATIVE_ONLY first), so this is the
 * LOCAL profile leg only.
 */
export function postAuthorizedSessionFeedback(request, state, env = process.env) {
	const authorized = authorize(request, state);
	return postSessionFeedback(authorized, spawnSendRunner(env), env);
}

/**
 * The command body, with the delivery runner injected so tests can script a send
 * failure without spawning. Order matters (Spec A):
 *  1. session/workspace/transport already canonical (caller ran authz).
 *  2. validate the feedback payload (counts, text length, total bytes, enums).
 *  3. persist the ledger record (local).
 *  4. deliver the one-line prompt via `tend send` — best effort.
 *  5. respond { recordPath, delivered, deliveryError? }.
 *  6. fail-soft append feedback_posted (+ ask_answered) journal lines.
 */
export function postSessionFeedback(request, runner, env = process.env) {
	const session = requireSession(request?.session);
	const sessionId = stringField(session, "id");
	const contextId = stringField(session, "contextId");
	const workspacePath = requireWorkspacePath(request?.session?.workspacePath ?? request?.workspacePath);

	const feedback = requireFeedback(request?.feedback);
	const source = normalizeSource(feedback.source);
	const items = validateItems(feedback.items);
	const itemCount = items.length;

	const postedAt = timestamp(request?.postedAt);
	const fileName = feedbackFileName(sessionId, postedAt, itemCount);

	const record = {
		kind: "tend-review-feedback",
		sessionId,
		contextId,
		workspacePath,
		source,
		postedAt,
		feedback,
	};

	const body = jsonPretty(record);
	if (Buffer.byteLength(body) > MAX_PAYLOAD_BYTES) {
		throw new FeedbackError(
			"FEEDBACK_PAYLOAD_TOO_LARGE",
			`feedback payload is ${Buffer.byteLength(body)} bytes; limit is ${MAX_PAYLOAD_BYTES} bytes`,
		);
	}

	const recordPath = persistLocalFeedbackRecord(workspacePath, fileName, body);

	const relative = `.pi/review-feedback/${fileName}`;
	const line = deliveryLine(itemCount, relative);
	const delivery = deliverFeedbackPrompt(sessionId, line, runner, env, request);

	appendFeedbackJournal(request, sessionId, contextId, source, itemCount, relative, postedAt, env);
	appendAskAnsweredJournal(request, sessionId, contextId, items, postedAt, env);

	const response = { recordPath };
	if (delivery.ok) {
		response.delivered = true;
	} else {
		response.delivered = false;
		response.deliveryError = delivery.message;
	}
	return response;
}

function authorize(request, state) {
	try {
		return focusedSessionRequest(request, state, [], ["reviewTransport", "terminalTransport"]);
	} catch (error) {
		if (error instanceof AuthzError) {
			throw new FeedbackError(error.code, error.message);
		}
		throw error;
	}
}

// --- validation ---------------------------------------------------------------

function requireFeedback(value) {
	if (!isPlainObject(value)) {
		throw new FeedbackError("INVALID_FEEDBACK", "feedback object is required");
	}
	return value;
}

function normalizeSource(value) {
	const source = typeof value === "string" ? value.trim() : "";
	if (!source) {
		throw new FeedbackError("INVALID_FEEDBACK_SOURCE", "feedback.source is required");
	}
	if (!ALLOWED_SOURCES.includes(source)) {
		throw new FeedbackError("INVALID_FEEDBACK_SOURCE", `feedback.source must be one of ${ALLOWED_SOURCES.join(", ")}`);
	}
	return source;
}

function validateItems(value) {
	if (!Array.isArray(value)) {
		throw new FeedbackError("INVALID_FEEDBACK_ITEMS", "feedback.items must be an array");
	}
	if (value.length < MIN_ITEMS || value.length > MAX_ITEMS) {
		throw new FeedbackError(
			"INVALID_FEEDBACK_ITEMS",
			`feedback.items must hold between ${MIN_ITEMS} and ${MAX_ITEMS} items (got ${value.length})`,
		);
	}
	for (const item of value) {
		const kind = typeof item?.kind === "string" ? item.kind.trim() : "";
		if (!kind) {
			throw new FeedbackError("INVALID_FEEDBACK_ITEM_KIND", "feedback item kind is required");
		}
		if (!ALLOWED_KINDS.includes(kind)) {
			throw new FeedbackError("INVALID_FEEDBACK_ITEM_KIND", `feedback item kind must be one of ${ALLOWED_KINDS.join(", ")}`);
		}
		if (typeof item.text === "string" && Buffer.byteLength(item.text) > MAX_ITEM_TEXT) {
			throw tooLongError();
		}
		const freeform = item?.answer?.freeform;
		if (typeof freeform === "string" && Buffer.byteLength(freeform) > MAX_ITEM_TEXT) {
			throw tooLongError();
		}
	}
	return value;
}

function tooLongError() {
	return new FeedbackError("FEEDBACK_ITEM_TOO_LONG", `feedback item text must be at most ${MAX_ITEM_TEXT} characters`);
}

// --- delivery -----------------------------------------------------------------

function deliveryLine(itemCount, relativePath) {
	return `Human review feedback (${itemCount} items) recorded at ${relativePath}. Read it now and address each item; anchors reference file:line ranges in your working diff and block ids in your published review docs. Republish affected docs marking addressed items.`;
}

/**
 * Deliver the prompt through the one-shot `tend send <sessionId> <line>` CLI.
 * Returns { ok: false, message } (never a command failure) when the send could
 * not be delivered. The runner is injectable so tests observe the exact argv.
 */
function deliverFeedbackPrompt(sessionId, line, runner, env, request) {
	const program = resolveTendCommand(env);
	const plan = {
		command: program,
		args: ["send", sessionId, line],
		env: localEnvEntries(request),
	};
	let output;
	try {
		output = runner.run(plan);
	} catch (error) {
		return { ok: false, message: error?.message ?? String(error) };
	}
	if (!output || output.success !== true) {
		const message = firstNonEmpty([output?.stderr?.trim(), output?.stdout?.trim()]) ?? "tend send failed";
		return { ok: false, message };
	}
	return { ok: true };
}

function spawnSendRunner(baseEnv) {
	return {
		run(plan) {
			const env = { ...baseEnv };
			for (const [key, value] of plan.env) env[key] = value;
			const result = spawnSync(plan.command, plan.args, { encoding: "utf8", env });
			if (result.error) {
				return { success: false, stdout: "", stderr: `Could not run tend command: ${result.error.message}` };
			}
			return {
				success: result.status === 0,
				stdout: typeof result.stdout === "string" ? result.stdout : "",
				stderr: typeof result.stderr === "string" ? result.stderr : "",
			};
		},
	};
}

function resolveTendCommand(env) {
	const override = typeof env?.PI_TEND_BOARD_COMMAND === "string" ? env.PI_TEND_BOARD_COMMAND.trim() : "";
	return override || DEFAULT_TEND_COMMAND;
}

function localEnvEntries(request) {
	const stateDir = typeof request?.stateDir === "string" ? request.stateDir.trim() : "";
	return stateDir ? [["PI_TEND_HOME", stateDir]] : [];
}

// --- persistence --------------------------------------------------------------

function persistLocalFeedbackRecord(workspacePath, fileName, body) {
	const workspace = localWorkspaceDirectory(workspacePath);
	const piDir = path.join(workspace, ".pi");
	rejectSymlink(piDir);
	try {
		mkdirSync(piDir, { recursive: true });
	} catch (error) {
		throw new FeedbackError("FEEDBACK_WRITE_FAILED", `Could not create .pi directory: ${error.message}`);
	}
	const feedbackDir = path.join(piDir, "review-feedback");
	rejectSymlink(feedbackDir);
	try {
		mkdirSync(feedbackDir, { recursive: true });
	} catch (error) {
		throw new FeedbackError("FEEDBACK_WRITE_FAILED", `Could not create review feedback directory: ${error.message}`);
	}
	const target = path.join(feedbackDir, fileName);
	try {
		writeFileSync(target, `${body}\n`);
	} catch (error) {
		throw new FeedbackError("FEEDBACK_WRITE_FAILED", `Could not write feedback record: ${error.message}`);
	}
	return target;
}

function rejectSymlink(target) {
	let metadata;
	try {
		metadata = lstatSync(target);
	} catch {
		return;
	}
	if (metadata.isSymbolicLink()) {
		throw new FeedbackError("FEEDBACK_STORE_UNSAFE", "review feedback store must not be a symlink");
	}
}

// --- journal (fail-soft, LOCAL only) ------------------------------------------

function appendFeedbackJournal(request, sessionId, contextId, source, itemCount, relativePath, postedAt, env) {
	const dir = localJournalDir(request, env);
	if (!dir) return;
	try {
		const record = makeRecord({
			kind: "feedback_posted",
			actor: { type: "user" },
			sessionId,
			contextId,
			data: { source, items: itemCount, recordPath: relativePath },
			now: postedAt,
		});
		appendRecord(dir, record);
	} catch {
		// Fail-soft: the journal is a delta stream, never the source of truth.
	}
}

function appendAskAnsweredJournal(request, sessionId, contextId, items, postedAt, env) {
	const docId = stringField(request?.feedback, "docId");
	if (!docId) return;

	const blockIds = [];
	for (const item of items) {
		const isAnswer = typeof item?.kind === "string" && item.kind.trim() === "answer";
		if (!isAnswer) continue;
		const blockIdRaw = item?.anchor?.blockId;
		const blockId = typeof blockIdRaw === "string" ? blockIdRaw.trim() : "";
		if (!blockId) continue;
		if (!blockIds.includes(blockId)) blockIds.push(blockId);
	}
	if (blockIds.length === 0) return;

	const dir = localJournalDir(request, env);
	if (!dir) return;

	for (const blockId of blockIds) {
		try {
			const record = makeRecord({
				kind: "ask_answered",
				actor: { type: "user" },
				sessionId,
				contextId,
				data: { askId: `${docId}#${blockId}`, docId },
				now: postedAt,
			});
			appendRecord(dir, record);
		} catch {
			// Fail-soft.
		}
	}
}

/**
 * The `<stateDir>/journal` dir for a LOCAL profile: the `stateDir` request field,
 * else `<HOME>/.pi/tend`. Returns null when the request addresses a remote
 * profile (remote journal writes belong to the devbox runtime).
 */
function localJournalDir(request, env) {
	if (isRemoteRequest(request)) return null;
	const raw = stringField(request, "stateDir") ?? defaultStateDir(env);
	if (hasParentTraversal(raw)) return null;
	return path.join(path.resolve(raw), "journal");
}

function isRemoteRequest(request) {
	const sshTarget = typeof request?.sshTarget === "string" ? request.sshTarget.trim() : "";
	if (sshTarget) return true;
	const target = typeof request?.transport?.target === "string" ? request.transport.target.trim() : "";
	return Boolean(target);
}

// --- shared helpers -----------------------------------------------------------

function feedbackFileName(sessionId, postedAt, itemCount) {
	return `${safeComponent(sessionId)}-${safeComponent(postedAt)}-${itemCount}items.json`;
}

function safeComponent(value) {
	const sanitized = [...value]
		.map((ch) => (/[a-zA-Z0-9._-]/.test(ch) ? ch.toLowerCase() : "-"))
		.join("")
		.replace(/^-+|-+$/g, "");
	return sanitized || "value";
}

function requireWorkspacePath(value) {
	const trimmed = typeof value === "string" ? value.trim() : "";
	if (!trimmed) {
		throw new FeedbackError("INVALID_REQUEST", "workspacePath is required");
	}
	if (trimmed.includes("\0")) {
		throw new FeedbackError("INVALID_WORKSPACE_PATH", "workspacePath must not contain null bytes");
	}
	return trimmed;
}

function localWorkspaceDirectory(value) {
	const absolute = path.resolve(value);
	let metadata;
	try {
		metadata = lstatSync(absolute);
	} catch {
		throw new FeedbackError("INVALID_WORKSPACE", `Workspace directory not found: ${absolute}`);
	}
	if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
		throw new FeedbackError("INVALID_WORKSPACE", "Workspace must be a real directory");
	}
	return absolute;
}

function requireSession(session) {
	if (!isPlainObject(session) || stringField(session, "id") === undefined || stringField(session, "contextId") === undefined) {
		throw new FeedbackError("INVALID_SESSION", "Context session record is invalid");
	}
	return session;
}

function defaultStateDir(env) {
	const home = typeof env?.HOME === "string" && env.HOME ? env.HOME : ".";
	return path.join(home, ".pi", "tend");
}

function timestamp(value) {
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (trimmed) return trimmed;
	}
	return `${Math.floor(Date.now() / 1000)}Z`;
}

function jsonPretty(value) {
	return JSON.stringify(value, null, 2);
}

function firstNonEmpty(candidates) {
	for (const candidate of candidates) {
		if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
	}
	return undefined;
}

function stringField(value, field) {
	const raw = value?.[field];
	if (typeof raw !== "string") return undefined;
	const trimmed = raw.trim();
	return trimmed ? trimmed : undefined;
}

function hasParentTraversal(raw) {
	return raw.split(/[\\/]+/).some((part) => part === "..");
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
