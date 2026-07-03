// Local legs of tend_session_review_snapshot + tend_session_review_decide,
// ported from src-tauri/src/tend_review.rs (M4). Remote/SSH git legs stay
// native; this module runs LOCAL `git diff` / `git restore` via spawnSync and
// persists the decision ledger to the workspace `.pi/review-decisions/`.
//
// The preview packaging reuses @tend/core's review-diff-preview (the same core
// the `tend_session_review_prepare` command already uses), so snapshot/decide
// stay byte-consistent with prepare. The exact-diff-hash gate, restore-on-reject
// semantics, and symlink-guarded decision store are ported from the Rust native.

import { lstatSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { prepareSessionReview } from "./tend-app-api.mjs";
import { focusedSessionRequest, AuthzError } from "./tend-authz.mjs";

const DEFAULT_GIT_COMMAND = "git";

export class ReviewError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "ReviewError";
		this.code = code;
	}
}

export function snapshotSessionReview(request) {
	const session = requireSession(request?.session);
	const workspacePath = requireWorkspacePath(request?.workspacePath ?? session.workspacePath);
	const baseRef = optionalBaseRef(request?.baseRef);
	if (isRemoteRequest(request)) {
		throw new ReviewError("REVIEW_SNAPSHOT_NATIVE_ONLY", "Session review snapshots are native Tauri commands.");
	}
	const workingDiff = readLocalDiff(request, workspacePath, "HEAD");
	const rangeDiff = baseRef ? readLocalDiff(request, workspacePath, `${baseRef}...HEAD`) : "";
	return prepareSessionReview({
		session,
		workspacePath,
		baseRef,
		workingDiff,
		rangeDiff: baseRef ? rangeDiff : undefined,
		generatedAt: request?.generatedAt,
		truncateBytes: request?.truncateBytes,
	});
}

export function decideSessionReview(request) {
	const session = requireSession(request?.session);
	const workspacePath = requireWorkspacePath(request?.workspacePath ?? session.workspacePath);
	const decision = normalizeDecision(request?.decision);
	const expectedHash = requiredDiffHash(request?.expectedDiffHash);
	const sourceId = optionalSourceId(request?.sourceId);

	const snapshot = snapshotSessionReview(request);
	const preview = snapshot.preview;
	if (!isPlainObject(preview)) {
		throw new ReviewError("INVALID_REVIEW_PREVIEW", "review snapshot did not include a preview");
	}
	const source = previewSource(preview, sourceId);
	const currentHash = stringField(source, "diffHash");
	if (currentHash === undefined) {
		throw new ReviewError("INVALID_REVIEW_PREVIEW", "review source did not include a diff hash");
	}
	if (currentHash !== expectedHash) {
		throw new ReviewError(
			"STALE_REVIEW_DIFF",
			`Current ${sourceId} diff hash is ${currentHash}, expected ${expectedHash}`,
		);
	}

	const decidedAt = timestamp(request?.decidedAt);
	const fileName = decisionFileName(stringField(session, "id"), sourceId, decision, currentHash, decidedAt);
	const record = {
		kind: "contexts-review-decision",
		sessionId: stringField(session, "id"),
		contextId: stringField(session, "contextId"),
		workspacePath,
		decision,
		sourceId,
		expectedDiffHash: expectedHash,
		diffHash: currentHash,
		decidedAt,
		previewGeneratedAt: stringField(preview, "generatedAt") ?? null,
		totals: source.totals ?? {},
		files: source.files ?? [],
	};
	const recordPath = persistLocalDecisionRecord(workspacePath, fileName, record);
	let restored = false;
	if (decision === "reject") {
		restoreWorkspaceToHead(request, workspacePath);
		restored = true;
	}

	return { decision: record, recordPath, restored, preview };
}

export function snapshotAuthorizedSessionReview(request, state) {
	return snapshotSessionReview(authorize(request, state));
}

export function decideAuthorizedSessionReview(request, state) {
	return decideSessionReview(authorize(request, state));
}

function authorize(request, state) {
	try {
		return focusedSessionRequest(request, state, ["gitCommand"], ["reviewTransport", "terminalTransport"]);
	} catch (error) {
		if (error instanceof AuthzError) {
			throw new ReviewError(error.code, error.message);
		}
		throw error;
	}
}

// --- git (local) --------------------------------------------------------------

function readLocalDiff(request, workspacePath, revision) {
	const git = gitCommand(request);
	const workspace = localWorkspaceDirectory(workspacePath);
	const result = spawnSync(git, ["-C", workspace, "diff", revision], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
	if (result.error) {
		throw new ReviewError("REVIEW_DIFF_FAILED", `Could not run git diff command: ${result.error.message}`);
	}
	if (result.status !== 0) {
		const message = firstNonEmpty([result.stderr?.trim(), result.stdout?.trim()]) ?? "git diff command failed";
		throw new ReviewError("REVIEW_DIFF_FAILED", message);
	}
	return typeof result.stdout === "string" ? result.stdout : "";
}

function restoreWorkspaceToHead(request, workspacePath) {
	const git = gitCommand(request);
	const workspace = localWorkspaceDirectory(workspacePath);
	const args = ["-C", workspace, "restore", "--source=HEAD", "--staged", "--worktree", "."];
	const result = spawnSync(git, args, { encoding: "utf8" });
	if (result.error) {
		throw new ReviewError("REVIEW_RESTORE_FAILED", `Could not run command: ${result.error.message}`);
	}
	if (result.status !== 0) {
		const message = firstNonEmpty([result.stderr?.trim(), result.stdout?.trim()]) ?? "command failed";
		throw new ReviewError("REVIEW_RESTORE_FAILED", message);
	}
}

function gitCommand(request) {
	const raw = typeof request?.gitCommand === "string" ? request.gitCommand.trim() : "";
	const command = raw || DEFAULT_GIT_COMMAND;
	if (command === "" || command.startsWith("-") || command.includes("\n") || command.includes("\r")) {
		throw new ReviewError("INVALID_GIT_COMMAND", "executable override must be a plain executable path or name");
	}
	return command;
}

// --- decision store (local) ---------------------------------------------------

function persistLocalDecisionRecord(workspacePath, fileName, record) {
	const workspace = localWorkspaceDirectory(workspacePath);
	const piDir = path.join(workspace, ".pi");
	rejectSymlink(piDir);
	try {
		mkdirSync(piDir, { recursive: true });
	} catch (error) {
		throw new ReviewError("REVIEW_DECISION_WRITE_FAILED", `Could not create .pi directory: ${error.message}`);
	}
	const decisionDir = path.join(piDir, "review-decisions");
	rejectSymlink(decisionDir);
	try {
		mkdirSync(decisionDir, { recursive: true });
	} catch (error) {
		throw new ReviewError("REVIEW_DECISION_WRITE_FAILED", `Could not create review decision directory: ${error.message}`);
	}
	const target = path.join(decisionDir, fileName);
	let body;
	try {
		body = JSON.stringify(record, null, 2);
	} catch (error) {
		throw new ReviewError("REVIEW_DECISION_WRITE_FAILED", `Could not serialize review decision: ${error.message}`);
	}
	try {
		writeFileSync(target, `${body}\n`);
	} catch (error) {
		throw new ReviewError("REVIEW_DECISION_WRITE_FAILED", `Could not write review decision: ${error.message}`);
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
		throw new ReviewError("REVIEW_DECISION_STORE_UNSAFE", "review decision store must not be a symlink");
	}
}

// --- validation (ported from tend_review.rs) ----------------------------------

function previewSource(preview, sourceId) {
	const sources = Array.isArray(preview?.sources) ? preview.sources : undefined;
	const source = sources?.find((candidate) => stringField(candidate, "id") === sourceId);
	if (!source) {
		throw new ReviewError("REVIEW_SOURCE_NOT_FOUND", `review source not found: ${sourceId}`);
	}
	return source;
}

function normalizeDecision(value) {
	const decision = typeof value === "string" ? value.trim() : "";
	if (!decision) {
		throw new ReviewError("INVALID_REVIEW_DECISION", "decision is required");
	}
	if (decision !== "approve" && decision !== "reject") {
		throw new ReviewError("INVALID_REVIEW_DECISION", "decision must be approve or reject");
	}
	return decision;
}

function requiredDiffHash(value) {
	const hash = typeof value === "string" ? value.trim() : "";
	if (!hash) {
		throw new ReviewError("INVALID_DIFF_HASH", "expectedDiffHash is required");
	}
	if (hash.length !== 16 || !/^[0-9a-fA-F]{16}$/.test(hash)) {
		throw new ReviewError("INVALID_DIFF_HASH", "expectedDiffHash must be a 16 character hex hash");
	}
	return hash;
}

function optionalSourceId(value) {
	const source = (typeof value === "string" ? value.trim() : "") || "working-tree";
	if (
		source.startsWith("-") ||
		source.includes("/") ||
		source.includes("\\") ||
		source.includes("\n") ||
		source.includes("\r")
	) {
		throw new ReviewError("INVALID_REVIEW_SOURCE", "sourceId must be a plain review source id");
	}
	return source;
}

function optionalBaseRef(value) {
	const raw = typeof value === "string" ? value.trim() : "";
	if (!raw) return undefined;
	if (raw.startsWith("-") || raw.includes("..") || /[\s~^:?*[\\\x00-\x1f]/.test(raw)) {
		throw new ReviewError("INVALID_BASE_REF", "Base ref is not safe for git diff");
	}
	return raw;
}

function decisionFileName(sessionId, sourceId, decision, diffHash, decidedAt) {
	return `${safeComponent(sessionId)}-${safeComponent(sourceId)}-${safeComponent(decision)}-${safeComponent(diffHash)}-${safeComponent(decidedAt)}.json`;
}

function safeComponent(value) {
	const sanitized = [...String(value)]
		.map((ch) => (/[a-zA-Z0-9._-]/.test(ch) ? ch.toLowerCase() : "-"))
		.join("")
		.replace(/^-+|-+$/g, "");
	return sanitized || "value";
}

function requireWorkspacePath(value) {
	const trimmed = typeof value === "string" ? value.trim() : "";
	if (!trimmed) {
		throw new ReviewError("INVALID_REQUEST", "workspacePath is required");
	}
	if (trimmed.includes("\0")) {
		throw new ReviewError("INVALID_WORKSPACE_PATH", "workspacePath must not contain null bytes");
	}
	return trimmed;
}

function localWorkspaceDirectory(value) {
	const absolute = path.resolve(value);
	let metadata;
	try {
		metadata = lstatSync(absolute);
	} catch {
		throw new ReviewError("INVALID_WORKSPACE", `Workspace directory not found: ${absolute}`);
	}
	if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
		throw new ReviewError("INVALID_WORKSPACE", "Workspace must be a real directory");
	}
	return absolute;
}

function requireSession(session) {
	if (!isPlainObject(session) || stringField(session, "id") === undefined || stringField(session, "contextId") === undefined) {
		throw new ReviewError("INVALID_SESSION", "Context session record is invalid");
	}
	return session;
}

function isRemoteRequest(request) {
	const sshTarget = typeof request?.sshTarget === "string" ? request.sshTarget.trim() : "";
	if (sshTarget) return true;
	const target = typeof request?.transport?.target === "string" ? request.transport.target.trim() : "";
	return Boolean(target);
}

function timestamp(value) {
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (trimmed) return trimmed;
	}
	return `${Math.floor(Date.now() / 1000)}Z`;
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

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
