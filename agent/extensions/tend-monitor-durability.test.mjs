import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const EXTENSION_DIR = path.dirname(fileURLToPath(import.meta.url));

function writeStubModule(root, name, source) {
	const moduleDir = path.join(root, "node_modules", ...name.split("/"));
	mkdirSync(moduleDir, { recursive: true });
	writeFileSync(path.join(moduleDir, "package.json"), JSON.stringify({ type: "module", main: "index.js" }), "utf8");
	writeFileSync(path.join(moduleDir, "index.js"), source, "utf8");
}

function buildExtensionFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-contexts-extension-test-"));
	const outFile = path.join(root, "tend.bundle.mjs");
	execFileSync(
		"bun",
		[
			"build",
			path.join(EXTENSION_DIR, "tend.ts"),
			"--target",
			"node",
			"--external",
			"@mariozechner/pi-coding-agent",
			"--external",
			"@sinclair/typebox",
			"--outfile",
			outFile,
		],
		{ cwd: EXTENSION_DIR, stdio: "pipe" },
	);
	writeStubModule(
		root,
		"@mariozechner/pi-coding-agent",
		"export class SessionManager {}\n",
	);
	writeStubModule(
		root,
		"@sinclair/typebox",
		`
const schema = (kind) => (...args) => ({ kind, args });
export const Type = new Proxy({}, { get: (_target, prop) => schema(String(prop)) });
`,
	);
	return { root, outFile };
}

async function loadInboxEventsTool(home) {
	const fixture = buildExtensionFixture();
	const previousHome = process.env.HOME;
	process.env.HOME = home;
	try {
		const mod = await import(`${pathToFileURL(fixture.outFile).href}?home=${encodeURIComponent(home)}`);
		const tools = new Map();
		const handlers = new Map();
		const pi = {
			on(name, handler) {
				handlers.set(name, handler);
			},
			registerCommand() {},
			registerTool(tool) {
				tools.set(tool.name, tool);
			},
			sendUserMessage() {},
			events: { emit() {} },
		};
		mod.default(pi);
		const inboxEvents = tools.get("inbox_events");
		assert.ok(inboxEvents, "inbox_events tool should be registered");
		const ctx = { cwd: EXTENSION_DIR, hasUI: false, sessionManager: { getSessionFile: () => undefined }, ui: { setEditorText() {} } };
		const triggerSessionStart = async () => {
			const handler = handlers.get("session_start");
			if (handler) await handler({}, ctx);
		};
		const triggerSessionShutdown = () => {
			const handler = handlers.get("session_shutdown");
			if (handler) handler();
		};
		return { inboxEvents, tools, fixture, triggerSessionStart, triggerSessionShutdown };
	} finally {
		if (previousHome === undefined) delete process.env.HOME;
		else process.env.HOME = previousHome;
	}
}

async function emit(inboxEvents, params) {
	const result = await inboxEvents.execute("test-call", params);
	assert.equal(result.isError, undefined, result.content?.[0]?.text);
	return result.details;
}

function inboxEventFile(home, inboxId, eventId) {
	return path.join(home, ".pi", "tend", "events", inboxId, `${eventId}.json`);
}

function dedupeClaimFiles(home, inboxId) {
	const dir = path.join(home, ".pi", "tend", "event-dedupe", inboxId);
	return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json")) : [];
}

function schedulerFile(home, monitorId) {
	return path.join(home, ".pi", "tend", "scheduler", `${monitorId}.json`);
}

function deadLetterFile(home, inboxId, eventId) {
	return path.join(home, ".pi", "tend", "dead-letter", inboxId, `${eventId}.json`);
}

function readEvent(home, inboxId, eventId) {
	return JSON.parse(readFileSync(inboxEventFile(home, inboxId, eventId), "utf8"));
}

function writeEvent(home, inboxId, event) {
	const file = inboxEventFile(home, inboxId, event.id);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(event, null, 2)}\n`, "utf8");
}

function readSchedulerRecord(home, monitorId) {
	return JSON.parse(readFileSync(schedulerFile(home, monitorId), "utf8"));
}

function monitorFile(home, monitorId) {
	return path.join(home, ".pi", "tend", "monitors", `${monitorId}.json`);
}

function readMonitorRecord(home, monitorId) {
	return JSON.parse(readFileSync(monitorFile(home, monitorId), "utf8"));
}

// Runs `fn` with globalThis.setTimeout stubbed to capture (not fire) the scheduled
// callback, so a scheduler timer armed during `fn` can be fired deterministically.
async function captureScheduledTick(fn) {
	const realSetTimeout = globalThis.setTimeout;
	let captured;
	globalThis.setTimeout = (cb, _delay) => {
		captured = cb;
		return 0;
	};
	try {
		await fn();
	} finally {
		globalThis.setTimeout = realSetTimeout;
	}
	return captured;
}

function writeSchedulerRecord(home, record) {
	const file = schedulerFile(home, record.monitorId);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, "utf8");
}

function noTempFiles(home, ...dirs) {
	for (const segment of dirs) {
		const dir = path.join(home, ".pi", "tend", segment);
		if (!existsSync(dir)) continue;
		const walk = (d) => {
			for (const name of readdirSync(d, { withFileTypes: true })) {
				const full = path.join(d, name.name);
				if (name.isDirectory()) walk(full);
				else assert.ok(!name.name.endsWith(".tmp"), `unexpected temp file: ${full}`);
			}
		};
		walk(dir);
	}
}

const baseInboxEvent = (overrides = {}) => ({
	id: "evt-1",
	inboxId: "inbox",
	contextId: "context-a",
	monitorId: "monitor-a",
	type: "self_event",
	dedupeKey: `self:${Math.random().toString(36).slice(2)}`,
	source: "github",
	payload: {},
	payloadPreview: "{}",
	status: "pending",
	attempts: 0,
	createdAt: new Date().toISOString(),
	updatedAt: new Date().toISOString(),
	...overrides,
});

// Registers an context, inbox, and monitor. routeContextId controls the route target:
// pass a nonexistent context id to force dispatch to throw (failure injection).
async function setupMonitor(tools, { inboxId = "inbox", monitorId = "monitor-a", contextId = "context-a", routeContextId } = {}) {
	const contexts = tools.get("tend");
	await contexts.execute("test-call", {
		action: "upsert",
		kind: "context",
		record: { id: contextId, kind: "context", name: "A", cwd: EXTENSION_DIR, sessionStartPolicy: "manual" },
	});
	await contexts.execute("test-call", {
		action: "upsert",
		kind: "inbox",
		record: { id: inboxId, kind: "inbox", contextId },
	});
	const route = routeContextId
		? { event: "self_event", action: "context_session", targetContextId: routeContextId, start: false }
		: { event: "self_event", action: "context_session", start: false };
	await contexts.execute("test-call", {
		action: "upsert",
		kind: "monitor",
		record: { id: monitorId, kind: "monitor", contextId, sourceType: "github", inboxId, routes: [route] },
	});
}

const dispatchMonitor = (tools, id) =>
	tools.get("monitor_runtime").execute("test-call", { action: "dispatch", id, deliver: false, force: true }, undefined, undefined, { cwd: EXTENSION_DIR });

const tickMonitor = (tools, id) =>
	tools.get("monitor_runtime").execute("test-call", { action: "tick", id }, undefined, undefined, { cwd: EXTENSION_DIR });

function makeHome() {
	return mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
}

test("inbox_events emit durably suppresses duplicate dedupe keys", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	const { inboxEvents, fixture } = await loadInboxEventsTool(home);
	try {
		const first = await emit(inboxEvents, {
			action: "emit",
			inboxId: "reviewers-inbox",
			event: {
				id: "event-one",
				type: "new_reviewable_pr",
				dedupeKey: "github:pr:1:head-a",
				payload: { number: 1, title: "First" },
			},
		});
		const second = await emit(inboxEvents, {
			action: "emit",
			inboxId: "reviewers-inbox",
			event: {
				id: "event-two",
				type: "new_reviewable_pr",
				dedupeKey: "github:pr:1:head-a",
				payload: { number: 1, title: "Duplicate" },
			},
		});
		const listed = await inboxEvents.execute("test-call", { action: "list", inboxId: "reviewers-inbox", limit: 10 });

		assert.equal(first.duplicate, false);
		assert.equal(second.duplicate, true);
		assert.equal(second.event.id, first.event.id);
		assert.deepEqual(second.event.payload, { number: 1, title: "First" });
		assert.equal(listed.details.events.length, 1);
		assert.equal(dedupeClaimFiles(home, "reviewers-inbox").length, 1);
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("monitor_runtime tick writes one inbox event per dedupe key across reruns", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		const contexts = tools.get("tend");
		const monitorRuntime = tools.get("monitor_runtime");
		const inboxEvents = tools.get("inbox_events");
		assert.ok(contexts, "contexts tool should be registered");
		assert.ok(monitorRuntime, "monitor_runtime tool should be registered");

		await contexts.execute("test-call", {
			action: "upsert",
			kind: "context",
			record: { id: "reviewers", kind: "context", name: "Reviewers", cwd: EXTENSION_DIR },
		});
		await contexts.execute("test-call", {
			action: "upsert",
			kind: "inbox",
			record: { id: "reviewers-inbox", kind: "inbox", contextId: "reviewers" },
		});
		await contexts.execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: {
				id: "reviewers-github-prs",
				kind: "monitor",
				contextId: "reviewers",
				sourceType: "github",
				inboxId: "reviewers-inbox",
				poll: {
					sampleEvents: [
						{
							id: "sample-pr-1",
							type: "new_reviewable_pr",
							dedupeKey: "github:pr:3:head-a",
							payload: { number: 3, title: "Needs review" },
						},
					],
				},
			},
		});

		const first = await monitorRuntime.execute("test-call", { action: "tick", id: "reviewers-github-prs" }, undefined, undefined, { cwd: EXTENSION_DIR });
		const second = await monitorRuntime.execute("test-call", { action: "tick", id: "reviewers-github-prs" }, undefined, undefined, { cwd: EXTENSION_DIR });
		const listed = await inboxEvents.execute("test-call", { action: "list", inboxId: "reviewers-inbox", limit: 10 });

		assert.equal(first.details.emitted.length, 1);
		assert.equal(first.details.duplicates.length, 0);
		assert.equal(second.details.emitted.length, 0);
		assert.equal(second.details.duplicates.length, 1);
		assert.equal(listed.details.events.length, 1);
		assert.equal(listed.details.events[0].type, "new_reviewable_pr");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("inbox_events emit recovers an orphaned durable dedupe claim", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	const { inboxEvents, fixture } = await loadInboxEventsTool(home);
	try {
		const first = await emit(inboxEvents, {
			action: "emit",
			inboxId: "reviewers-inbox",
			event: {
				id: "event-one",
				type: "new_reviewable_pr",
				dedupeKey: "github:pr:2:head-a",
				payload: { number: 2, title: "Before crash" },
			},
		});
		unlinkSync(inboxEventFile(home, "reviewers-inbox", first.event.id));

		const recovered = await emit(inboxEvents, {
			action: "emit",
			inboxId: "reviewers-inbox",
			event: {
				id: "event-two",
				type: "new_reviewable_pr",
				dedupeKey: "github:pr:2:head-a",
				payload: { number: 2, title: "After restart" },
			},
		});
		const raw = JSON.parse(readFileSync(inboxEventFile(home, "reviewers-inbox", first.event.id), "utf8"));
		const listed = await inboxEvents.execute("test-call", { action: "list", inboxId: "reviewers-inbox", limit: 10 });

		assert.equal(recovered.duplicate, false);
		assert.equal(recovered.recoveredClaim, true);
		assert.equal(recovered.event.id, first.event.id);
		assert.deepEqual(raw.payload, { number: 2, title: "After restart" });
		assert.equal(listed.details.events.length, 1);
		assert.equal(listed.details.events[0].id, first.event.id);
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("route lease blocks concurrent dispatch of the same event", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools);
		const future = new Date(Date.now() + 5 * 60_000).toISOString();
		// A routed event already leased (live) by another dispatcher: must be untouched.
		writeEvent(home, "inbox", baseInboxEvent({
			status: "routed",
			attempts: 1,
			routeLease: { owner: "other-dispatcher", claimedAt: new Date().toISOString(), expiresAt: future },
		}));

		const result = await dispatchMonitor(tools, "monitor-a");
		assert.equal(result.isError, undefined, result.content?.[0]?.text);

		const after = readEvent(home, "inbox", "evt-1");
		assert.equal(after.status, "routed");
		assert.equal(after.routeLease?.owner, "other-dispatcher", "live lease was not stolen");
		assert.ok(!after.attemptHistory, "no new attempt was appended");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("expired route lease is reclaimed on dispatch and re-routes", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		// Like the aged-reclaim test below: pin reclaim, keep the post-reclaim
		// re-dispatch fast/deterministic (no real workspace materialization).
		await setupMonitor(tools, { routeContextId: "missing-target" });
		const past = new Date(Date.now() - 60_000).toISOString();
		writeEvent(home, "inbox", baseInboxEvent({
			status: "routed",
			attempts: 1,
			routeLease: { owner: "dead-dispatcher", claimedAt: past, expiresAt: past },
		}));

		const result = await dispatchMonitor(tools, "monitor-a");
		assert.equal(result.isError, undefined, result.content?.[0]?.text);
		assert.ok(result.details.reclaimed.includes("evt-1"), "dispatch reports the reclaimed event");

		const after = readEvent(home, "inbox", "evt-1");
		// Reclaim strips the dead lease and appends a recovered attempt, then the event
		// is eligible for re-dispatch (final routed/failed depends on the materialize env).
		const recovered = (after.attemptHistory ?? []).find((a) => a.status === "recovered");
		assert.ok(recovered, "a recovered attempt was appended");
		assert.equal(recovered.reason, "stuck-route-reclaimed");
		assert.ok(after.status !== "routed" || !after.routeLease, "stale lease was cleared during reclaim");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("a freshly-routed event with no session is NOT reclaimed before the stuck-route timeout", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools);
		// Routed just now, no lease, no session: this is a completed handoff for a
		// non-session route (subagent/tool_code/message). It must survive dispatch,
		// otherwise every tick re-dispatches it (duplicate work).
		writeEvent(home, "inbox", baseInboxEvent({
			id: "evt-fresh",
			status: "routed",
			attempts: 1,
			dedupeKey: "fresh:1",
			routedAt: new Date().toISOString(),
		}));

		const result = await dispatchMonitor(tools, "monitor-a");
		assert.ok(!result.details.reclaimed.includes("evt-fresh"), "fresh routed event NOT reclaimed");

		const after = readEvent(home, "inbox", "evt-fresh");
		assert.equal(after.status, "routed", "fresh routed event stays routed");
		assert.ok(!after.attemptHistory, "no recovered attempt was appended");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("a routed event with no session aged past the stuck-route timeout is reclaimed", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		// This test pins RECLAIM, not routing: a missing route target makes the
		// post-reclaim re-dispatch fail instantly instead of materializing a real
		// workspace (a git clone whose duration can blow the per-test timeout).
		await setupMonitor(tools, { routeContextId: "missing-target" });
		const stale = new Date(Date.now() - 30 * 60_000).toISOString();
		writeEvent(home, "inbox", baseInboxEvent({
			id: "evt-aged",
			status: "routed",
			attempts: 1,
			dedupeKey: "aged:1",
			routedAt: stale,
		}));

		const result = await dispatchMonitor(tools, "monitor-a");
		assert.ok(result.details.reclaimed.includes("evt-aged"), "aged routed event reclaimed");

		const after = readEvent(home, "inbox", "evt-aged");
		assert.ok((after.attemptHistory ?? []).some((a) => a.status === "recovered"), "aged event has a recovered attempt");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("a stuck-route reclaim loop is capped and dead-lettered after MAX_ROUTE_RECLAIMS", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools);
		const stale = new Date(Date.now() - 30 * 60_000).toISOString();
		// Already reclaimed MAX_ROUTE_RECLAIMS (3) times; this stale routed event with
		// no session has no lease. The next reclaim pass must dead-letter it rather
		// than loop forever (recovered attempts never increment retryCount).
		writeEvent(home, "inbox", baseInboxEvent({
			id: "evt-loop",
			status: "routed",
			attempts: 1,
			dedupeKey: "loop:1",
			routedAt: stale,
			attemptHistory: [
				{ at: stale, owner: "reclaim", status: "recovered", retryCount: 0, reason: "stuck-route-reclaimed" },
				{ at: stale, owner: "reclaim", status: "recovered", retryCount: 0, reason: "stuck-route-reclaimed" },
				{ at: stale, owner: "reclaim", status: "recovered", retryCount: 0, reason: "stuck-route-reclaimed" },
			],
		}));

		const result = await dispatchMonitor(tools, "monitor-a");
		assert.ok(!result.details.reclaimed.includes("evt-loop"), "exhausted event is not re-pended");

		const after = readEvent(home, "inbox", "evt-loop");
		assert.equal(after.status, "dead_lettered", "exhausted reclaim loop dead-letters the event");
		assert.equal(after.attemptHistory.at(-1).reason, "stuck-route-reclaims-exhausted");
		assert.ok(existsSync(deadLetterFile(home, "inbox", "evt-loop")), "dead-letter archive written");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("stuck routed event with no session is reclaimed; one with a live session is left alone", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		// This test pins RECLAIM, not routing: a missing route target makes the
		// post-reclaim re-dispatch of evt-stuck fail instantly instead of
		// materializing a real workspace (a network git clone of THIS repo, whose
		// duration blows the per-test timeout and poisons every later file).
		await setupMonitor(tools, { routeContextId: "missing-target" });
		// Stuck: routed, no lease, no session reference, aged past the stuck-route timeout.
		writeEvent(home, "inbox", baseInboxEvent({ id: "evt-stuck", status: "routed", attempts: 1, dedupeKey: "stuck:1", routedAt: new Date(Date.now() - 30 * 60_000).toISOString() }));
		// Control: routed with a backing live session reference (must NOT be reclaimed).
		writeEvent(home, "inbox", baseInboxEvent({ id: "evt-live", status: "routed", attempts: 1, dedupeKey: "live:1" }));
		const sessionsDir = path.join(home, ".pi", "tend", "sessions");
		mkdirSync(sessionsDir, { recursive: true });
		writeFileSync(path.join(sessionsDir, "sess-live.json"), JSON.stringify({
			id: "sess-live",
			contextId: "context-a",
			sessionKey: "k",
			name: "live",
			status: "running",
			startPolicy: "manual",
			inboxEvent: { inboxId: "inbox", eventId: "evt-live", type: "self_event" },
			createdAt: new Date().toISOString(),
			updatedAt: new Date().toISOString(),
		}, null, 2), "utf8");

		const result = await dispatchMonitor(tools, "monitor-a");
		assert.ok(result.details.reclaimed.includes("evt-stuck"), "stuck event reclaimed");
		assert.ok(!result.details.reclaimed.includes("evt-live"), "backed event NOT reclaimed");

		const stuck = readEvent(home, "inbox", "evt-stuck");
		assert.ok((stuck.attemptHistory ?? []).some((a) => a.status === "recovered"), "stuck event has a recovered attempt");

		const live = readEvent(home, "inbox", "evt-live");
		assert.equal(live.status, "routed", "backed event stays routed");
		assert.ok(!live.attemptHistory, "backed event was not reclaimed");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("reclaim reconciles a routed event whose session already terminalized instead of re-pending it", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools);
		const sessionsDir = path.join(home, ".pi", "tend", "sessions");
		mkdirSync(sessionsDir, { recursive: true });
		const writeSessionFile = (name, session) =>
			writeFileSync(path.join(sessionsDir, name), JSON.stringify(session, null, 2), "utf8");

		// A crash between writeSession and reconcileInboxEventFromSession leaves each
		// event still `routed` while its session has already terminalized. Reclaim
		// must reconcile to the session's outcome, not re-pend (which duplicates work).
		writeEvent(home, "inbox", baseInboxEvent({ id: "evt-closed", status: "routed", attempts: 1, dedupeKey: "closed:1" }));
		writeSessionFile("sess-closed.json", {
			id: "sess-closed", contextId: "context-a", sessionKey: "k1", name: "closed", status: "closed", startPolicy: "manual",
			inboxEvent: { inboxId: "inbox", eventId: "evt-closed", type: "self_event" },
			createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
		});
		writeEvent(home, "inbox", baseInboxEvent({ id: "evt-crashed", status: "routed", attempts: 1, dedupeKey: "crashed:1" }));
		writeSessionFile("sess-failed.json", {
			id: "sess-failed", contextId: "context-a", sessionKey: "k2", name: "failed", status: "failed", startPolicy: "manual",
			inboxEvent: { inboxId: "inbox", eventId: "evt-crashed", type: "self_event" },
			createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
		});

		const result = await dispatchMonitor(tools, "monitor-a");
		assert.ok(!result.details.reclaimed.includes("evt-closed"), "closed-session event NOT re-pended");
		assert.ok(!result.details.reclaimed.includes("evt-crashed"), "failed-session event NOT re-pended");

		const closed = readEvent(home, "inbox", "evt-closed");
		assert.equal(closed.status, "completed", "closed session reconciles event to completed");
		const crashed = readEvent(home, "inbox", "evt-crashed");
		assert.equal(crashed.status, "failed", "failed session reconciles event to failed");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("failed dispatch records attempt history and backoff; siblings still dispatch", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		// Route targets a nonexistent context -> buildRouteRequest throws on dispatch.
		await setupMonitor(tools, { routeContextId: "ghost-context" });
		writeEvent(home, "inbox", baseInboxEvent({ id: "evt-fail", type: "self_event", dedupeKey: "fail:1" }));
		// Sibling with a type matching no route -> proves the loop continued past the failure.
		writeEvent(home, "inbox", baseInboxEvent({ id: "evt-sibling", type: "unrouted_event", dedupeKey: "sib:1" }));

		const result = await dispatchMonitor(tools, "monitor-a");
		assert.equal(result.isError, undefined, result.content?.[0]?.text);

		const failed = readEvent(home, "inbox", "evt-fail");
		assert.equal(failed.status, "failed");
		assert.equal(failed.retryCount, 1);
		assert.ok(Date.parse(failed.nextRetryAt) > Date.now(), "nextRetryAt is in the future");
		const last = failed.attemptHistory.at(-1);
		assert.equal(last.status, "failed");
		assert.match(last.error, /ghost-context/);
		assert.ok(!failed.routeLease, "lease released on failure");

		const sibling = readEvent(home, "inbox", "evt-sibling");
		assert.equal(sibling.status, "ignored", "sibling without a route was still processed");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("dispatch retries are gated by nextRetryAt", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools, { routeContextId: "ghost-context" });
		writeEvent(home, "inbox", baseInboxEvent({ id: "evt-fail", dedupeKey: "fail:1" }));

		await dispatchMonitor(tools, "monitor-a");
		const first = readEvent(home, "inbox", "evt-fail");
		assert.equal(first.retryCount, 1);

		// Immediate re-dispatch is a no-op: nextRetryAt is still in the future.
		await dispatchMonitor(tools, "monitor-a");
		const second = readEvent(home, "inbox", "evt-fail");
		assert.equal(second.retryCount, 1, "gated retry did not run");

		// Rewind nextRetryAt to the past; now it should attempt again.
		writeEvent(home, "inbox", { ...second, nextRetryAt: new Date(Date.now() - 1_000).toISOString() });
		await dispatchMonitor(tools, "monitor-a");
		const third = readEvent(home, "inbox", "evt-fail");
		assert.equal(third.retryCount, 2, "retry ran once the gate elapsed");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("exhausted retries dead-letter the event", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools, { routeContextId: "ghost-context" });
		// Pre-load retryCount at the threshold minus one so the next failure exhausts.
		writeEvent(home, "inbox", baseInboxEvent({ id: "evt-fail", dedupeKey: "fail:1", retryCount: 4 }));

		await dispatchMonitor(tools, "monitor-a");

		const live = readEvent(home, "inbox", "evt-fail");
		assert.equal(live.status, "dead_lettered");
		assert.ok(existsSync(deadLetterFile(home, "inbox", "evt-fail")), "dead-letter archive written");
		assert.equal(live.attemptHistory.at(-1).reason, "max-retries-exhausted");

		const dl = await tools.get("inbox_events").execute("test-call", { action: "dead_letters", inboxId: "inbox" });
		assert.equal(dl.isError, undefined, dl.content?.[0]?.text);
		assert.ok(dl.details.events.some((e) => e.id === "evt-fail"), "dead_letters lists the event");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("dead-letter requeue restores a pending event", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools, { routeContextId: "ghost-context" });
		writeEvent(home, "inbox", baseInboxEvent({ id: "evt-fail", dedupeKey: "fail:1", retryCount: 4 }));
		await dispatchMonitor(tools, "monitor-a");
		assert.ok(existsSync(deadLetterFile(home, "inbox", "evt-fail")));

		const requeue = await tools.get("inbox_events").execute("test-call", { action: "requeue", inboxId: "inbox", id: "evt-fail" });
		assert.equal(requeue.isError, undefined, requeue.content?.[0]?.text);

		const live = readEvent(home, "inbox", "evt-fail");
		assert.equal(live.status, "pending");
		assert.equal(live.retryCount, 0);
		assert.ok(!live.routeLease, "lease cleared on requeue");
		assert.ok(!existsSync(deadLetterFile(home, "inbox", "evt-fail")), "dead-letter archive removed");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("circuit trips open after N consecutive failed ticks", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools);
		// A SchedulerRecord must exist for the breaker to mutate. Write it directly to
		// avoid arming a real scheduler timer in the test process.
		writeSchedulerRecord(home, { monitorId: "monitor-a", status: "running", intervalMs: 60_000, consecutiveFailures: 0, backoffMs: 0, updatedAt: new Date().toISOString(), circuit: { state: "closed", consecutiveFailures: 0 } });
		// Replace the monitor's poll with one that throws so ticks fail deterministically.
		await tools.get("tend").execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: { id: "monitor-a", kind: "monitor", contextId: "context-a", sourceType: "github", inboxId: "inbox", poll: { command: "definitely-not-a-real-binary-xyz" } },
		});

		for (let i = 0; i < 5; i++) {
			await tickMonitor(tools, "monitor-a").catch(() => {});
		}

		const sched = readSchedulerRecord(home, "monitor-a");
		assert.equal(sched.circuit.state, "open");
		assert.equal(sched.status, "circuit_open");
		assert.ok(sched.circuit.openUntil, "openUntil set");
		assert.ok(sched.circuit.lastReason, "lastReason present");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("open circuit blocks restart re-arming until cooldown; a half-open probe can reset it", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	let restarted;
	try {
		await setupMonitor(tools);
		// Open breaker with a FUTURE cooldown: restart recovery must NOT re-arm a
		// running tick; it keeps the scheduler circuit_open (blocked).
		writeSchedulerRecord(home, {
			monitorId: "monitor-a", intervalMs: 60_000, consecutiveFailures: 0, backoffMs: 0, updatedAt: new Date().toISOString(),
			status: "circuit_open",
			circuit: { state: "open", consecutiveFailures: 5, trippedAt: new Date().toISOString(), openUntil: new Date(Date.now() + 30 * 60_000).toISOString(), lastReason: "boom" },
		});
		restarted = await loadInboxEventsTool(home);
		await restarted.triggerSessionStart();
		const blocked = readSchedulerRecord(home, "monitor-a");
		assert.equal(blocked.status, "circuit_open", "open breaker with future cooldown stays blocked on restart");
		assert.equal(blocked.circuit.state, "open");
		restarted.triggerSessionShutdown();

		// A healthy probe while half-open closes the breaker. Set half-open + healthy
		// poll, then tick: recordMonitorOutcome(ok) resets the circuit to closed.
		await tools.get("tend").execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: { id: "monitor-a", kind: "monitor", contextId: "context-a", sourceType: "github", inboxId: "inbox", poll: { sampleEvents: [] }, routes: [{ event: "self_event", action: "context_session", start: false }] },
		});
		const reopened = readSchedulerRecord(home, "monitor-a");
		writeSchedulerRecord(home, { ...reopened, status: "running", circuit: { ...reopened.circuit, state: "half_open" } });

		await tickMonitor(tools, "monitor-a");
		const after = readSchedulerRecord(home, "monitor-a");
		assert.equal(after.circuit.state, "closed", "successful half-open probe closes the breaker");
		assert.equal(after.circuit.consecutiveFailures, 0);
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		restarted?.triggerSessionShutdown();
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("circuit resets on a successful tick after sub-threshold failures", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools);
		writeSchedulerRecord(home, { monitorId: "monitor-a", status: "running", intervalMs: 60_000, consecutiveFailures: 0, backoffMs: 0, updatedAt: new Date().toISOString(), circuit: { state: "closed", consecutiveFailures: 0 } });
		// Two failing ticks (below threshold of 5).
		await tools.get("tend").execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: { id: "monitor-a", kind: "monitor", contextId: "context-a", sourceType: "github", inboxId: "inbox", poll: { command: "definitely-not-a-real-binary-xyz" } },
		});
		await tickMonitor(tools, "monitor-a").catch(() => {});
		await tickMonitor(tools, "monitor-a").catch(() => {});
		let sched = readSchedulerRecord(home, "monitor-a");
		assert.equal(sched.circuit.consecutiveFailures, 2);
		assert.equal(sched.circuit.state, "closed", "still closed below threshold");

		// Repair the poll; next tick succeeds and resets the breaker.
		await tools.get("tend").execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: { id: "monitor-a", kind: "monitor", contextId: "context-a", sourceType: "github", inboxId: "inbox", poll: { sampleEvents: [] } },
		});
		await tickMonitor(tools, "monitor-a");
		sched = readSchedulerRecord(home, "monitor-a");
		assert.equal(sched.circuit.consecutiveFailures, 0);
		assert.equal(sched.circuit.state, "closed");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("restart recovery reclaims expired locks and skips disabled monitors", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	let restarted;
	try {
		// Monitor A: running with an expired lock -> lock must be cleared, stays running.
		await setupMonitor(tools, { inboxId: "inbox-a", monitorId: "monitor-a", contextId: "context-a" });
		// Monitor B: disabled with a running scheduler -> must be stopped, not re-armed.
		await setupMonitor(tools, { inboxId: "inbox-b", monitorId: "monitor-b", contextId: "context-b" });
		await tools.get("tend").execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: { id: "monitor-b", kind: "monitor", contextId: "context-b", sourceType: "github", inboxId: "inbox-b", enabled: false, routes: [] },
		});

		const past = new Date(Date.now() - 60_000).toISOString();
		writeSchedulerRecord(home, {
			monitorId: "monitor-a", status: "running", intervalMs: 60_000, consecutiveFailures: 0, backoffMs: 0,
			updatedAt: new Date().toISOString(), nextTickAt: new Date(Date.now() + 60_000).toISOString(),
			lock: { owner: "dead", startedAt: past, expiresAt: past },
		});
		writeSchedulerRecord(home, {
			monitorId: "monitor-b", status: "running", intervalMs: 60_000, consecutiveFailures: 0, backoffMs: 0,
			updatedAt: new Date().toISOString(), nextTickAt: new Date(Date.now() + 60_000).toISOString(),
		});

		// Re-run the extension's session_start recovery on the same HOME.
		restarted = await loadInboxEventsTool(home);
		await restarted.triggerSessionStart();

		const a = readSchedulerRecord(home, "monitor-a");
		assert.equal(a.status, "running", "monitor-a stays running");
		assert.ok(!a.lock, "expired lock reclaimed on monitor-a");

		const b = readSchedulerRecord(home, "monitor-b");
		assert.equal(b.status, "stopped", "disabled monitor-b scheduler stopped");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		restarted?.triggerSessionShutdown();
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("backoff and circuit state persist across restart (resume, not restart)", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	let restarted;
	try {
		await setupMonitor(tools, { monitorId: "monitor-a", contextId: "context-a" });
		const futureTick = new Date(Date.now() + 30 * 60_000).toISOString();
		writeSchedulerRecord(home, {
			monitorId: "monitor-a", status: "running", intervalMs: 60_000,
			consecutiveFailures: 3, backoffMs: 480_000, lastError: "earlier failure",
			updatedAt: new Date().toISOString(), nextTickAt: futureTick,
			circuit: { state: "closed", consecutiveFailures: 2, lastReason: "earlier failure" },
		});

		restarted = await loadInboxEventsTool(home);
		await restarted.triggerSessionStart();

		const after = readSchedulerRecord(home, "monitor-a");
		assert.equal(after.consecutiveFailures, 3, "backoff failure counter preserved (resume, not startScheduler)");
		assert.equal(after.backoffMs, 480_000, "backoffMs preserved");
		assert.equal(after.nextTickAt, futureTick, "persisted nextTickAt preserved");
		assert.equal(after.circuit.consecutiveFailures, 2, "circuit counter preserved");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		restarted?.triggerSessionShutdown();
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("a monitor disabled mid-run stops the scheduler at the next tick with no tick side-effects", async () => {
	const home = makeHome();
	let restarted;
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		// Arm a running scheduler with a past nextTickAt while the monitor is enabled.
		await setupMonitor(tools, { monitorId: "monitor-a", contextId: "context-a" });
		writeSchedulerRecord(home, {
			monitorId: "monitor-a", status: "running", intervalMs: 60_000, consecutiveFailures: 0, backoffMs: 0,
			updatedAt: new Date().toISOString(), nextTickAt: new Date(Date.now() - 60_000).toISOString(),
		});
		const beforeTickAt = readMonitorRecord(home, "monitor-a").lastTickAt;

		restarted = await loadInboxEventsTool(home);
		// recoverSchedulersOnStart -> scheduleNext arms the timer; capture its callback.
		const fire = await captureScheduledTick(() => restarted.triggerSessionStart());
		assert.ok(fire, "a scheduler tick was armed");

		// Disable the monitor AFTER the timer was armed (mid-run), then fire the tick.
		await tools.get("tend").execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: { id: "monitor-a", kind: "monitor", contextId: "context-a", sourceType: "github", inboxId: "inbox", enabled: false, routes: [] },
		});
		await fire();

		const sched = readSchedulerRecord(home, "monitor-a");
		assert.equal(sched.status, "stopped", "scheduler flips to stopped when the monitor is disabled mid-run");
		assert.ok(sched.stoppedAt, "stoppedAt stamped");
		assert.ok(!sched.lock, "lock cleared on stop");
		assert.equal(readMonitorRecord(home, "monitor-a").lastTickAt, beforeTickAt, "no tick ran (monitor lastTickAt unchanged)");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		restarted?.triggerSessionShutdown();
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("working-hours gate after restart re-arms at nextActiveAt without ticking", async () => {
	const home = makeHome();
	let restarted;
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		// A monitor whose working hours are deterministically closed right now. Build a
		// 60-minute UTC window starting 6 hours from now (mod 24h) so the current UTC
		// minute-of-day is guaranteed outside it.
		const now = new Date();
		const pad = (n) => String(n).padStart(2, "0");
		const minuteOfDay = (now.getUTCHours() * 60 + now.getUTCMinutes() + 6 * 60) % 1440;
		const hhmm = (m) => `${pad(Math.floor((m % 1440) / 60))}:${pad(m % 60)}`;
		await setupMonitor(tools, { monitorId: "monitor-a", contextId: "context-a" });
		await tools.get("tend").execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: {
				id: "monitor-a", kind: "monitor", contextId: "context-a", sourceType: "github", inboxId: "inbox", routes: [],
				workingHours: { timeZone: "UTC", start: hhmm(minuteOfDay), end: hhmm(minuteOfDay + 60) },
			},
		});
		const monitor = readMonitorRecord(home, "monitor-a");
		const beforeTickAt = monitor.lastTickAt;
		// Stale nextTickAt so scheduleNext arms immediately on restart.
		writeSchedulerRecord(home, {
			monitorId: "monitor-a", status: "running", intervalMs: 60_000, consecutiveFailures: 0, backoffMs: 0,
			updatedAt: new Date().toISOString(), nextTickAt: new Date(Date.now() - 60_000).toISOString(),
		});

		restarted = await loadInboxEventsTool(home);
		const fire = await captureScheduledTick(() => restarted.triggerSessionStart());
		assert.ok(fire, "a scheduler tick was armed after restart");
		await fire();

		const sched = readSchedulerRecord(home, "monitor-a");
		assert.equal(sched.status, "running", "scheduler stays running across the closed-hours skip");
		assert.ok(sched.lastSkipReason, "working-hours skip recorded");
		assert.ok(Date.parse(sched.nextTickAt) >= Date.parse(sched.lastSkipAt), "re-armed at/after the skip toward nextActiveAt");
		assert.equal(readMonitorRecord(home, "monitor-a").lastTickAt, beforeTickAt, "no tick ran during closed hours");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		restarted?.triggerSessionShutdown();
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("opt-in watching: only watched PRs produce events; opting in later replays current state", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		// routeContextId injection: this pins the WATCH GATE, never workspaces.
		await setupMonitor(tools, { routeContextId: "missing-target" });
		const items = [
			{ number: 101, title: "PR 101", state: "open" },
			{ number: 202, title: "PR 202", state: "open" },
		];
		const upsertWatch = (watchedPrs) =>
			tools.get("tend").execute("test-call", {
				action: "upsert",
				kind: "monitor",
				record: {
					id: "monitor-a", kind: "monitor", contextId: "context-a", sourceType: "github", inboxId: "inbox",
					poll: { sampleItems: items, watchedPrs },
					routes: [{ event: "self_event", action: "context_session", targetContextId: "missing-target", start: false }],
				},
			});
		const eventNumbers = () => {
			const dir = path.join(home, ".pi", "tend", "events", "inbox");
			if (!existsSync(dir)) return [];
			return readdirSync(dir)
				.filter((name) => name.endsWith(".json"))
				.map((name) => JSON.parse(readFileSync(path.join(dir, name), "utf8")))
				.map((event) => event.payload?.number)
				.sort();
		};

		// Opt-in list [202]: PR 101 must produce NOTHING — no event, no cursor.
		await upsertWatch([202]);
		await tickMonitor(tools, "monitor-a");
		assert.deepEqual(eventNumbers(), [202], "only the watched PR produced an event");

		// Opting 101 in later evaluates it FRESH (no fingerprint was recorded while
		// unwatched), while unchanged 202 stays quiet.
		await upsertWatch([101, 202]);
		await tickMonitor(tools, "monitor-a");
		assert.deepEqual(eventNumbers(), [101, 202], "opted-in PR replays its current state; watched-unchanged stays quiet");

		// An empty list is the babysit default: watch NOTHING (fresh home).
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("opt-in watching: an empty watch list produces no events at all", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools, { routeContextId: "missing-target" });
		await tools.get("tend").execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: {
				id: "monitor-a", kind: "monitor", contextId: "context-a", sourceType: "github", inboxId: "inbox",
				poll: { sampleItems: [{ number: 101, title: "PR 101", state: "open" }], watchedPrs: [] },
				routes: [{ event: "self_event", action: "context_session", targetContextId: "missing-target", start: false }],
			},
		});
		await tickMonitor(tools, "monitor-a");
		const dir = path.join(home, ".pi", "tend", "events", "inbox");
		const events = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json")) : [];
		assert.deepEqual(events, [], "opt-in default ([]) watches nothing");
		noTempFiles(home, "events", "scheduler", "dead-letter");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("monitor_runtime watch replaces the record's watch list when no recipe owns the knob", async () => {
	const home = makeHome();
	const { tools, fixture } = await loadInboxEventsTool(home);
	try {
		await setupMonitor(tools, { routeContextId: "missing-target" });
		const watch = await tools.get("monitor_runtime").execute(
			"test-call",
			{ action: "watch", monitorId: "monitor-a", watchedPrs: [140, 131, 131] },
			undefined,
			undefined,
			{ cwd: EXTENSION_DIR },
		);
		assert.equal(watch.isError, undefined, watch.content?.[0]?.text);
		assert.deepEqual(watch.details.watchedPrs, [131, 140], "deduped + sorted replacement list");
		assert.equal(watch.details.via, "record", "no recipe in this HOME — the record is patched directly");
		const record = readMonitorRecord(home, "monitor-a");
		assert.deepEqual(record.poll.watchedPrs, [131, 140]);

		// Missing list and unknown monitor both fail loudly.
		const missing = await tools.get("monitor_runtime").execute("test-call", { action: "watch", monitorId: "monitor-a" }, undefined, undefined, { cwd: EXTENSION_DIR });
		assert.equal(missing.isError, true);
		const unknown = await tools.get("monitor_runtime").execute("test-call", { action: "watch", monitorId: "nope", watchedPrs: [1] }, undefined, undefined, { cwd: EXTENSION_DIR });
		assert.equal(unknown.isError, true);
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(fixture.root, { recursive: true, force: true });
	}
});
