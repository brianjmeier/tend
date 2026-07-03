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

		const idled = mod.sessionActivityPatch(turned, "idle", "2026-07-01T00:05:00.000Z");
		assert.equal(idled.activity, "idle");
		assert.equal(idled.lastActivityAt, "2026-07-01T00:05:00.000Z");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("turn/agent lifecycle handlers write the activity heartbeat on the current session", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	try {
		const { handlers } = await loadExtension(home, fixture);
		const piSessionFile = path.join(home, "sessions", "pi-abc.json");
		writeSessionFile(home, {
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
		});
		// sessionFromContext resolves the current session by matching piSessionFile.
		const ctx = { cwd: EXTENSION_DIR, hasUI: false, sessionManager: { getSessionFile: () => piSessionFile }, ui: { setEditorText() {} } };

		const turnStart = handlers.get("turn_start");
		const turnEnd = handlers.get("turn_end");
		const agentEnd = handlers.get("agent_end");
		assert.ok(turnStart && turnEnd && agentEnd, "turn_start/turn_end/agent_end handlers registered");

		await turnStart({}, ctx);
		let after = readSessionFile(home, "sess-1");
		assert.equal(after.activity, "turn", "turn_start marks the session as thinking");
		assert.ok(after.lastActivityAt, "lastActivityAt stamped on turn_start");

		await turnEnd({}, ctx);
		after = readSessionFile(home, "sess-1");
		assert.equal(after.activity, "idle", "turn_end marks the session idle");

		// A fresh turn, then agent_end also settles to idle.
		await turnStart({}, ctx);
		assert.equal(readSessionFile(home, "sess-1").activity, "turn");
		await agentEnd({}, ctx);
		assert.equal(readSessionFile(home, "sess-1").activity, "idle", "agent_end marks the session idle");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
