// Local legs of tend_session_files_list + tend_session_file_preview, ported from
// src-tauri/src/tend_file.rs (M4). Remote/SSH legs stay native; this module only
// implements the LOCAL workspace reads. Path-traversal and symlink defenses are
// ported verbatim — they gate what files a renderer can read.

import { openSync, readSync, closeSync, lstatSync, readdirSync } from "node:fs";
import path from "node:path";
import { focusedSessionRequest, AuthzError } from "./tend-authz.mjs";

const DEFAULT_MAX_BYTES = 64 * 1024;
const MAX_PREVIEW_BYTES = 1024 * 1024;
const DEFAULT_LIST_LIMIT = 80;
const MAX_LIST_LIMIT = 500;
const DEFAULT_MAX_SCAN = 2000;
const MAX_SCAN_ENTRIES = 20000;
const SKIP_DIRS = new Set([".git", "node_modules", "target", "dist", ".next", "build", ".turbo"]);

export class FileError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "FileError";
		this.code = code;
	}
}

export function previewSessionFile(request) {
	const session = requireSession(request?.session);
	const workspacePath = requireWorkspacePath(request?.workspacePath ?? session.workspacePath);
	const relativePath = workspaceRelativeFile(request?.relativePath ?? request?.path);
	const maxBytes = maxPreviewBytes(request?.maxBytes);
	if (sshTarget(request, session)) {
		throw new FileError("FILE_PREVIEW_NATIVE_ONLY", "Remote session file previews are native Tauri commands.");
	}
	const preview = readLocalFilePreview(workspacePath, relativePath, maxBytes);
	return filePreviewValue(session, workspacePath, relativePath, preview, maxBytes, timestamp(request?.generatedAt));
}

export function listSessionFiles(request) {
	const session = requireSession(request?.session);
	const workspacePath = requireWorkspacePath(request?.workspacePath ?? session.workspacePath);
	const directory = workspaceRelativeDir(request?.path ?? request?.directory);
	const query = searchQuery(request?.query);
	const limit = listLimit(request?.limit);
	const maxScan = maxScanEntries(request?.maxScan, limit);
	if (sshTarget(request, session)) {
		throw new FileError("FILES_LIST_NATIVE_ONLY", "Remote session file lists are native Tauri commands.");
	}
	const result = readLocalFileList(workspacePath, directory, query, limit, maxScan);
	return fileListValue(session, workspacePath, directory, query, limit, maxScan, result, timestamp(request?.generatedAt));
}

export function previewAuthorizedSessionFile(request, state) {
	return previewSessionFile(authorize(request, state));
}

export function listAuthorizedSessionFiles(request, state) {
	return listSessionFiles(authorize(request, state));
}

function authorize(request, state) {
	// File commands honor the focused session's terminalTransport (falling back to
	// the top-level state.transport), matching terminal/upload.
	try {
		return focusedSessionRequest(request, state, [], ["terminalTransport"]);
	} catch (error) {
		if (error instanceof AuthzError) {
			throw new FileError(error.code, error.message);
		}
		throw error;
	}
}

// --- local preview ------------------------------------------------------------

function readLocalFilePreview(workspacePath, relativePath, maxBytes) {
	const workspace = localWorkspaceDirectory(workspacePath);
	rejectSymlinkParents(workspace, relativePath);
	const target = containedWorkspacePath(workspace, relativePath);
	let metadata;
	try {
		metadata = lstatSync(target);
	} catch {
		throw new FileError("FILE_NOT_FOUND", `Workspace file not found: ${relativePath}`);
	}
	if (metadata.isSymbolicLink() || !metadata.isFile()) {
		throw new FileError("INVALID_FILE_PATH", "Workspace file must be a regular file");
	}
	let fd;
	try {
		fd = openSync(target, "r");
	} catch (error) {
		throw new FileError("FILE_PREVIEW_FAILED", `Could not open workspace file: ${error.message}`);
	}
	try {
		const chunk = Buffer.allocUnsafe(maxBytes);
		let read = 0;
		while (read < maxBytes) {
			const n = readSync(fd, chunk, read, maxBytes - read, read);
			if (n === 0) break;
			read += n;
		}
		return { targetPath: target, sizeBytes: metadata.size, bytes: chunk.subarray(0, read) };
	} catch (error) {
		throw new FileError("FILE_PREVIEW_FAILED", `Could not read workspace file: ${error.message}`);
	} finally {
		closeSync(fd);
	}
}

// --- local list ---------------------------------------------------------------

function readLocalFileList(workspacePath, directory, query, limit, maxScan) {
	const workspace = localWorkspaceDirectory(workspacePath);
	const target = localDirectoryTarget(workspace, directory);
	if (query === "") {
		return listLocalDirectory(workspace, target, limit, maxScan);
	}
	return searchLocalDirectory(workspace, target, query, limit, maxScan);
}

function localDirectoryTarget(workspaceRoot, directory) {
	if (directory === "") return workspaceRoot;
	rejectSymlinkParents(workspaceRoot, directory);
	const target = containedWorkspacePath(workspaceRoot, directory);
	let metadata;
	try {
		metadata = lstatSync(target);
	} catch {
		throw new FileError("FILE_NOT_FOUND", `Workspace directory not found: ${directory}`);
	}
	if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
		throw new FileError("INVALID_FILE_PATH", "Workspace path must be a real directory");
	}
	return target;
}

function listLocalDirectory(workspaceRoot, target, limit, maxScan) {
	const entries = [];
	let scannedEntries = 0;
	let truncated = false;
	let names;
	try {
		names = readdirSync(target);
	} catch (error) {
		throw new FileError("FILE_LIST_FAILED", `Could not read workspace directory: ${error.message}`);
	}
	for (const name of names) {
		if (scannedEntries >= maxScan) {
			truncated = true;
			break;
		}
		scannedEntries += 1;
		const fileEntry = localFileEntry(workspaceRoot, path.join(target, name));
		if (fileEntry) entries.push(fileEntry);
	}
	sortEntries(entries);
	if (entries.length > limit) {
		entries.length = limit;
		truncated = true;
	}
	return { entries, scannedEntries, truncated };
}

function searchLocalDirectory(workspaceRoot, target, query, limit, maxScan) {
	const needle = query.toLowerCase();
	const stack = [target];
	const entries = [];
	let scannedEntries = 0;
	let truncated = false;

	while (stack.length > 0) {
		const directory = stack.pop();
		let childNames;
		try {
			childNames = readdirSync(directory);
		} catch (error) {
			throw new FileError("FILE_LIST_FAILED", `Could not read workspace directory: ${error.message}`);
		}
		// Rust sorts children by path then iterates in reverse (stack semantics).
		const children = childNames.map((name) => path.join(directory, name)).sort();
		for (let i = children.length - 1; i >= 0; i -= 1) {
			if (scannedEntries >= maxScan) {
				truncated = true;
				stack.length = 0;
				break;
			}
			scannedEntries += 1;
			const childPath = children[i];
			const fileEntry = localFileEntry(workspaceRoot, childPath);
			if (!fileEntry) continue;
			if (fileEntry.kind === "directory") {
				stack.push(childPath);
			}
			if (fileEntry.relativePath.toLowerCase().includes(needle)) {
				entries.push(fileEntry);
			}
		}
	}
	sortEntries(entries);
	if (entries.length > limit) {
		entries.length = limit;
		truncated = true;
	}
	return { entries, scannedEntries, truncated };
}

function localFileEntry(workspaceRoot, entryPath) {
	let metadata;
	try {
		metadata = lstatSync(entryPath);
	} catch (error) {
		throw new FileError("FILE_LIST_FAILED", `Could not inspect workspace entry: ${error.message}`);
	}
	if (metadata.isSymbolicLink()) return null;
	const isDir = metadata.isDirectory();
	const isFile = metadata.isFile();
	if (!isDir && !isFile) return null;
	const relativePath = workspaceRelativeFromPath(workspaceRoot, entryPath);
	const name = relativePath.split("/").pop();
	if (isDir && name !== undefined && shouldSkipDir(name)) {
		return null;
	}
	return {
		relativePath,
		kind: isDir ? "directory" : "file",
		sizeBytes: isFile ? metadata.size : null,
	};
}

// --- output shapes ------------------------------------------------------------

function filePreviewValue(session, workspacePath, relativePath, preview, maxBytes, generatedAt) {
	const [isBinary, content] = previewContent(preview.bytes);
	return {
		sessionId: stringField(session, "id"),
		contextId: stringField(session, "contextId"),
		workspacePath,
		relativePath,
		targetPath: preview.targetPath,
		generatedAt,
		sizeBytes: preview.sizeBytes,
		previewBytes: preview.bytes.length,
		maxBytes,
		truncated: preview.sizeBytes > maxBytes,
		isBinary,
		content,
	};
}

function fileListValue(session, workspacePath, directory, query, limit, maxScan, result, generatedAt) {
	return {
		sessionId: stringField(session, "id"),
		contextId: stringField(session, "contextId"),
		workspacePath,
		path: directory,
		query,
		mode: query === "" ? "browse" : "search",
		generatedAt,
		limit,
		maxScan,
		scannedEntries: result.scannedEntries,
		truncated: result.truncated,
		entries: result.entries.map(fileEntryValue),
	};
}

function fileEntryValue(entry) {
	const name = entry.relativePath.split("/").pop() ?? entry.relativePath;
	return {
		kind: entry.kind,
		relativePath: entry.relativePath,
		name,
		parentPath: parentRelativePath(entry.relativePath),
		sizeBytes: entry.sizeBytes,
	};
}

function previewContent(bytes) {
	if (bytes.includes(0)) {
		return [true, ""];
	}
	return [false, bytes.toString("utf8")];
}

// --- validation (ported verbatim from tend_file.rs) ---------------------------

function requireSession(session) {
	if (!isPlainObject(session) || stringField(session, "id") === undefined || stringField(session, "contextId") === undefined) {
		throw new FileError("INVALID_SESSION", "Context session record is invalid");
	}
	return session;
}

function requireWorkspacePath(value) {
	const trimmed = typeof value === "string" ? value.trim() : "";
	if (!trimmed) {
		throw new FileError("INVALID_WORKSPACE", "workspacePath is required");
	}
	if (trimmed.includes("\0")) {
		throw new FileError("INVALID_WORKSPACE", "workspacePath must not contain null bytes");
	}
	return trimmed;
}

function workspaceRelativeFile(value) {
	const raw = typeof value === "string" ? value.trim() : "";
	if (!raw) {
		throw new FileError("INVALID_FILE_PATH", "relativePath is required");
	}
	if (raw.includes("\0") || raw.includes("\n") || raw.includes("\r")) {
		throw new FileError("INVALID_FILE_PATH", "relativePath must be a single workspace-relative path");
	}
	const normalized = raw.replaceAll("\\", "/");
	if (normalized.startsWith("/") || hasParentTraversal(normalized)) {
		throw new FileError("WORKSPACE_PATH_ESCAPE", "relativePath must stay inside the workspace");
	}
	const parts = normalized.split("/").filter((part) => part !== "" && part !== ".");
	if (parts.length === 0) {
		throw new FileError("INVALID_FILE_PATH", "relativePath must name a workspace file");
	}
	return parts.join("/");
}

function workspaceRelativeDir(value) {
	const raw = typeof value === "string" ? value.trim() : "";
	if (raw === "" || raw === ".") return "";
	if (raw.includes("\0") || raw.includes("\n") || raw.includes("\r")) {
		throw new FileError("INVALID_FILE_PATH", "path must be a single workspace-relative directory");
	}
	const normalized = raw.replaceAll("\\", "/");
	if (normalized.startsWith("/") || hasParentTraversal(normalized)) {
		throw new FileError("WORKSPACE_PATH_ESCAPE", "path must stay inside the workspace");
	}
	const parts = normalized.split("/").filter((part) => part !== "" && part !== ".");
	return parts.join("/");
}

function searchQuery(value) {
	const query = typeof value === "string" ? value.trim() : "";
	if (query.includes("\0") || query.includes("\n") || query.includes("\r")) {
		throw new FileError("INVALID_FILE_QUERY", "query must be a single line");
	}
	if ([...query].length > 200) {
		throw new FileError("INVALID_FILE_QUERY", "query must be 200 characters or fewer");
	}
	return query;
}

function listLimit(value) {
	if (value == null) return DEFAULT_LIST_LIMIT;
	const limit = asU64(value);
	if (limit === undefined) {
		throw new FileError("INVALID_LIST_LIMIT", "limit must be an integer");
	}
	if (limit < 1 || limit > MAX_LIST_LIMIT) {
		throw new FileError("INVALID_LIST_LIMIT", "limit must be between 1 and 500");
	}
	return limit;
}

function maxScanEntries(value, limit) {
	if (value == null) return Math.max(DEFAULT_MAX_SCAN, limit);
	const maxScan = asU64(value);
	if (maxScan === undefined) {
		throw new FileError("INVALID_MAX_SCAN", "maxScan must be an integer");
	}
	if (maxScan < limit || maxScan > MAX_SCAN_ENTRIES) {
		throw new FileError("INVALID_MAX_SCAN", "maxScan must be at least limit and no more than 20000");
	}
	return maxScan;
}

function maxPreviewBytes(value) {
	if (value == null) return DEFAULT_MAX_BYTES;
	const bytes = asU64(value);
	if (bytes === undefined) {
		throw new FileError("INVALID_MAX_BYTES", "maxBytes must be an integer");
	}
	if (bytes < 1024 || bytes > MAX_PREVIEW_BYTES) {
		throw new FileError("INVALID_MAX_BYTES", "maxBytes must be between 1024 and 1048576");
	}
	return bytes;
}

function localWorkspaceDirectory(value) {
	const absolute = path.resolve(value);
	let metadata;
	try {
		metadata = lstatSync(absolute);
	} catch {
		throw new FileError("INVALID_WORKSPACE", `Workspace directory not found: ${absolute}`);
	}
	if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
		throw new FileError("INVALID_WORKSPACE", "Workspace must be a real directory");
	}
	return absolute;
}

function containedWorkspacePath(workspaceRoot, relativePath) {
	const target = path.resolve(workspaceRoot, ...relativePath.split("/"));
	const relative = path.relative(workspaceRoot, target);
	if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
		throw new FileError("WORKSPACE_PATH_ESCAPE", "relativePath must stay inside the workspace");
	}
	return target;
}

function rejectSymlinkParents(workspaceRoot, relativePath) {
	let current = workspaceRoot;
	const parts = relativePath.split("/");
	for (const part of parts.slice(0, Math.max(parts.length - 1, 0))) {
		current = path.join(current, part);
		let metadata;
		try {
			metadata = lstatSync(current);
		} catch {
			throw new FileError("FILE_NOT_FOUND", `Workspace file not found: ${relativePath}`);
		}
		if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
			throw new FileError("WORKSPACE_PATH_ESCAPE", "Workspace file path must not traverse symbolic links");
		}
	}
}

function workspaceRelativeFromPath(workspaceRoot, target) {
	const relative = path.relative(workspaceRoot, target);
	if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
		throw new FileError("WORKSPACE_PATH_ESCAPE", "Workspace entry must stay inside the workspace");
	}
	const parts = relative.split(path.sep).filter((part) => part !== "" && part !== ".");
	if (parts.length === 0) {
		throw new FileError("WORKSPACE_PATH_ESCAPE", "Workspace entry must stay inside the workspace");
	}
	return parts.join("/");
}

function sshTarget(request, session) {
	const target = firstString([
		request?.sshTarget,
		session?.sshTarget,
		request?.transport?.target,
		request?.transport?.sshTarget,
		session?.terminalTransport?.target,
	]);
	if (target === undefined) return undefined;
	if (target.startsWith("-") || target.includes("\n") || target.includes("\r")) {
		throw new FileError("INVALID_SSH_TARGET", "sshTarget must be a plain host or user@host");
	}
	return target;
}

// --- helpers ------------------------------------------------------------------

function shouldSkipDir(name) {
	return SKIP_DIRS.has(name);
}

function sortEntries(entries) {
	entries.sort((left, right) => {
		const leftKey = entrySortKey(left);
		const rightKey = entrySortKey(right);
		if (leftKey[0] !== rightKey[0]) return leftKey[0] - rightKey[0];
		if (leftKey[1] < rightKey[1]) return -1;
		if (leftKey[1] > rightKey[1]) return 1;
		if (left.relativePath < right.relativePath) return -1;
		if (left.relativePath > right.relativePath) return 1;
		return 0;
	});
}

function entrySortKey(entry) {
	return [entry.kind === "directory" ? 0 : 1, entry.relativePath.toLowerCase()];
}

function parentRelativePath(relativePath) {
	const index = relativePath.lastIndexOf("/");
	return index >= 0 ? relativePath.slice(0, index) : null;
}

function firstString(values) {
	for (const value of values) {
		if (typeof value === "string") {
			const trimmed = value.trim();
			if (trimmed) return trimmed;
		}
	}
	return undefined;
}

function asU64(value) {
	if (typeof value !== "number" || !Number.isInteger(value) || value < 0) return undefined;
	return value;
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

function timestamp(value) {
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (trimmed) return trimmed;
	}
	return "now";
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
