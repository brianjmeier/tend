// Local leg of tend_session_upload_transfer, ported from
// src-tauri/src/tend_upload.rs (M4). The transfer itself is inherently a remote
// (SSH stdin-stream) operation: a LOCAL request carries no ssh target and so is
// rejected with INVALID_SSH_TARGET, exactly as the Rust native does. Remote
// requests keep the native path (guarded by the contract's remote check before
// this module runs). This module ports the request validation + authorized
// rebind so a local request produces the identical coded error.

import { lstatSync } from "node:fs";
import path from "node:path";
import { focusedSessionRequest, AuthzError } from "./tend-authz.mjs";

export class UploadError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "UploadError";
		this.code = code;
	}
}

export function transferSessionFileUpload(request) {
	// remoteUploadPlan requires a valid ssh target — a local request has none, so
	// this throws INVALID_SSH_TARGET before any transfer is attempted, matching the
	// Rust native. The actual SSH stdin transfer stays native (remote leg).
	remoteUploadPlan(request);
	// Unreachable for local requests (remoteUploadPlan always throws without a
	// target); the native transport owns the real transfer.
	throw new UploadError("UPLOAD_TRANSFER_NATIVE_ONLY", "Remote session uploads are native Tauri commands.");
}

export function transferAuthorizedSessionFileUpload(request, state) {
	return transferSessionFileUpload(authorize(request, state));
}

function authorize(request, state) {
	try {
		return focusedSessionRequest(request, state, [], ["uploadTransport", "terminalTransport"]);
	} catch (error) {
		if (error instanceof AuthzError) {
			throw new UploadError(error.code, error.message);
		}
		throw error;
	}
}

function remoteUploadPlan(request) {
	const session = requireSession(request?.session);
	remoteWorkspacePath(request, session);
	sourceFile(request?.localPath);
	workspaceRelativeDir(request?.targetDir ?? "uploads");
	// ssh_target errors INVALID_SSH_TARGET when absent (the local case).
	sshTarget(request, session);
}

function requireSession(session) {
	if (!isPlainObject(session) || stringField(session, "id") === undefined || stringField(session, "contextId") === undefined) {
		throw new UploadError("INVALID_SESSION", "Context session record is invalid");
	}
	return session;
}

function remoteWorkspacePath(request, session) {
	const raw = firstString([request?.workspacePath, session?.workspacePath]);
	if (raw === undefined) {
		throw new UploadError("INVALID_WORKSPACE", "workspacePath is required");
	}
	if (raw.includes("\n") || raw.includes("\r")) {
		throw new UploadError("INVALID_WORKSPACE", "workspacePath cannot contain newlines");
	}
	if (!raw.startsWith("/") || hasParentTraversal(raw.replaceAll("\\", "/"))) {
		throw new UploadError("WORKSPACE_PATH_ESCAPE", "remote workspacePath must be an absolute path without parent traversal");
	}
	return raw === "/" ? raw : raw.replace(/\/+$/, "");
}

function sourceFile(value) {
	const raw = typeof value === "string" ? value.trim() : "";
	if (!raw) {
		throw new UploadError("INVALID_SOURCE_FILE", "localPath is required");
	}
	const file = path.resolve(raw);
	let metadata;
	try {
		metadata = lstatSync(file);
	} catch {
		throw new UploadError("SOURCE_FILE_NOT_FOUND", `Source file not found: ${file}`);
	}
	if (metadata.isSymbolicLink() || !metadata.isFile()) {
		throw new UploadError("INVALID_SOURCE_FILE", "Source must be a regular file");
	}
	return file;
}

function workspaceRelativeDir(value) {
	const raw = (typeof value === "string" ? value : "").trim().replaceAll("\\", "/");
	if (raw === "") {
		throw new UploadError("INVALID_TARGET_DIR", "targetDir must be a workspace-relative directory");
	}
	if (raw.includes("zellij-drop")) {
		throw new UploadError("INVALID_TARGET_DIR", "Uploads must target the session workspace, not zellij drop directories");
	}
	if (raw.startsWith("/") || hasParentTraversal(raw)) {
		throw new UploadError("WORKSPACE_PATH_ESCAPE", "targetDir must stay inside the workspace");
	}
	const parts = raw.split("/").filter((part) => part !== "" && part !== ".");
	if (parts.length === 0) {
		throw new UploadError("INVALID_TARGET_DIR", "targetDir must name a workspace directory");
	}
	return parts.join("/");
}

function sshTarget(request, session) {
	const target = firstString([
		request?.sshTarget,
		session?.sshTarget,
		request?.transport?.target,
		session?.terminalTransport?.target,
	]);
	if (target === undefined) {
		throw new UploadError("INVALID_SSH_TARGET", "sshTarget is required for remote uploads");
	}
	if (target.startsWith("-") || target.includes("\n") || target.includes("\r")) {
		throw new UploadError("INVALID_SSH_TARGET", "sshTarget must be a plain host or user@host");
	}
	return target;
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
