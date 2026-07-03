import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import {
	ClonePoolError,
	applyPoolClaim,
	applyPoolRefill,
	clonePoolEnabled,
	clonePoolRecordPath,
	normalizePoolEntry,
	planSessionWorkspaceClaim,
} from "../src/clone-pool.mjs";

const STATE_DIR = "/tmp/pi-context-state";
const NOW = "2026-06-23T00:00:00.000Z";

function workspaceFixture(overrides = {}) {
	return {
		contextId: "working",
		branch: "main",
		workspacePath: path.join(STATE_DIR, "workspaces", "working", "working-manual-main"),
		workspaceBaseDir: path.join(STATE_DIR, "workspaces"),
		...overrides,
	};
}

test("pool is disabled by default and only explicit truthy env flips it on", () => {
	assert.equal(clonePoolEnabled({}), false);
	assert.equal(clonePoolEnabled({ PI_TEND_CLONE_POOL: "" }), false);
	assert.equal(clonePoolEnabled({ PI_TEND_CLONE_POOL: "0" }), false);
	assert.equal(clonePoolEnabled({ PI_TEND_CLONE_POOL: "off" }), false);
	for (const value of ["1", "true", "on", "yes", "TRUE", " Yes "]) {
		assert.equal(clonePoolEnabled({ PI_TEND_CLONE_POOL: value }), true, value);
	}
});

test("disabled pool always misses and emits no refill (direct clone unchanged)", () => {
	const plan = planSessionWorkspaceClaim({
		workspace: workspaceFixture(),
		enabled: false,
		poolEntry: { branch: "main", workspacePath: "/warm/working", readyAt: NOW },
	});
	assert.equal(plan.hit, false);
	assert.equal(plan.enabled, false);
	assert.equal(plan.reason, "pool-disabled");
	assert.equal(plan.workspacePath, workspaceFixture().workspacePath);
	assert.equal(plan.refill, undefined);
	assert.equal(plan.adopt, undefined);
});

test("enabled pool with a matching ready clone hits and adopts it instantly", () => {
	const workspace = workspaceFixture();
	const plan = planSessionWorkspaceClaim({
		workspace,
		enabled: true,
		poolEntry: { branch: "main", workspacePath: "/warm/working/main", readyAt: NOW },
	});

	assert.equal(plan.hit, true);
	assert.equal(plan.reason, "pool-hit");
	// The session still runs in the resolver's computed path; the warm clone is
	// moved into place rather than the session running from the staging dir.
	assert.equal(plan.workspacePath, workspace.workspacePath);
	assert.deepEqual(plan.adopt, { from: "/warm/working/main", to: workspace.workspacePath });
	// A hit always schedules a refill so the NEXT session is fast too.
	assert.equal(plan.refill.contextId, "working");
	assert.equal(plan.refill.branch, "main");
	assert.ok(plan.refill.workspacePath.includes(path.join("clone-pool", "working", "main")));
});

test("enabled but empty pool misses yet still schedules a refill", () => {
	const plan = planSessionWorkspaceClaim({
		workspace: workspaceFixture(),
		enabled: true,
		poolEntry: null,
	});
	assert.equal(plan.hit, false);
	assert.equal(plan.enabled, true);
	assert.equal(plan.reason, "pool-empty");
	assert.equal(plan.adopt, undefined);
	assert.equal(plan.refill.branch, "main");
});

test("a warm clone for a different branch is not adopted but the slot is refilled for the requested branch", () => {
	const workspace = workspaceFixture({ branch: "feature/x", workspacePath: "/ws/working/feature-x" });
	const plan = planSessionWorkspaceClaim({
		workspace,
		enabled: true,
		poolEntry: { branch: "main", workspacePath: "/warm/working/main", readyAt: NOW },
	});
	assert.equal(plan.hit, false);
	assert.equal(plan.reason, "pool-branch-mismatch");
	assert.equal(plan.refill.branch, "feature/x");
});

test("forceNew (Fresh toggle) never adopts a pooled clone but still refills", () => {
	const plan = planSessionWorkspaceClaim({
		workspace: workspaceFixture(),
		enabled: true,
		forceNew: true,
		poolEntry: { branch: "main", workspacePath: "/warm/working/main", readyAt: NOW },
	});
	assert.equal(plan.hit, false);
	assert.equal(plan.reason, "force-new");
	assert.equal(plan.adopt, undefined);
	assert.equal(plan.refill.branch, "main");
});

test("a corrupt or non-ready pool entry degrades to a miss, never a throw", () => {
	for (const bad of [
		{},
		{ branch: "main" },
		{ branch: "main", workspacePath: "/x" },
		{ branch: "main", workspacePath: "/x", readyAt: NOW, status: "cloning" },
		"garbage",
		42,
	]) {
		assert.equal(normalizePoolEntry(bad), null, JSON.stringify(bad));
		const plan = planSessionWorkspaceClaim({ workspace: workspaceFixture(), enabled: true, poolEntry: bad });
		assert.equal(plan.hit, false);
		assert.equal(plan.reason, "pool-empty");
	}
});

test("normalizePoolEntry keeps a well-formed ready entry", () => {
	assert.deepEqual(normalizePoolEntry({ branch: "main", workspacePath: "/warm", readyAt: NOW, status: "ready" }), {
		branch: "main",
		workspacePath: "/warm",
		readyAt: NOW,
	});
	// status is optional and defaults to ready.
	assert.deepEqual(normalizePoolEntry({ branch: "dev", workspacePath: "/warm", readyAt: NOW }), {
		branch: "dev",
		workspacePath: "/warm",
		readyAt: NOW,
	});
});

test("applyPoolClaim clears the slot and applyPoolRefill produces a ready record", () => {
	assert.equal(applyPoolClaim(), null);
	assert.deepEqual(applyPoolRefill({ branch: "main", workspacePath: "/warm/working/main", readyAt: NOW }), {
		branch: "main",
		workspacePath: "/warm/working/main",
		status: "ready",
		readyAt: NOW,
	});
});

test("applyPoolRefill defaults the branch to main and stamps a timestamp", () => {
	const record = applyPoolRefill({ workspacePath: "/warm" });
	assert.equal(record.branch, "main");
	assert.equal(record.status, "ready");
	assert.equal(typeof record.readyAt, "string");
	assert.ok(record.readyAt.length > 0);
});

test("clonePoolRecordPath lands a sanitized per-context file under clone-pool/", () => {
	assert.equal(clonePoolRecordPath(STATE_DIR, "working"), path.join(STATE_DIR, "clone-pool", "working.json"));
	assert.equal(clonePoolRecordPath(STATE_DIR, "Re Viewers!"), path.join(STATE_DIR, "clone-pool", "re-viewers.json"));
});

test("invalid inputs reject with ClonePoolError, protecting the direct path's invariants", () => {
	assert.throws(() => planSessionWorkspaceClaim({ workspace: {} }), ClonePoolError);
	assert.throws(() => planSessionWorkspaceClaim({ workspace: workspaceFixture({ contextId: "" }) }), ClonePoolError);
	assert.throws(() => applyPoolRefill({ workspacePath: "" }), ClonePoolError);
	assert.throws(() => clonePoolRecordPath("", "working"), ClonePoolError);
});
