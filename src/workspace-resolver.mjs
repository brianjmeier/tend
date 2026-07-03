import { homedir } from "node:os";
import path from "node:path";

const DEFAULT_STATE_DIR = path.join(homedir(), ".pi", "tend");
const DEFAULT_REFRESH_POLICY = "clean-only";

export class WorkspaceResolverError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "WorkspaceResolverError";
		this.code = code;
	}
}

export function resolveSessionWorkspace(input) {
	const context = requireContext(input?.context);
	const repoUrl = requireString(input.repoUrl, "repoUrl");
	const branch = normalizeBranch(input.branch ?? context.defaultBranch);
	const sessionKey = normalizeSessionKey(input.sessionKey ?? defaultManualSessionKey(context.id, repoUrl, branch));
	const sessionId = safeStorageName(`${context.id}-${input.forceNew ? `${sessionKey}:run-${timestampPart(input.now)}` : sessionKey}`).slice(0, 120);
	const stateDir = resolveBasePath(input.stateDir ?? DEFAULT_STATE_DIR, process.cwd(), "stateDir");
	const workspaceBaseDir = resolveBasePath(context.workspaceBaseDir ?? path.join(stateDir, "workspaces"), stateDir, "workspaceBaseDir");
	const workspacePath = containedWorkspacePath(workspaceBaseDir, context.id, sessionId);
	const refreshPolicy = normalizeRefreshPolicy(input.workspaceRefreshPolicy ?? context.workspaceRefreshPolicy);

	return {
		contextId: context.id,
		sessionId,
		sessionKey,
		branch,
		repoUrl,
		workspaceBaseDir,
		workspacePath,
		workspaceIsolation: "shallow-clone",
		workspaceRefreshPolicy: refreshPolicy,
	};
}

export function planWorkspaceRefresh(input = {}) {
	const policy = normalizeRefreshPolicy(input.policy);
	const now = typeof input.now === "string" && input.now.trim() ? input.now.trim() : new Date().toISOString();

	if (policy === "never") {
		return refreshResult(policy, "skipped-never", now, {
			reason: "workspace refresh is disabled for this context/session",
		});
	}
	if (input.exists === false) {
		return refreshResult(policy, "cloned", now, { afterHead: maybeString(input.afterHead) });
	}
	if (input.healthy === false) {
		return refreshResult(policy, "failed", now, {
			reason: "workspace is missing a .git directory",
			beforeHead: maybeString(input.beforeHead),
		});
	}
	if (input.running === true) {
		return refreshResult(policy, "skipped-running", now, {
			reason: "workspace is attached to a running context session",
			beforeHead: maybeString(input.beforeHead),
		});
	}
	if (originMismatch(input.origin, input.repoUrl)) {
		return refreshResult(policy, "failed", now, {
			reason: `workspace origin is ${input.origin.trim()}, expected ${input.repoUrl.trim()}`,
			beforeHead: maybeString(input.beforeHead),
		});
	}
	if (input.dirty === true) {
		return refreshResult(policy, "skipped-dirty", now, {
			reason: "workspace has local changes",
			beforeHead: maybeString(input.beforeHead),
		});
	}
	if (typeof input.error === "string" && input.error.trim()) {
		return refreshResult(policy, "failed", now, {
			reason: input.error.trim(),
			beforeHead: maybeString(input.beforeHead),
			afterHead: maybeString(input.afterHead),
		});
	}

	const beforeHead = maybeString(input.beforeHead);
	const afterHead = maybeString(input.afterHead) ?? beforeHead;
	return refreshResult(policy, beforeHead && afterHead && beforeHead !== afterHead ? "fast-forwarded" : "up-to-date", now, {
		beforeHead,
		afterHead,
	});
}

export function refreshBlocksAutomaticStart(refresh) {
	return refresh?.status === "failed";
}

export function defaultManualSessionKey(contextId, repoUrl, branch) {
	return `manual:${requireString(contextId, "contextId")}:${hashText(requireString(repoUrl, "repoUrl"))}:${normalizeBranch(branch)}`;
}

function refreshResult(policy, status, at, details = {}) {
	return {
		policy,
		status,
		at,
		...Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined)),
	};
}

function containedWorkspacePath(baseDir, contextId, sessionId) {
	const base = resolveBasePath(baseDir, process.cwd(), "workspaceBaseDir");
	const target = path.join(base, safeStorageName(contextId), safeStorageName(sessionId));
	const relative = path.relative(base, target);
	if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
		throw new WorkspaceResolverError("WORKSPACE_PATH_ESCAPE", "Workspace path must stay under the workspace base directory");
	}
	return target;
}

function requireContext(value) {
	if (!isPlainObject(value) || typeof value.id !== "string" || !value.id.trim()) {
		throw new WorkspaceResolverError("INVALID_CONTEXT", "Context record with an id is required");
	}
	return value;
}

function normalizeBranch(value) {
	const branch = typeof value === "string" && value.trim() ? value.trim() : "main";
	if (hasParentTraversal(branch)) {
		throw new WorkspaceResolverError("INVALID_BRANCH", "Branch must not contain parent traversal");
	}
	return branch;
}

function normalizeSessionKey(value) {
	const key = requireString(value, "sessionKey");
	if (hasParentTraversal(key)) {
		throw new WorkspaceResolverError("INVALID_SESSION_KEY", "Session key must not contain parent traversal");
	}
	return key;
}

function normalizeRefreshPolicy(value) {
	if (value == null || value === "") return DEFAULT_REFRESH_POLICY;
	if (value === "clean-only" || value === "never") return value;
	throw new WorkspaceResolverError("INVALID_REFRESH_POLICY", "Workspace refresh policy must be clean-only or never");
}

function requireString(value, field) {
	if (typeof value !== "string" || !value.trim()) {
		throw new WorkspaceResolverError("INVALID_REQUEST", `${field} is required`);
	}
	return value.trim();
}

function resolveBasePath(value, baseDir, field) {
	const raw = requireString(value, field);
	if (hasParentTraversal(raw)) {
		throw new WorkspaceResolverError("WORKSPACE_PATH_ESCAPE", `${field} must not contain parent traversal`);
	}
	return path.resolve(path.isAbsolute(raw) ? raw : path.join(baseDir, raw));
}

function originMismatch(origin, repoUrl) {
	return typeof origin === "string" && origin.trim() && typeof repoUrl === "string" && repoUrl.trim() && origin.trim() !== repoUrl.trim();
}

function maybeString(value) {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function timestampPart(value) {
	const raw = typeof value === "string" && value.trim() ? value.trim() : new Date().toISOString();
	return raw.replace(/[^a-zA-Z0-9._-]+/g, "-");
}

function safeStorageName(value) {
	const cleaned = String(value)
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return cleaned.slice(0, 80) || "record";
}

function hashText(value) {
	let hash = 2166136261;
	for (const byte of new TextEncoder().encode(value)) {
		hash ^= byte;
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0).toString(16);
}

function hasParentTraversal(raw) {
	return String(raw)
		.split(/[\\/]+/)
		.some((part) => part === "..");
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
