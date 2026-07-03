import { copyFileSync, lstatSync, mkdirSync } from "node:fs";
import path from "node:path";

const DEFAULT_UPLOAD_DIR = "uploads";

export class WorkspaceUploadError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "WorkspaceUploadError";
		this.code = code;
	}
}

export function planWorkspaceUpload(input) {
	const workspaceRoot = realDirectory(input?.workspacePath, "workspacePath");
	const sourcePath = sourceFile(input?.localPath);
	const uploadDir = workspaceRelativeDir(input.targetDir ?? DEFAULT_UPLOAD_DIR);
	const timestamp = timestampPart(input.now);
	const name = safeBasename(path.basename(sourcePath));
	const relativePath = uniqueUploadRelativePath(workspaceRoot, uploadDir, `${timestamp}-${name}`);
	const targetPath = containedWorkspacePath(workspaceRoot, relativePath);

	return {
		workspacePath: workspaceRoot,
		localPath: sourcePath,
		relativePath,
		targetPath,
		composerReference: { path: relativePath, source: "upload" },
	};
}

export function copyFileToWorkspace(input) {
	const plan = input?.targetPath && input?.relativePath ? input : planWorkspaceUpload(input);
	ensureTargetParent(plan.workspacePath, plan.relativePath);
	assertSafeTarget(plan.targetPath);
	copyFileSync(plan.localPath, plan.targetPath);
	return plan;
}

function sourceFile(value) {
	if (typeof value !== "string" || !value.trim()) {
		throw new WorkspaceUploadError("INVALID_SOURCE_FILE", "localPath is required");
	}
	const file = path.resolve(value.trim());
	const metadata = lstat(file, "SOURCE_FILE_NOT_FOUND", `Source file not found: ${file}`);
	if (metadata.isSymbolicLink() || !metadata.isFile()) {
		throw new WorkspaceUploadError("INVALID_SOURCE_FILE", "Source must be a regular file");
	}
	return file;
}

function realDirectory(value, field) {
	if (typeof value !== "string" || !value.trim()) {
		throw new WorkspaceUploadError("INVALID_WORKSPACE", `${field} is required`);
	}
	const directory = path.resolve(value.trim());
	const metadata = lstat(directory, "INVALID_WORKSPACE", `Workspace directory not found: ${directory}`);
	if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
		throw new WorkspaceUploadError("INVALID_WORKSPACE", "Workspace must be a real directory");
	}
	return directory;
}

function workspaceRelativeDir(value) {
	if (typeof value !== "string" || !value.trim()) {
		throw new WorkspaceUploadError("INVALID_TARGET_DIR", "targetDir must be a workspace-relative directory");
	}
	const raw = value.trim().replaceAll("\\", "/");
	if (raw.includes("zellij-drop")) {
		throw new WorkspaceUploadError("INVALID_TARGET_DIR", "Uploads must target the session workspace, not zellij drop directories");
	}
	if (path.posix.isAbsolute(raw) || hasParentTraversal(raw)) {
		throw new WorkspaceUploadError("WORKSPACE_PATH_ESCAPE", "targetDir must stay inside the workspace");
	}
	const parts = raw
		.split("/")
		.filter(Boolean)
		.filter((part) => part !== ".");
	if (!parts.length) {
		throw new WorkspaceUploadError("INVALID_TARGET_DIR", "targetDir must name a workspace directory");
	}
	return parts.join("/");
}

function uniqueUploadRelativePath(workspaceRoot, uploadDir, filename) {
	let candidate = path.posix.join(uploadDir, filename);
	let counter = 2;
	while (pathExists(containedWorkspacePath(workspaceRoot, candidate))) {
		assertSafeTarget(containedWorkspacePath(workspaceRoot, candidate));
		const parsed = path.parse(filename);
		candidate = path.posix.join(uploadDir, `${parsed.name}-${counter}${parsed.ext}`);
		counter += 1;
	}
	return candidate;
}

function containedWorkspacePath(workspaceRoot, relativePath) {
	const target = path.resolve(workspaceRoot, ...relativePath.split("/"));
	const relative = path.relative(workspaceRoot, target);
	if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
		throw new WorkspaceUploadError("WORKSPACE_PATH_ESCAPE", "Upload target must stay inside the workspace");
	}
	return target;
}

function ensureTargetParent(workspaceRoot, relativePath) {
	const parts = relativePath.split("/").slice(0, -1);
	let current = workspaceRoot;
	for (const part of parts) {
		current = path.join(current, part);
		if (pathExists(current)) {
			const metadata = lstat(current, "WORKSPACE_WRITE_FAILED", `Could not inspect upload directory: ${current}`);
			if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
				throw new WorkspaceUploadError("WORKSPACE_PATH_ESCAPE", "Upload path must not traverse symbolic links");
			}
			continue;
		}
		mkdirSync(current);
	}
}

function assertSafeTarget(targetPath) {
	if (!pathExists(targetPath)) return;
	const metadata = lstat(targetPath, "WORKSPACE_WRITE_FAILED", `Could not inspect upload target: ${targetPath}`);
	if (metadata.isSymbolicLink() || metadata.isDirectory()) {
		throw new WorkspaceUploadError("WORKSPACE_PATH_ESCAPE", "Upload target must not be a symbolic link or directory");
	}
}

function safeBasename(value) {
	const cleaned = value
		.trim()
		.replace(/[^a-zA-Z0-9._-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return cleaned || "upload";
}

function timestampPart(value) {
	const raw = typeof value === "string" && value.trim() ? value.trim() : new Date().toISOString();
	return raw.replace(/[^a-zA-Z0-9._-]+/g, "-");
}

function hasParentTraversal(raw) {
	return raw
		.split(/[\\/]+/)
		.some((part) => part === "..");
}

function lstat(target, code, message) {
	try {
		return lstatSync(target);
	} catch {
		throw new WorkspaceUploadError(code, message);
	}
}

function pathExists(target) {
	try {
		lstatSync(target);
		return true;
	} catch {
		return false;
	}
}
