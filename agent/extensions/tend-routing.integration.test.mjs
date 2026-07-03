// Integration test: drives the real monitor -> dispatch -> materializeSession
// path end-to-end against a real temporary git repo (a genuine `git clone --depth 1`
// shallow workspace). Contexts use sessionStartPolicy "manual" + routes use start:false
// so no Pi process is spawned; a real session record + cloned workspace are created.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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

// A working SessionManager stub so createPiSessionFile actually writes a session file.
const SESSION_MANAGER_STUB = `
import { writeFileSync } from "node:fs";
import path from "node:path";
class FakeManager {
	constructor(workspacePath) { this.file = path.join(workspacePath, ".pi-session.json"); this.entries = []; }
	appendSessionInfo(name) { this.entries.push({ info: name }); }
	appendCustomEntry(key, value) { this.entries.push({ key, value }); }
	_rewriteFile() { writeFileSync(this.file, JSON.stringify(this.entries)); }
	getSessionFile() { return this.file; }
}
export class SessionManager {
	static create(workspacePath) { return new FakeManager(workspacePath); }
	static forkFrom(_parent, workspacePath) { return new FakeManager(workspacePath); }
}
`;

function initRepo(repoDir) {
	mkdirSync(repoDir, { recursive: true });
	const env = {
		...process.env,
		GIT_AUTHOR_NAME: "t",
		GIT_AUTHOR_EMAIL: "t@t",
		GIT_COMMITTER_NAME: "t",
		GIT_COMMITTER_EMAIL: "t@t",
	};
	const git = (args) => execFileSync("git", args, { cwd: repoDir, stdio: "pipe", env });
	git(["init", "-b", "main"]);
	writeFileSync(path.join(repoDir, "README.md"), "demo repo\n", "utf8");
	git(["add", "-A"]);
	git(["commit", "-m", "init"]);
	return repoDir;
}

function buildFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-contexts-routing-"));
	const extDir = path.join(root, "ext");
	const store = path.join(root, "store");
	mkdirSync(extDir, { recursive: true });
	const outFile = path.join(extDir, "tend.bundle.mjs");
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
	writeStubModule(root, "@mariozechner/pi-coding-agent", SESSION_MANAGER_STUB);
	writeStubModule(
		root,
		"@sinclair/typebox",
		"const schema=(k)=>(...a)=>({kind:k,args:a});export const Type=new Proxy({},{get:(_t,p)=>schema(String(p))});\n",
	);
	const repo = initRepo(path.join(root, "repo"));
	return { root, outFile, store, repo };
}

async function loadTools(fixture) {
	const previous = process.env.PI_TEND_HOME;
	process.env.PI_TEND_HOME = fixture.store;
	try {
		const mod = await import(`${pathToFileURL(fixture.outFile).href}?store=${encodeURIComponent(fixture.store)}`);
		const tools = new Map();
		const pi = {
			on() {},
			registerCommand() {},
			registerTool: (tool) => tools.set(tool.name, tool),
			events: { emit() {} },
			sendUserMessage() {},
		};
		mod.default(pi);
		return tools;
	} finally {
		if (previous === undefined) delete process.env.PI_TEND_HOME;
		else process.env.PI_TEND_HOME = previous;
	}
}

const sessionRecords = (store) => {
	const dir = path.join(store, "sessions");
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name) => name.endsWith(".json"))
		.map((name) => JSON.parse(readFileSync(path.join(dir, name), "utf8")));
};

async function upsert(contexts, kind, record) {
	const result = await contexts.execute("test-call", { action: "upsert", kind, record: { kind, ...record } });
	assert.equal(result.isError, undefined, result.content?.[0]?.text);
}

test("a monitor materializes a real shallow-clone session on its own context, and a route can chain onto another context", async () => {
	const fixture = buildFixture();
	const { store, root, repo } = fixture;
	try {
		const tools = await loadTools(fixture);
		const monitorRuntime = tools.get("monitor_runtime");
		const contexts = tools.get("tend");
		const inboxEvents = tools.get("inbox_events");
		assert.ok(monitorRuntime && contexts && inboxEvents, "monitor_runtime, contexts, inbox_events tools should register");

		const contextDefaults = { repoUrl: repo, defaultBranch: "main", sessionStartPolicy: "manual", cwd: root };
		await upsert(contexts, "context", { id: "context-a", name: "A", model: "model-a", ...contextDefaults });
		await upsert(contexts, "context", { id: "context-b", name: "B", model: "model-b", ...contextDefaults });
		await upsert(contexts, "inbox", { id: "self-inbox", contextId: "context-a" });
		await upsert(contexts, "inbox", { id: "chain-inbox", contextId: "context-a" });
		await upsert(contexts, "monitor", {
			id: "monitor-self",
			contextId: "context-a",
			sourceType: "github",
			inboxId: "self-inbox",
			routes: [{ event: "self_event", action: "context_session", start: false }],
		});
		await upsert(contexts, "monitor", {
			id: "monitor-chain",
			contextId: "context-a",
			sourceType: "github",
			inboxId: "chain-inbox",
			// The chain edge: a monitor on context-a materializes the session on context-b.
			routes: [{ event: "chain_event", action: "context_session", targetContextId: "context-b", start: false }],
		});

		await inboxEvents.execute("test-call", {
			action: "emit",
			inboxId: "self-inbox",
			event: { id: "evt-self", type: "self_event", dedupeKey: "self:1", payload: {} },
		});
		await inboxEvents.execute("test-call", {
			action: "emit",
			inboxId: "chain-inbox",
			event: { id: "evt-chain", type: "chain_event", dedupeKey: "chain:1", payload: {} },
		});

		const dispatch = (id) =>
			monitorRuntime.execute("test-call", { action: "dispatch", id, deliver: false, force: true }, undefined, undefined, { cwd: root });

		// Baseline: same-context routing materializes a real cloned session on context-a.
		const selfResult = await dispatch("monitor-self");
		assert.equal(selfResult.isError, undefined, selfResult.content?.[0]?.text);
		const selfDispatched = selfResult.details.dispatched.filter((d) => d.request?.tool === "context_session");
		assert.equal(selfDispatched.length, 1, "self monitor routed one context_session");
		assert.equal(selfDispatched[0].request.args.contextId, "context-a", "self route targets its own context");
		const selfSession = sessionRecords(store).find((s) => s.contextId === "context-a");
		assert.ok(selfSession, "a session record was materialized on context-a");
		assert.ok(existsSync(path.join(selfSession.workspacePath, ".git")), "context-a workspace is a real git clone");
		assert.equal(selfSession.model, "model-a", "same-context session keeps context-a's model");

		// Slice 2 (reimagine-tend): the successful run is journaled as one causal
		// chain — claim mints a runId that threads through routing, the session
		// record, and the session_created journal record.
		const journal = readRecords(path.join(store, "journal"), { limit: 1000 }).records;
		const forEvent = (kind) => journal.filter((record) => record.kind === kind && record.eventId === "evt-self");
		const claimedRecord = forEvent("event_claimed")[0];
		const routedRecord = forEvent("event_routed")[0];
		assert.ok(claimedRecord, "event_claimed journaled for the successful dispatch");
		assert.ok(routedRecord, "event_routed journaled for the successful dispatch");
		const runId = claimedRecord.runId;
		assert.ok(typeof runId === "string" && runId.length > 0, "claim minted a runId");
		assert.equal(routedRecord.runId, runId, "routed record carries the claim's runId");
		assert.equal(selfSession.runId, runId, "the materialized session record carries the runId");
		const createdRecord = journal.find((record) => record.kind === "session_created" && record.sessionId === selfSession.id);
		assert.ok(createdRecord, "session_created journaled for the materialized session");
		assert.equal(createdRecord.runId, runId, "session_created carries the runId");

		// The vision mechanic: chain-via-route materializes the session on context-b.
		const chainResult = await dispatch("monitor-chain");
		assert.equal(chainResult.isError, undefined, chainResult.content?.[0]?.text);
		const chainDispatched = chainResult.details.dispatched.filter((d) => d.request?.tool === "context_session");
		assert.equal(chainDispatched.length, 1, "chain monitor routed one context_session");
		assert.equal(chainDispatched[0].request.args.contextId, "context-b", "chain route targets context-b, not the monitor's context-a");
		const chainSession = sessionRecords(store).find((s) => s.contextId === "context-b");
		assert.ok(chainSession, "a session record was materialized on the chained context-b");
		assert.ok(existsSync(path.join(chainSession.workspacePath, ".git")), "context-b workspace is a real git clone");
		assert.match(chainSession.workspacePath, /context-b/, "chained workspace lives under context-b");
		assert.equal(chainSession.model, "model-b", "chained session adopts the TARGET context-b's model, not the monitor's context-a");
	} finally {
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("context_sessions move rejects a sessionKey collision in the destination context", async () => {
	const fixture = buildFixture();
	const { root, repo } = fixture;
	try {
		const tools = await loadTools(fixture);
		const contexts = tools.get("tend");
		const sessions = tools.get("sessions");
		const contextDefaults = { repoUrl: repo, defaultBranch: "main", sessionStartPolicy: "manual", cwd: root };
		await upsert(contexts, "context", { id: "context-a", name: "A", ...contextDefaults });
		await upsert(contexts, "context", { id: "context-b", name: "B", ...contextDefaults });

		const ctx = { cwd: root };
		// Two sessions that share the SAME explicit sessionKey, one per context.
		const a = await sessions.execute("test-call", { action: "enter", contextId: "context-a", sessionKey: "shared", fork: false }, undefined, undefined, ctx);
		assert.equal(a.isError, undefined, a.content?.[0]?.text);
		const b = await sessions.execute("test-call", { action: "enter", contextId: "context-b", sessionKey: "shared", fork: false }, undefined, undefined, ctx);
		assert.equal(b.isError, undefined, b.content?.[0]?.text);

		// Moving A into context-b collides with B's identical sessionKey and is rejected.
		const moved = await sessions.execute("test-call", { action: "move", id: a.details.session.id, contextId: "context-b" }, undefined, undefined, ctx);
		assert.equal(moved.isError, true, "move into a sessionKey collision is rejected");
		const got = await sessions.execute("test-call", { action: "get", id: a.details.session.id }, undefined, undefined, ctx);
		assert.equal(got.details.session.contextId, "context-a", "the collided session was left on context-a");
	} finally {
		rmSync(fixture.root, { recursive: true, force: true });
	}
});

test("context_sessions move re-parents a session to another context, preserving its workspace identity, and rejects unknown destinations", async () => {
	const fixture = buildFixture();
	const { root, repo } = fixture;
	try {
		const tools = await loadTools(fixture);
		const contexts = tools.get("tend");
		const sessions = tools.get("sessions");
		assert.ok(contexts && sessions, "contexts + context_sessions tools should register");

		const contextDefaults = { repoUrl: repo, defaultBranch: "main", sessionStartPolicy: "manual", cwd: root };
		await upsert(contexts, "context", { id: "context-a", name: "A", ...contextDefaults });
		await upsert(contexts, "context", { id: "context-b", name: "B", ...contextDefaults });

		const ctx = { cwd: root };
		// Create a real (manual, no Pi spawn) session on context-a.
		const entered = await sessions.execute("test-call", { action: "enter", contextId: "context-a", fork: false }, undefined, undefined, ctx);
		assert.equal(entered.isError, undefined, entered.content?.[0]?.text);
		const session = entered.details.session;
		assert.equal(session.contextId, "context-a");
		const { id, workspacePath, piSessionFile, sessionKey } = session;

		// Move it to context-b.
		const moved = await sessions.execute("test-call", { action: "move", id, contextId: "context-b" }, undefined, undefined, ctx);
		assert.equal(moved.isError, undefined, moved.content?.[0]?.text);
		assert.equal(moved.details.session.contextId, "context-b", "session re-parented to context-b");
		assert.equal(moved.details.fromContextId, "context-a");
		assert.equal(moved.details.toContextId, "context-b");
		// Opaque identity + workspace preserved (nothing on disk moves).
		assert.equal(moved.details.session.id, id, "session id unchanged");
		assert.equal(moved.details.session.workspacePath, workspacePath, "workspace path unchanged");
		assert.equal(moved.details.session.piSessionFile, piSessionFile, "pi session file unchanged");
		assert.equal(moved.details.session.sessionKey, sessionKey, "session key unchanged");
		assert.ok(existsSync(path.join(workspacePath, ".git")), "the original cloned workspace still exists");

		// Persisted: the board groups it under context-b now, not context-a.
		const listB = await sessions.execute("test-call", { action: "list", contextId: "context-b" }, undefined, undefined, ctx);
		assert.ok(listB.details.sessions.some((s) => s.id === id), "context-b lists the moved session");
		const listA = await sessions.execute("test-call", { action: "list", contextId: "context-a" }, undefined, undefined, ctx);
		assert.ok(!listA.details.sessions.some((s) => s.id === id), "context-a no longer lists the moved session");

		// Unknown destination is rejected.
		const bad = await sessions.execute("test-call", { action: "move", id, contextId: "nope" }, undefined, undefined, ctx);
		assert.equal(bad.isError, true, "move to an unknown context errors");
	} finally {
		rmSync(fixture.root, { recursive: true, force: true });
	}
});
