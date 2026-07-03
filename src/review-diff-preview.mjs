// The unified-diff parser lives in app/diff-doc.js (one core for the review
// view, the DSL v2 diff block, and this node-side packaging) — re-exported
// here so existing consumers keep their import path. Identity is test-locked.
import { fnv64Hex as hashDiff } from "../agent/extensions/fnv-core.mjs";
import { displayPath, parseUnifiedDiff } from "../app/diff-doc.js";

export { parseUnifiedDiff };

const DEFAULT_TRUNCATE_BYTES = 512 * 1024;

export class ReviewDiffPreviewError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "ReviewDiffPreviewError";
		this.code = code;
	}
}

export function planReviewDiffCommands(input = {}) {
	const cwd = requireWorkspacePath(input.workspacePath);
	const commands = [
		{
			id: "working-tree",
			cwd,
			args: ["diff", "HEAD"],
		},
	];
	const baseRef = optionalBaseRef(input.baseRef);
	if (baseRef) {
		commands.push({
			id: "branch-range",
			cwd,
			args: ["diff", `${baseRef}...HEAD`],
		});
	}
	return commands;
}

export function buildSessionDiffPreview(input = {}) {
	const session = requireSession(input.session);
	const workspacePath = requireWorkspacePath(input.workspacePath ?? session.workspacePath);
	const generatedAt = timestamp(input.generatedAt);
	const baseRef = optionalBaseRef(input.baseRef);
	const sources = [
		buildDiffSource({
			id: "working-tree",
			kind: "working-tree",
			title: "Working tree",
			baseRef: "HEAD",
			headRef: "WORKTREE",
			diff: input.workingDiff ?? "",
			truncateBytes: input.truncateBytes,
		}),
	];
	if (baseRef) {
		sources.push(
			buildDiffSource({
				id: "branch-range",
				kind: "branch-range",
				title: `vs ${baseRef}`,
				baseRef,
				headRef: "HEAD",
				diff: input.rangeDiff ?? "",
				truncateBytes: input.truncateBytes,
			}),
		);
	}

	return {
		sessionId: session.id,
		contextId: session.contextId,
		workspacePath,
		generatedAt,
		sources,
		reviewGate: buildReviewGate({ session, sources }),
	};
}

export function buildDiffSource(input = {}) {
	const id = requireString(input.id, "id");
	const kind = requireString(input.kind, "kind");
	const title = requireString(input.title, "title");
	const baseRef = requireString(input.baseRef, "baseRef");
	const headRef = requireString(input.headRef, "headRef");
	const truncateBytes = normalizeTruncateBytes(input.truncateBytes);
	const rawDiff = typeof input.diff === "string" ? input.diff : "";
	const truncated = Buffer.byteLength(rawDiff) > truncateBytes;
	const diff = truncated ? clampUtf8(rawDiff, truncateBytes) : rawDiff;
	const parsed = parseUnifiedDiff(diff);
	const files = parsed.files.map((file, index) => summarizeDiffFile(file, index));

	return {
		id,
		kind,
		title,
		baseRef,
		headRef,
		diff,
		diffHash: hashDiff(diff),
		truncated,
		files,
		navigation: buildSourceNavigation(files),
		totals: files.reduce(
			(acc, file) => ({
				files: acc.files + 1,
				additions: acc.additions + file.additions,
				deletions: acc.deletions + file.deletions,
				binaryFiles: acc.binaryFiles + (file.isBinary ? 1 : 0),
			}),
			{ files: 0, additions: 0, deletions: 0, binaryFiles: 0 },
		),
	};
}

export function selectUnifiedDiffFile(parsed, filePath) {
	if (!isPlainObject(parsed) || !Array.isArray(parsed.files)) {
		throw new ReviewDiffPreviewError("INVALID_DIFF", "Parsed diff must contain a files array");
	}
	const requested = requireString(filePath, "filePath").replace(/^[ab]\//, "");
	const exact = parsed.files.find((file) => file.path === requested);
	if (exact) return exact;
	return (
		parsed.files.find(
			(file) =>
				requested.endsWith(file.path) ||
				file.path.endsWith(requested) ||
				requested.endsWith(`/${file.path}`),
		) ?? null
	);
}

function summarizeDiffFile(file, index) {
	const oldPath = file.oldPath ?? file.renameFrom ?? null;
	const newPath = file.newPath ?? file.renameTo ?? null;
	const path = displayPath({ oldPath, newPath });
	const firstChangedLine = firstChangedDiffLine(file.lines);
	return {
		path,
		displayPath: oldPath && newPath && oldPath !== newPath ? `${oldPath} -> ${newPath}` : path,
		previewPath: newPath ?? oldPath,
		anchor: fileAnchor(index, path),
		oldPath,
		newPath,
		status: diffStatus({ ...file, oldPath, newPath }),
		additions: file.additions,
		deletions: file.deletions,
		changeCount: file.additions + file.deletions,
		firstChangedLine,
		isBinary: file.isBinary,
	};
}

function buildSourceNavigation(files) {
	const changedFiles = files.filter((file) => file.changeCount > 0 || file.isBinary);
	return {
		fileCount: files.length,
		changedFileCount: changedFiles.length,
		firstChangedAnchor: changedFiles[0]?.anchor ?? null,
		anchors: files.map((file) => file.anchor),
	};
}

function buildReviewGate({ session, sources }) {
	return {
		mode: "human-gated",
		sessionId: session.id,
		posting: {
			githubReview: "blocked",
			reason: "requires-explicit-human-approval",
		},
		annotations: {
			mode: "local-draft",
			drafts: [],
		},
		decision: {
			requiredFields: ["sessionId", "sourceId", "expectedDiffHash"],
			sourceIds: sources.map((source) => source.id),
		},
	};
}

function firstChangedDiffLine(lines) {
	for (const line of lines) {
		if (line.kind === "add" || line.kind === "remove") {
			return {
				kind: line.kind,
				oldLineNumber: line.oldLineNumber,
				newLineNumber: line.newLineNumber,
			};
		}
	}
	return null;
}

function fileAnchor(index, path) {
	const safePath = path
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 48);
	return `file-${index + 1}-${safePath || "unknown"}`;
}

function diffStatus(file) {
	if (file.isNew || file.oldPath === null) return "added";
	if (file.isDeleted || file.newPath === null) return "deleted";
	if (file.renameFrom || file.renameTo || file.oldPath !== file.newPath) return "renamed";
	if (file.isBinary) return "binary";
	return "modified";
}






function clampUtf8(value, maxBytes) {
	const buffer = Buffer.from(value);
	return buffer.subarray(0, maxBytes).toString("utf8");
}

function optionalBaseRef(value) {
	if (value == null || value === "") return undefined;
	const ref = requireString(value, "baseRef");
	if (ref.startsWith("-") || ref.includes("..") || /[\s~^:?*[\\\x00-\x1f]/.test(ref)) {
		throw new ReviewDiffPreviewError("INVALID_BASE_REF", "Base ref is not safe for git diff");
	}
	return ref;
}

function normalizeTruncateBytes(value) {
	if (value == null) return DEFAULT_TRUNCATE_BYTES;
	if (!Number.isInteger(value) || value < 1024) {
		throw new ReviewDiffPreviewError("INVALID_TRUNCATE_BYTES", "truncateBytes must be an integer >= 1024");
	}
	return value;
}

function requireWorkspacePath(value) {
	const workspacePath = requireString(value, "workspacePath");
	if (workspacePath.includes("\0")) {
		throw new ReviewDiffPreviewError("INVALID_WORKSPACE_PATH", "workspacePath must not contain null bytes");
	}
	return workspacePath;
}

function requireSession(value) {
	if (!isPlainObject(value) || typeof value.id !== "string" || typeof value.contextId !== "string") {
		throw new ReviewDiffPreviewError("INVALID_SESSION", "Context session record is invalid");
	}
	return value;
}

function requireString(value, field) {
	if (typeof value !== "string" || !value.trim()) {
		throw new ReviewDiffPreviewError("INVALID_REQUEST", `${field} is required`);
	}
	return value.trim();
}

function timestamp(value) {
	if (typeof value === "string" && value.trim()) return value.trim();
	return new Date().toISOString();
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
