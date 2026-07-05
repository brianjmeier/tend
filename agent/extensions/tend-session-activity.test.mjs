import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

// Builds the tend bundle once; the build is the slow part, so both tests below
// share a single fixture. Mirrors the harness in tend-monitor-durability.test.mjs.
function buildExtensionFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-contexts-activity-test-"));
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
		// bun's import cache keys on path (query strings do not bust it), so copy the
		// once-built bundle to a unique file per load to get a fresh module instance
		// with this home's TEND_HOME baked in.
		const instanceFile = path.join(fixture.root, `tend.instance-${loadCounter++}.mjs`);
		copyFileSync(fixture.outFile, instanceFile);
		const mod = await import(`${pathToFileURL(instanceFile).href}?home=${encodeURIComponent(home)}`);
		const handlers = new Map();
		const pi = {
			on(name, handler) {
				handlers.set(name, handler);
			},
			registerCommand() {},
			registerTool() {},
			sendUserMessage() {},
			events: { emit() {} },
		};
		mod.default(pi);
		return { mod, handlers };
	} finally {
		if (previousHome === undefined) delete process.env.HOME;
		else process.env.HOME = previousHome;
	}
}

function sessionFile(home, id) {
	return path.join(home, ".pi", "tend", "sessions", `${id}.json`);
}

function writeSessionFile(home, session) {
	const file = sessionFile(home, session.id);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(session, null, 2)}\n`, "utf8");
}

function readSessionFile(home, id) {
	return JSON.parse(readFileSync(sessionFile(home, id), "utf8"));
}

const fixture = buildExtensionFixture();

test.after(() => {
	rmSync(fixture.root, { recursive: true, force: true });
});

// Deterministic timings for the bundled activity machine: no idle debounce, a
// short real retry grace so escalation is observable with a small sleep.
process.env.TEND_IDLE_DEBOUNCE_MS = "0";
process.env.TEND_RETRY_GRACE_MS = "40";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function baseSession(home, piSessionFile) {
	return {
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
	};
}

test("sessionActivityPatch maps a phase to activity + lastActivityAt without mutating the input", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	try {
		const { mod } = await loadExtension(home, fixture);
		assert.equal(typeof mod.sessionActivityPatch, "function", "sessionActivityPatch is exported");
		const base = { id: "s1", status: "running", updatedAt: "2020-01-01T00:00:00.000Z" };
		const turned = mod.sessionActivityPatch(base, "turn", "2026-07-01T00:00:00.000Z");
		assert.equal(turned.activity, "turn");
		assert.equal(turned.lastActivityAt, "2026-07-01T00:00:00.000Z");
		assert.equal(turned.updatedAt, "2026-07-01T00:00:00.000Z");
		assert.equal(base.activity, undefined, "input is not mutated");

		const blockedPatch = mod.sessionActivityPatch(turned, "blocked", "2026-07-01T00:05:00.000Z", "provider overloaded");
		assert.equal(blockedPatch.activity, "blocked");
		assert.equal(blockedPatch.activityMessage, "provider overloaded");

		const idled = mod.sessionActivityPatch(blockedPatch, "idle", "2026-07-01T00:06:00.000Z");
		assert.equal(idled.activity, "idle");
		assert.equal(idled.activityMessage, undefined, "message clears when the phase carries none");
		assert.equal(idled.lastActivityAt, "2026-07-01T00:06:00.000Z");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("agent lifecycle handlers write a loop-level heartbeat: no turn_end idle flap", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	try {
		const { handlers } = await loadExtension(home, fixture);
		const piSessionFile = path.join(home, "sessions", "pi-abc.json");
		writeSessionFile(home, baseSession(home, piSessionFile));
		// sessionFromContext resolves the current session by matching piSessionFile.
		const ctx = { cwd: EXTENSION_DIR, hasUI: false, sessionManager: { getSessionFile: () => piSessionFile }, ui: { setEditorText() {} } };

		const agentStart = handlers.get("agent_start");
		const agentEnd = handlers.get("agent_end");
		const turnStart = handlers.get("turn_start");
		assert.ok(agentStart && agentEnd && turnStart, "agent_start/agent_end/turn_start handlers registered");
		assert.equal(handlers.get("turn_end"), undefined, "turn_end no longer registered — it caused the mid-loop idle flap");

		await agentStart({}, ctx);
		let after = readSessionFile(home, "sess-1");
		assert.equal(after.activity, "turn", "agent_start marks the session working");
		assert.ok(after.lastActivityAt, "lastActivityAt stamped");

		// turn_start pulses freshness without changing phase.
		const beforePulse = after.lastActivityAt;
		await sleep(2);
		await turnStart({}, ctx);
		after = readSessionFile(home, "sess-1");
		assert.equal(after.activity, "turn");
		assert.notEqual(after.lastActivityAt, beforePulse, "pulse refreshes lastActivityAt");

		await agentEnd({ messages: [] }, ctx);
		after = readSessionFile(home, "sess-1");
		assert.equal(after.activity, "idle", "agent_end settles to idle (debounce 0 in test)");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("retryable provider failure holds turn through the grace window, then blocks with the message", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	try {
		const { handlers } = await loadExtension(home, fixture);
		const piSessionFile = path.join(home, "sessions", "pi-retry.json");
		writeSessionFile(home, baseSession(home, piSessionFile));
		const ctx = { cwd: EXTENSION_DIR, hasUI: false, sessionManager: { getSessionFile: () => piSessionFile }, ui: { setEditorText() {} } };

		await handlers.get("agent_start")({}, ctx);
		await handlers.get("agent_end")({ messages: [{ role: "assistant", stopReason: "error", errorMessage: "503 service unavailable" }] }, ctx);
		let after = readSessionFile(home, "sess-1");
		assert.equal(after.activity, "turn", "session stays working during Pi's auto-retry window");

		// Duplicate late agent_end must not cancel the hold.
		await handlers.get("agent_end")({ messages: [] }, ctx);
		assert.equal(readSessionFile(home, "sess-1").activity, "turn");

		await sleep(80); // > TEND_RETRY_GRACE_MS
		after = readSessionFile(home, "sess-1");
		assert.equal(after.activity, "blocked", "unrecovered provider failure escalates to blocked");
		assert.equal(after.activityMessage, "503 service unavailable");

		// A fresh loop clears the blocker.
		await handlers.get("agent_start")({}, ctx);
		after = readSessionFile(home, "sess-1");
		assert.equal(after.activity, "turn");
		assert.equal(after.activityMessage, undefined);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
