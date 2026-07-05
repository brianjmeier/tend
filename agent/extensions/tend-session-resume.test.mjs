// Native session resume (herdr survival-tier learning): a session that was
// running when the previous manager died holds a piSessionFile, so the manager
// relaunches `pi --mode rpc --session <file>` instead of leaving it failed.
// Locks the candidate filter (dead pid + running/focused + piSessionFile), the
// TEND_RESUME_ON_START=0 escape hatch, and the session_resumed journal record.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const EXTENSION_DIR = path.dirname(fileURLToPath(import.meta.url));

// The detached resume command is `tail -f <fifo> | <pi> ... >> <log>`; pointing
// pi at /bin/echo keeps the pipeline inert. The spawned shells are killed by
// process group in cleanup.
process.env.PI_TEND_PI = "/bin/echo";

function writeStubModule(root, name, source) {
	const moduleDir = path.join(root, "node_modules", ...name.split("/"));
	mkdirSync(moduleDir, { recursive: true });
	writeFileSync(path.join(moduleDir, "package.json"), JSON.stringify({ type: "module", main: "index.js" }), "utf8");
	writeFileSync(path.join(moduleDir, "index.js"), source, "utf8");
}

// Mirrors the harness in tend-session-activity.test.mjs: build once, load per home.
function buildExtensionFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-contexts-resume-test-"));
	const outFile = path.join(root, "tend.bundle.mjs");
	execFileSync(
		"bun",
		["build", path.join(EXTENSION_DIR, "tend.ts"), "--target", "node", "--external", "@mariozechner/pi-coding-agent", "--external", "@sinclair/typebox", "--outfile", outFile],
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
		const instanceFile = path.join(fixture.root, `tend.instance-${loadCounter++}.mjs`);
		copyFileSync(fixture.outFile, instanceFile);
		return await import(`${pathToFileURL(instanceFile).href}?home=${encodeURIComponent(home)}`);
	} finally {
		if (previousHome === undefined) delete process.env.HOME;
		else process.env.HOME = previousHome;
	}
}

function sessionFile(home, id) {
	return path.join(home, ".pi", "tend", "sessions", `${id}.json`);
}

function readSessionFile(home, id) {
	return JSON.parse(readFileSync(sessionFile(home, id), "utf8"));
}

// A pid that is guaranteed dead: a just-reaped short-lived child.
function deadPid() {
	return spawnSync("true").pid;
}

function writeSession(home, overrides) {
	const record = {
		id: "sess-r1",
		contextId: "context-a",
		sessionKey: "k",
		name: "resumable",
		branch: "main",
		repoUrl: "",
		workspacePath: home,
		workspaceReused: false,
		workspaceIsolation: "shallow-clone",
		piSessionFile: path.join(home, "pi-sessions", "abc.json"),
		status: "running",
		startPolicy: "manual",
		pid: deadPid(),
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString(),
		...overrides,
	};
	const file = sessionFile(home, record.id);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`, "utf8");
	return record;
}

function journalText(home) {
	const dir = path.join(home, ".pi", "tend", "journal");
	if (!existsSync(dir)) return "";
	return readdirSync(dir)
		.filter((name) => name.endsWith(".jsonl"))
		.map((name) => readFileSync(path.join(dir, name), "utf8"))
		.join("\n");
}

function killResumedProcess(home, id) {
	try {
		const record = readSessionFile(home, id);
		if (record.pid) {
			try {
				process.kill(-record.pid, "SIGKILL");
			} catch {
				process.kill(record.pid, "SIGKILL");
			}
		}
	} catch {
		// Already gone — nothing to clean.
	}
}

const fixture = buildExtensionFixture();

test.after(() => {
	rmSync(fixture.root, { recursive: true, force: true });
});

test("a dead running session with a piSessionFile resumes detached and journals session_resumed", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	try {
		writeSession(home, {});
		const mod = await loadExtension(home, fixture);
		const result = mod.resumeInterruptedSessions();

		assert.deepEqual(result.resumed, ["sess-r1"], "the dead session resumed");
		assert.deepEqual(result.failed, []);
		const after = readSessionFile(home, "sess-r1");
		assert.equal(after.status, "running");
		assert.ok(Number.isInteger(after.pid), "a fresh detached pid is recorded");
		assert.ok(after.rpc?.detached, "resume goes through the detached RPC path");
		assert.equal(after.lastError, undefined, "stale failure text does not survive a resume");
		assert.match(journalText(home), /"kind":"session_resumed"/, "resume is journaled");
	} finally {
		killResumedProcess(home, "sess-r1");
		rmSync(home, { recursive: true, force: true });
	}
});

test("TEND_RESUME_ON_START=0 disables resume entirely", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	process.env.TEND_RESUME_ON_START = "0";
	try {
		const before = writeSession(home, {});
		const mod = await loadExtension(home, fixture);
		const result = mod.resumeInterruptedSessions();
		assert.deepEqual(result.resumed, []);
		assert.equal(readSessionFile(home, "sess-r1").pid, before.pid, "record untouched");
	} finally {
		delete process.env.TEND_RESUME_ON_START;
		rmSync(home, { recursive: true, force: true });
	}
});

test("live, finished, and file-less sessions are never resume candidates", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	try {
		writeSession(home, { id: "sess-live", pid: process.pid }); // alive pid
		writeSession(home, { id: "sess-closed", status: "closed" });
		writeSession(home, { id: "sess-waiting", status: "waiting" });
		writeSession(home, { id: "sess-nofile", piSessionFile: undefined });
		const mod = await loadExtension(home, fixture);
		const result = mod.resumeInterruptedSessions();
		assert.deepEqual(result.resumed, [], "no candidate qualifies");
		assert.deepEqual(result.failed, []);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
