import path from "node:path";

// Clone-ahead pool: maintain ONE ready shallow clone per context, keyed by
// (contextId, branch), so that "+ New session" can hand over a prepared
// workspace instantly instead of waiting on a fresh clone.
//
// This module is PURE: it decides whether a pending session can claim a ready
// clone and what background refill should follow. It performs no filesystem or
// process work itself; the runtime/CLI executes the descriptors it returns
// (move the pooled dir into place, then re-clone to refill the slot). The
// direct-clone path is always valid — when the pool is disabled, empty, or
// stale, `planSessionWorkspaceClaim` simply reports a miss and the caller falls
// back to the existing clone, unchanged.
//
// The whole feature is opt-in behind `PI_TEND_CLONE_POOL=1` so the default
// truth table stays "direct clone, every time".

const CLONE_POOL_DIRNAME = "clone-pool";
const POOL_ENV_FLAG = "PI_TEND_CLONE_POOL";

export class ClonePoolError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "ClonePoolError";
		this.code = code;
	}
}

// Is the pool enabled? Default OFF. Only the explicit truthy values flip it on
// so an accidental empty/unset env never enables the feature.
export function clonePoolEnabled(env = process.env) {
	const raw = env?.[POOL_ENV_FLAG];
	if (typeof raw !== "string") return false;
	const value = raw.trim().toLowerCase();
	return value === "1" || value === "true" || value === "on" || value === "yes";
}

// Where the per-context pool record lives. Sibling of `workspaces/` under the
// state dir, so it shares the same containment as the live workspaces.
export function clonePoolRecordPath(stateDir, contextId) {
	const dir = requireString(stateDir, "stateDir");
	const id = safeStorageName(requireString(contextId, "contextId"));
	return path.join(path.resolve(dir), CLONE_POOL_DIRNAME, `${id}.json`);
}

// Normalize whatever was read from disk into a predictable entry, or null when
// the slot is empty / malformed / not a ready clone. Tolerant by design: a
// corrupt pool file must never break session creation — it degrades to a miss.
export function normalizePoolEntry(value) {
	if (!isPlainObject(value)) return null;
	const branch = maybeString(value.branch);
	const workspacePath = maybeString(value.workspacePath);
	const readyAt = maybeString(value.readyAt);
	if (!branch || !workspacePath || !readyAt) return null;
	if (value.status !== undefined && value.status !== "ready") return null;
	return { branch, workspacePath, readyAt };
}

// Decide how a pending session should obtain its workspace.
//
// Returns:
//   {
//     hit: boolean,                 // true => instant adopt, false => direct clone
//     enabled: boolean,             // pool feature on?
//     reason: string,               // why hit/miss (for logging + tests)
//     workspacePath: string,        // the path the session should run in
//     adopt?: { from, to },         // (hit) move pooled clone into place
//     refill?: { contextId, branch, workspacePath },  // background re-clone request
//   }
//
// `workspacePath` is ALWAYS the resolver's freshly-computed session path. On a
// hit we additionally emit an `adopt` descriptor renaming the pooled clone to
// that path; the caller does the move and skips the clone. On a miss the caller
// clones directly into `workspacePath` exactly as today.
export function planSessionWorkspaceClaim(input = {}) {
	const workspace = requireWorkspace(input.workspace);
	const enabled = input.enabled ?? clonePoolEnabled(input.env);
	const refillRequest = {
		contextId: workspace.contextId,
		branch: workspace.branch,
		workspacePath: poolStagingPath(workspace),
	};

	if (!enabled) {
		return miss(workspace, false, "pool-disabled", undefined);
	}

	// `forceNew` sessions deliberately want an isolated fresh clone (the "Fresh"
	// toggle). Never hand them a pooled workspace, but still refill the slot so
	// the next normal session is fast.
	if (input.forceNew === true) {
		return miss(workspace, true, "force-new", refillRequest);
	}

	const entry = normalizePoolEntry(input.poolEntry);
	if (!entry) {
		return miss(workspace, true, "pool-empty", refillRequest);
	}
	if (entry.branch !== workspace.branch) {
		// Wrong branch warming the slot: refill it for THIS branch instead.
		return miss(workspace, true, "pool-branch-mismatch", refillRequest);
	}

	return {
		hit: true,
		enabled: true,
		reason: "pool-hit",
		workspacePath: workspace.workspacePath,
		adopt: { from: entry.workspacePath, to: workspace.workspacePath },
		refill: refillRequest,
	};
}

// Pure reducer: the pool slot is now claimed (its clone was moved out), so the
// on-disk record should be cleared until a refill completes.
export function applyPoolClaim() {
	return null;
}

// Pure reducer: a background refill finished. Produce the new pool record to
// persist. `readyAt` defaults to now but is injectable for deterministic tests.
export function applyPoolRefill(input = {}) {
	const branch = normalizeBranch(input.branch);
	const workspacePath = requireString(input.workspacePath, "workspacePath");
	const readyAt = maybeString(input.readyAt) ?? new Date().toISOString();
	return { branch, workspacePath, status: "ready", readyAt };
}

// Staging path where a warm clone lives until claimed. Kept under the pool dir,
// keyed by context + branch so a refill for one branch never clobbers another.
function poolStagingPath(workspace) {
	return path.join(
		path.resolve(workspace.workspaceBaseDir),
		"..",
		CLONE_POOL_DIRNAME,
		safeStorageName(workspace.contextId),
		safeStorageName(workspace.branch),
	);
}

function miss(workspace, enabled, reason, refill) {
	const result = {
		hit: false,
		enabled,
		reason,
		workspacePath: workspace.workspacePath,
	};
	if (refill) result.refill = refill;
	return result;
}

function requireWorkspace(value) {
	if (!isPlainObject(value)) {
		throw new ClonePoolError("INVALID_WORKSPACE", "A resolved workspace is required");
	}
	const contextId = maybeString(value.contextId);
	const branch = maybeString(value.branch);
	const workspacePath = maybeString(value.workspacePath);
	const workspaceBaseDir = maybeString(value.workspaceBaseDir);
	if (!contextId || !branch || !workspacePath || !workspaceBaseDir) {
		throw new ClonePoolError("INVALID_WORKSPACE", "Workspace must include contextId, branch, workspacePath, and workspaceBaseDir");
	}
	return { contextId, branch, workspacePath, workspaceBaseDir };
}

function normalizeBranch(value) {
	const branch = typeof value === "string" && value.trim() ? value.trim() : "main";
	if (hasParentTraversal(branch)) {
		throw new ClonePoolError("INVALID_BRANCH", "Branch must not contain parent traversal");
	}
	return branch;
}

function requireString(value, field) {
	if (typeof value !== "string" || !value.trim()) {
		throw new ClonePoolError("INVALID_REQUEST", `${field} is required`);
	}
	return value.trim();
}

function maybeString(value) {
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function safeStorageName(value) {
	const cleaned = String(value)
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9._-]+/g, "-")
		.replace(/^-+|-+$/g, "");
	return cleaned.slice(0, 80) || "record";
}

function hasParentTraversal(raw) {
	return String(raw)
		.split(/[\\/]+/)
		.some((part) => part === "..");
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
