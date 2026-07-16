// Slice 2 of the reimagine-tend plan: the Pi extension writes Journal records
// (journal-core.mjs) at every lifecycle transition, with a runId minted at the
// route-claim point and threaded to every downstream record.
//
// Harness mirrors tend-monitor-durability.test.mjs (tools + failure injection —
// NEVER real workspace clones) and tend-session-activity.test.mjs (handlers +
// unique bundle copies per load, since bun's import cache ignores ?query).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readRecords } from "../../packages/core/src/journal-core.mjs";

const EXTENSION_DIR = path.dirname(fileURLToPath(import.meta.url));

function writeStubModule(root, name, source) {
	const moduleDir = path.join(root, "node_modules", ...name.split("/"));
	mkdirSync(moduleDir, { recursive: true });
	writeFileSync(path.join(moduleDir, "package.json"), JSON.stringify({ type: "module", main: "index.js" }), "utf8");
	writeFileSync(path.join(moduleDir, "index.js"), source, "utf8");
}

function buildExtensionFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-contexts-journal-test-"));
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
	writeStubModule(root, "@mariozechner/pi-coding-agent", "export class SessionManager {}\n");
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

let loadCounter = 0;

async function loadExtension(home, fixture) {
	const previousHome = process.env.HOME;
	process.env.HOME = home;
	try {
		// Bun 1.3.14 only discovers later dynamic-import fixtures in a fresh directory.
		const instanceDir = path.join(fixture.root, `instance-${loadCounter++}`);
		mkdirSync(instanceDir);
		const instanceFile = path.join(instanceDir, "tend.mjs");
		copyFileSync(fixture.outFile, instanceFile);
		const mod = await import(pathToFileURL(instanceFile).href);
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
		return { mod, tools, handlers };
	} finally {
		if (previousHome === undefined) delete process.env.HOME;
		else process.env.HOME = previousHome;
	}
}

function journalDir(home) {
	return path.join(home, ".pi", "tend", "journal");
}

function journalRecords(home) {
	return readRecords(journalDir(home), { limit: 1000 }).records;
}

function ofKind(records, kind) {
	return records.filter((record) => record.kind === kind);
}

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
	tools.get("monitor_runtime").execute("test-call", { action: "dispatch", id, deliver: false, force: true }, undefined, undefined, {
		cwd: EXTENSION_DIR,
	});

async function emitEvent(tools, inboxId, event) {
	const result = await tools.get("inbox_events").execute("test-call", { action: "emit", inboxId, event });
	assert.equal(result.isError, undefined, result.content?.[0]?.text);
	return result;
}

function makeHome() {
	return mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
}

const fixture = buildExtensionFixture();

test.after(() => {
	rmSync(fixture.root, { recursive: true, force: true });
});

test("emitting an inbox event appends an event_created journal record", async () => {
	const home = makeHome();
	try {
		const { tools } = await loadExtension(home, fixture);
		await setupMonitor(tools, {});
		await emitEvent(tools, "inbox", {
			id: "evt-created-1",
			type: "self_event",
			dedupeKey: "journal:created:1",
			payload: { note: "hello" },
		});

		const created = ofKind(journalRecords(home), "event_created");
		assert.equal(created.length, 1, "exactly one event_created record");
		assert.equal(created[0].class, "event");
		assert.equal(created[0].eventId, "evt-created-1");
		assert.ok(created[0].contextId, "event_created carries the context");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("monitor-tick sample events journal event_created too (the tick path, not just the tool path)", async () => {
	// Caught live by the gemma4 QC loop: tickMonitor persists events directly via
	// persistInboxEvent, bypassing the inbox_events tool action that journaled.
	const home = makeHome();
	try {
		const { tools } = await loadExtension(home, fixture);
		await setupMonitor(tools, {});
		await tools.get("tend").execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: {
				id: "monitor-a",
				kind: "monitor",
				contextId: "context-a",
				sourceType: "github",
				inboxId: "inbox",
				poll: { sampleEvents: [{ id: "evt-tick-1", type: "self_event", dedupeKey: "journal:tick:1", payload: {} }] },
				routes: [{ event: "self_event", action: "context_session", start: false }],
			},
		});
		await tools.get("monitor_runtime").execute("test-call", { action: "tick", id: "monitor-a" }, undefined, undefined, { cwd: EXTENSION_DIR });

		const created = ofKind(journalRecords(home), "event_created").filter((record) => record.eventId === "evt-tick-1");
		assert.equal(created.length, 1, "a tick-emitted event is journaled exactly once");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("a failing dispatch journals claim → failure with one runId, persisted on the event record", async () => {
	const home = makeHome();
	try {
		const { tools } = await loadExtension(home, fixture);
		await setupMonitor(tools, { routeContextId: "missing-target" });
		await emitEvent(tools, "inbox", {
			id: "evt-fail-1",
			type: "self_event",
			dedupeKey: "journal:fail:1",
			payload: {},
		});

		await dispatchMonitor(tools, "monitor-a");

		const records = journalRecords(home);
		const claimed = ofKind(records, "event_claimed");
		const failed = ofKind(records, "event_failed");
		assert.equal(claimed.length, 1, "route claim journaled");
		assert.equal(failed.length, 1, "route failure journaled");

		const runId = claimed[0].runId;
		assert.ok(typeof runId === "string" && runId.length > 0, "claim mints a runId");
		assert.equal(claimed[0].eventId, "evt-fail-1");
		assert.equal(failed[0].runId, runId, "failure carries the claim's runId");
		assert.equal(failed[0].eventId, "evt-fail-1");

		const eventRecord = JSON.parse(
			await import("node:fs").then((fs) => fs.promises.readFile(path.join(home, ".pi", "tend", "events", "inbox", "evt-fail-1.json"), "utf8")),
		);
		assert.equal(eventRecord.runId, runId, "runId persists on the inbox event record");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("retries reuse the original runId and dead-lettering journals it too", async () => {
	const home = makeHome();
	try {
		const { tools } = await loadExtension(home, fixture);
		await setupMonitor(tools, { routeContextId: "missing-target" });
		await emitEvent(tools, "inbox", {
			id: "evt-dlq-1",
			type: "self_event",
			dedupeKey: "journal:dlq:1",
			payload: {},
		});

		// Retry until the budget dead-letters the event. Forced dispatch does NOT
		// bypass the backoff gate (pinned by the durability suite), so rewind
		// nextRetryAt to the past between dispatches — the established convention.
		const eventFile = path.join(home, ".pi", "tend", "events", "inbox", "evt-dlq-1.json");
		for (let i = 0; i < 10; i++) {
			await dispatchMonitor(tools, "monitor-a");
			const records = journalRecords(home);
			if (ofKind(records, "event_dead_lettered").length > 0) break;
			const event = JSON.parse(readFileSync(eventFile, "utf8"));
			writeFileSync(eventFile, `${JSON.stringify({ ...event, nextRetryAt: new Date(Date.now() - 1000).toISOString() }, null, 2)}\n`, "utf8");
		}

		const records = journalRecords(home);
		const claimed = ofKind(records, "event_claimed");
		const deadLettered = ofKind(records, "event_dead_lettered");
		assert.ok(claimed.length >= 2, "each retry claim is journaled");
		assert.equal(deadLettered.length, 1, "dead-letter journaled once");

		const runIds = new Set([...claimed, ...ofKind(records, "event_failed"), ...deadLettered].map((record) => record.runId));
		assert.equal(runIds.size, 1, `one run spans all retries, got ${[...runIds].join(", ")}`);
		assert.equal(deadLettered[0].eventId, "evt-dlq-1");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("agent lifecycle handlers append session_activity heartbeats", async () => {
	const home = makeHome();
	// Publish idle synchronously — the machine's debounce is exercised in
	// tend-session-activity.test.mjs; here we only assert the journal emits.
	process.env.TEND_IDLE_DEBOUNCE_MS = "0";
	try {
		const { handlers } = await loadExtension(home, fixture);
		const piSessionFile = path.join(home, "sessions", "pi-abc.json");
		const sessionsDir = path.join(home, ".pi", "tend", "sessions");
		mkdirSync(sessionsDir, { recursive: true });
		writeFileSync(
			path.join(sessionsDir, "sess-1.json"),
			`${JSON.stringify(
				{
					id: "sess-1",
					contextId: "context-a",
					sessionKey: "k",
					name: "active",
					branch: "main",
					repoUrl: "",
					workspacePath: path.join(home, "ws"),
					workspaceReused: false,
					workspaceIsolation: "shallow-clone",
					piSessionFile,
					status: "running",
					startPolicy: "manual",
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				},
				null,
				2,
			)}\n`,
			"utf8",
		);
		const ctx = { cwd: EXTENSION_DIR, hasUI: false, sessionManager: { getSessionFile: () => piSessionFile }, ui: { setEditorText() {} } };

		await handlers.get("agent_start")({}, ctx);
		await handlers.get("agent_end")({ messages: [] }, ctx);

		const beats = ofKind(journalRecords(home), "session_activity");
		assert.equal(beats.length, 2, "agent_start and agent_end each journal a heartbeat");
		assert.deepEqual(
			beats.map((record) => record.data.activity),
			["turn", "idle"],
		);
		for (const beat of beats) {
			assert.equal(beat.class, "heartbeat");
			assert.equal(beat.sessionId, "sess-1");
		}
	} finally {
		delete process.env.TEND_IDLE_DEBOUNCE_MS;
		rmSync(home, { recursive: true, force: true });
	}
});

test("bus:record bridge maps runtime telemetry channels onto journal heartbeats", async () => {
	const home = makeHome();
	try {
		const { mod } = await loadExtension(home, fixture);
		assert.equal(typeof mod.journalBusRecord, "function", "journalBusRecord is exported for the bridge");

		mod.journalBusRecord({ channel: "contexts.monitor.tick", monitorId: "monitor-a", inboxId: "inbox", emitted: 2, duplicates: 1 });
		mod.journalBusRecord({ channel: "contexts.monitor.tick.failed", monitorId: "monitor-a", error: "boom" });
		mod.journalBusRecord({ channel: "contexts.monitor.scheduler.skipped", monitorId: "monitor-a", reason: "working-hours" });
		mod.journalBusRecord({ channel: "something.unmapped", monitorId: "monitor-a" });

		const records = journalRecords(home);
		const ticks = ofKind(records, "monitor_tick");
		const scheduler = ofKind(records, "scheduler_state");
		assert.equal(ticks.length, 2, "tick + tick.failed both land as monitor_tick heartbeats");
		assert.equal(ticks[0].class, "heartbeat");
		assert.equal(ticks[0].data.emitted, 2);
		assert.equal(ticks[1].data.failed, true, "failed ticks are marked");
		assert.equal(scheduler.length, 1, "scheduler skip lands as scheduler_state");
		assert.equal(records.length, 3, "unmapped channels are not journaled");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("journal write failures are fail-soft: the underlying operation still succeeds", async () => {
	const home = makeHome();
	try {
		// A FILE squatting on the journal dir path makes every append throw.
		mkdirSync(path.join(home, ".pi", "tend"), { recursive: true });
		writeFileSync(journalDir(home), "not a directory", "utf8");

		const { tools } = await loadExtension(home, fixture);
		await setupMonitor(tools, {});
		await emitEvent(tools, "inbox", {
			id: "evt-soft-1",
			type: "self_event",
			dedupeKey: "journal:soft:1",
			payload: {},
		});

		const { existsSync } = await import("node:fs");
		assert.ok(existsSync(path.join(home, ".pi", "tend", "events", "inbox", "evt-soft-1.json")), "the event itself still persisted");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
