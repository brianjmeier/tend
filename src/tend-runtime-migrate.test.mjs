/**
 * Pin the portable islands → tend state migration (`migrateIslandsState`,
 * surfaced as `tend migrate`).
 *
 * Confirmed product choice: provisioning MIGRATES an existing `~/.pi/islands`
 * tree into `~/.pi/tend` rather than starting fresh. The migration must:
 *  - rename the top-level record dirs (islands→contexts, harbors→sources,
 *    bridges→monitors, docks→inboxes) and copy everything else verbatim
 *    (scheduler, sessions, …),
 *  - rewrite `kind` values and the renamed fields inside each JSON record,
 *  - PRESERVE the `islandKind` value `"ui"` (only its key becomes contextKind),
 *  - never touch session identity fields, and
 *  - be non-destructive (source survives) and idempotent (re-run overwrites).
 */

import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { migrateIslandsState } from "../tools/tend-runtime.mjs";

function writeJson(file, value) {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function readJson(file) {
	return JSON.parse(readFileSync(file, "utf8"));
}

function buildOldIslandsTree(from) {
	// islands/ → contexts/ : an island record with islandId + islandKind "ui".
	writeJson(path.join(from, "islands", "working.json"), {
		kind: "island",
		id: "working",
		islandId: "working",
		islandKind: "ui",
		name: "Builders",
		board: { islands: ["working", "reviewers"] },
	});
	// harbors/ → sources/ : a harbor with mainland "github".
	writeJson(path.join(from, "harbors", "gh.json"), {
		kind: "harbor",
		id: "gh",
		harborId: "gh",
		mainland: "github",
	});
	// bridges/ → monitors/ : a bridge with bridgeId + mainland + a route action.
	writeJson(path.join(from, "bridges", "prs.json"), {
		kind: "bridge",
		id: "prs",
		bridgeId: "prs",
		islandId: "working",
		mainland: "github",
		sourceIsland: "working",
		routes: [{ action: "island_session", target: "working" }],
	});
	// docks/ → inboxes/ : a dock record.
	writeJson(path.join(from, "docks", "in.json"), {
		kind: "dock",
		id: "in",
		dockId: "in",
		islandId: "working",
	});
	// sessions/ : copied verbatim, session identity fields untouched.
	writeJson(path.join(from, "sessions", "s1.json"), {
		id: "s1",
		islandId: "working",
		sessionKey: "manual:working:abc:main",
		session: { tmux: "pi-s1", island: "working" },
		dockEvent: { dockId: "in", eventId: "e1", bridgeId: "prs", type: "pr" },
		status: "running",
	});
	// scheduler/ : copied verbatim.
	writeJson(path.join(from, "scheduler", "prs.json"), {
		bridgeId: "prs",
		status: "running",
		intervalMs: 60000,
	});
	// focus.json : top-level file copied verbatim.
	writeJson(path.join(from, "focus.json"), { sessionId: "s1" });
}

test("migrateIslandsState rewrites dirs, kinds and fields while preserving ui + sessions", () => {
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-migrate-"));
	const from = path.join(root, "islands");
	const to = path.join(root, "tend");
	try {
		buildOldIslandsTree(from);

		const result = migrateIslandsState({ from, to });
		assert.equal(result.migrated, true);
		assert.ok(result.records >= 6, `expected records migrated, got ${result.records}`);

		// Dir renames.
		assert.ok(existsSync(path.join(to, "contexts")), "contexts/ dir");
		assert.ok(existsSync(path.join(to, "sources")), "sources/ dir");
		assert.ok(existsSync(path.join(to, "monitors")), "monitors/ dir");
		assert.ok(existsSync(path.join(to, "inboxes")), "inboxes/ dir");
		// Old dir names must NOT reappear under `to`.
		assert.ok(!existsSync(path.join(to, "islands")), "no islands/ dir");
		assert.ok(!existsSync(path.join(to, "harbors")), "no harbors/ dir");
		assert.ok(!existsSync(path.join(to, "bridges")), "no bridges/ dir");
		assert.ok(!existsSync(path.join(to, "docks")), "no docks/ dir");

		// context record: kind + fields rewritten, "ui" value preserved.
		const ctx = readJson(path.join(to, "contexts", "working.json"));
		assert.equal(ctx.kind, "context");
		assert.equal(ctx.contextId, "working");
		assert.equal(ctx.contextKind, "ui", "islandKind:'ui' value must be preserved under contextKind");
		assert.ok(!("islandId" in ctx), "islandId key removed");
		assert.ok(!("islandKind" in ctx), "islandKind key removed");
		// board array key islands → contexts, values untouched.
		assert.deepEqual(ctx.board.contexts, ["working", "reviewers"]);
		assert.ok(!("islands" in ctx.board), "board.islands key renamed");

		// source record: kind + mainland → sourceType.
		const src = readJson(path.join(to, "sources", "gh.json"));
		assert.equal(src.kind, "source");
		assert.equal(src.sourceId, "gh");
		assert.equal(src.sourceType, "github");
		assert.ok(!("mainland" in src), "mainland key renamed");

		// monitor record: kind + bridgeId + sourceIsland + route action rewritten.
		const mon = readJson(path.join(to, "monitors", "prs.json"));
		assert.equal(mon.kind, "monitor");
		assert.equal(mon.monitorId, "prs");
		assert.equal(mon.contextId, "working");
		assert.equal(mon.sourceType, "github");
		assert.equal(mon.sourceContext, "working");
		assert.equal(mon.routes[0].action, "context_session", "route action island_session → context_session");

		// inbox record.
		const inbox = readJson(path.join(to, "inboxes", "in.json"));
		assert.equal(inbox.kind, "inbox");
		assert.equal(inbox.inboxId, "in");
		assert.equal(inbox.contextId, "working");

		// sessions/ copied under same dir name; identity fields untouched, but
		// the plain islandId key is still rewritten to contextId.
		const session = readJson(path.join(to, "sessions", "s1.json"));
		assert.equal(session.contextId, "working");
		assert.equal(session.sessionKey, "manual:working:abc:main", "sessionKey untouched");
		assert.deepEqual(session.session, { tmux: "pi-s1", island: "working" }, "session object untouched");
		// A routed session's dockEvent ref must become inboxEvent (inner ids migrated),
		// or completing a migrated session orphans its originating inbox event.
		assert.ok(!("dockEvent" in session), "dockEvent key renamed");
		assert.deepEqual(
			session.inboxEvent,
			{ inboxId: "in", eventId: "e1", monitorId: "prs", type: "pr" },
			"dockEvent -> inboxEvent with inner dockId/bridgeId migrated",
		);

		// scheduler/ copied verbatim under same dir name (fields still rewritten).
		const scheduler = readJson(path.join(to, "scheduler", "prs.json"));
		assert.equal(scheduler.monitorId, "prs");
		assert.equal(scheduler.intervalMs, 60000);

		// focus.json top-level file copied.
		assert.deepEqual(readJson(path.join(to, "focus.json")), { sessionId: "s1" });

		// Non-destructive: source tree still present and unchanged.
		assert.ok(existsSync(path.join(from, "islands", "working.json")), "source island record survives");
		const srcIsland = readJson(path.join(from, "islands", "working.json"));
		assert.equal(srcIsland.kind, "island", "source record left as-is");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("migrateIslandsState is idempotent (re-run overwrites, source survives)", () => {
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-migrate-idem-"));
	const from = path.join(root, "islands");
	const to = path.join(root, "tend");
	try {
		buildOldIslandsTree(from);
		const first = migrateIslandsState({ from, to });
		const second = migrateIslandsState({ from, to });
		assert.equal(first.migrated, true);
		assert.equal(second.migrated, true);
		const ctx = readJson(path.join(to, "contexts", "working.json"));
		assert.equal(ctx.kind, "context");
		assert.equal(ctx.contextKind, "ui");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("migrateIslandsState no-ops when the source is missing", () => {
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-migrate-missing-"));
	try {
		const result = migrateIslandsState({ from: path.join(root, "nope"), to: path.join(root, "tend") });
		assert.equal(result.migrated, false);
		assert.equal(result.reason, "source-missing");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("migrateIslandsState refuses when from and to are the same tree", () => {
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-migrate-same-"));
	const dir = path.join(root, "state");
	try {
		mkdirSync(dir, { recursive: true });
		const result = migrateIslandsState({ from: dir, to: dir });
		assert.equal(result.migrated, false);
		assert.equal(result.reason, "same-tree");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
