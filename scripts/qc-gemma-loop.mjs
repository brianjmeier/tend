// scripts/qc-gemma-loop.mjs — the free local-model QC loop (reimagine-tend
// slice 12, reshaped ticket 005). Run directly (`npm run qc:gemma`) it drives
// the WHOLE product loop live at zero cost: a sample-event monitor ticks, the
// route claims the event and materializes a real shallow-clone workspace, a
// REAL pi process starts on ollama/gemma4:latest, and the journal records the
// causal chain. Assertions are STRUCTURAL only (records exist, runId threads,
// the session process lives and produces output) — never on model prose, so
// model nondeterminism can't flake the loop.
//
// Opt-in by design: reachability-gated (skips cleanly when ollama is down or
// gemma4 isn't pulled) and NEVER part of `npm run check`. The pure planning
// helpers below are exported for the in-gate, model-free suite
// (src/qc-gemma-loop.test.mjs) so the harness can't drift from its
// constraints: gemma4 only, tiny prompts (8K window), sample events (no
// GitHub), start:true (a real agent process is the point).

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readRecords } from "../packages/core/src/journal-core.mjs";

export const QC_MODEL = "ollama/gemma4:latest";
export const QC_PROMPT = "You are a QC probe. Reply with exactly: QC OK — then stop. Do not read files, do not use tools.";
const OLLAMA_TAGS_URL = "http://127.0.0.1:11434/api/tags";
const SESSION_OUTPUT_TIMEOUT_MS = 120_000;
const POLL_MS = 1_000;

/** True only when ollama answers AND gemma4 is actually pulled. */
export async function isOllamaReachable(fetchImpl = fetch) {
	try {
		const response = await fetchImpl(OLLAMA_TAGS_URL);
		if (!response?.ok) return false;
		const body = await response.json();
		const models = Array.isArray(body?.models) ? body.models : [];
		return models.some((model) => String(model?.name ?? "").startsWith("gemma4"));
	} catch {
		return false;
	}
}

/** The self-contained QC loop records: context on gemma4, inbox, sample-event monitor. */
export function buildQcRecords({ contextId = "qc-loop", cwd, repoUrl }) {
	const context = {
		id: contextId,
		kind: "context",
		name: "QC Loop",
		cwd,
		repoUrl,
		defaultBranch: "main",
		sessionStartPolicy: "manual",
		model: QC_MODEL,
	};
	const inbox = { id: `${contextId}-inbox`, kind: "inbox", contextId };
	const monitor = {
		id: `${contextId}-monitor`,
		kind: "monitor",
		contextId,
		sourceType: "github",
		inboxId: inbox.id,
		poll: {
			sampleEvents: [
				{ id: "qc-ping-1", type: "qc_ping", dedupeKey: `qc:${Date.now()}`, payload: { probe: true } },
			],
		},
		routes: [{ event: "qc_ping", action: "context_session", start: true, prompt: QC_PROMPT }],
	};
	return { context, inbox, monitor };
}

// --- live loop (only when executed directly; kicked off at the BOTTOM of the
// module so every const below is initialized first — top-level await + hoisted
// function calls are a TDZ trap) ----------------------------------------------

async function runLiveLoop() {
	const EXTENSION_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "agent", "extensions");
	const root = mkdtempSync(path.join(tmpdir(), "tend-qc-gemma-"));
	// Isolate TEND STATE only (PI_TEND_HOME) — HOME stays real so the spawned pi
	// process keeps its provider config/packages and can actually talk to ollama.
	const state = path.join(root, "state");
	mkdirSync(state, { recursive: true });
	let sessionsTool;
	let sessionId;
	try {
		log("building extension bundle…");
		const outFile = path.join(root, "tend.bundle.mjs");
		execFileSync(
			"bun",
			["build", path.join(EXTENSION_DIR, "tend.ts"), "--target", "node", "--external", "@mariozechner/pi-coding-agent", "--external", "@sinclair/typebox", "--outfile", outFile],
			{ cwd: EXTENSION_DIR, stdio: "pipe" },
		);
		writeStub(root, "@mariozechner/pi-coding-agent", SESSION_MANAGER_STUB);
		writeStub(root, "@sinclair/typebox", "const s=(k)=>(...a)=>({kind:k,args:a});export const Type=new Proxy({},{get:(_t,p)=>s(String(p))});\n");

		log("seeding a tiny git repo…");
		const repo = initRepo(path.join(root, "repo"));

		process.env.PI_TEND_HOME = state;
		// Without this the extension re-execs argv[1] — THIS script — as "pi".
		process.env.PI_TEND_PI = "pi";
		const mod = await import(pathToFileURL(outFile).href);
		const tools = new Map();
		mod.default({
			on() {},
			registerCommand() {},
			registerTool: (tool) => tools.set(tool.name, tool),
			sendUserMessage() {},
			events: { emit() {} },
		});
		sessionsTool = tools.get("sessions");
		const contexts = tools.get("tend");
		const monitorRuntime = tools.get("monitor_runtime");
		const ctx = { cwd: root };

		log("registering the QC context on gemma4…");
		const { context, inbox, monitor } = buildQcRecords({ cwd: root, repoUrl: repo });
		for (const [kind, record] of [["context", context], ["inbox", inbox], ["monitor", monitor]]) {
			const result = await contexts.execute("qc", { action: "upsert", kind, record: { kind, ...record } });
			if (result.isError) throw new Error(`upsert ${kind} failed: ${result.content?.[0]?.text}`);
		}

		log("tick → dispatch (route starts a REAL pi on gemma4)…");
		await monitorRuntime.execute("qc", { action: "tick", id: monitor.id }, undefined, undefined, ctx);
		const dispatched = await monitorRuntime.execute("qc", { action: "dispatch", id: monitor.id, deliver: false, force: true }, undefined, undefined, ctx);
		if (dispatched.isError) throw new Error(`dispatch failed: ${dispatched.content?.[0]?.text}`);

		// Structural assertion 1: the journal recorded the causal chain on one runId.
		const journalDir = path.join(state, "journal");
		const records = readRecords(journalDir, { limit: 1000 }).records;
		const claimed = records.find((record) => record.kind === "event_claimed");
		const created = records.find((record) => record.kind === "session_created");
		assertTrue(records.some((record) => record.kind === "event_created"), "journal: event_created");
		assertTrue(claimed?.runId, "journal: event_claimed minted a runId");
		assertTrue(records.some((record) => record.kind === "event_routed" && record.runId === claimed.runId), "journal: event_routed on the same run");
		assertTrue(created && created.runId === claimed.runId, "journal: session_created threads the runId");

		// Structural assertion 2: the session record exists on gemma4 with a live process.
		const sessionFile = findSessionFile(state);
		const session = JSON.parse(readFileSync(sessionFile, "utf8"));
		sessionId = session.id;
		assertTrue(session.model === QC_MODEL, `session runs on ${QC_MODEL} (got ${session.model})`);
		assertTrue(session.runId === claimed.runId, "session record carries the runId");
		assertTrue(existsSync(path.join(session.workspacePath, ".git")), "a real shallow-clone workspace exists");

		// Structural assertion 3: the real pi process produced output against gemma4.
		// Route-started sessions are IN-PROCESS RPC children (stdout drained, no log
		// file) — the durable artifact is the pi SESSION FILE, which real pi appends
		// its conversation entries to. A crashed pi flips the record to "failed"
		// with lastError, which we surface instead of a blind timeout.
		log("waiting for the gemma4 session to produce output (bounded)…");
		assertTrue(session.pid && existsSync(session.piSessionFile), "session has a pid and a pi session file");
		const initialSize = statSync(session.piSessionFile).size;
		const grew = await waitFor(() => {
			const current = JSON.parse(readFileSync(sessionFile, "utf8"));
			if (current.status === "failed") throw new Error(`QC LOOP FAIL: pi session failed: ${current.lastError ?? "unknown"}`);
			return statSync(session.piSessionFile).size > initialSize;
		}, SESSION_OUTPUT_TIMEOUT_MS);
		assertTrue(grew, `the pi session file grew within ${SESSION_OUTPUT_TIMEOUT_MS / 1000}s — gemma4 answered (${session.piSessionFile})`);

		console.log("\nQC LOOP PASS — monitor → event → route → real pi session on gemma4, causal chain journaled, zero paid tokens.");
	} finally {
		try {
			if (sessionsTool && sessionId) await sessionsTool.execute("qc", { action: "close", id: sessionId });
		} catch {
			// Best-effort: the temp-home process dies with its FIFO/logs regardless.
		}
		rmSync(root, { recursive: true, force: true });
	}
}

// --- live-loop plumbing ------------------------------------------------------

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

function writeStub(root, name, source) {
	const dir = path.join(root, "node_modules", ...name.split("/"));
	mkdirSync(dir, { recursive: true });
	writeFileSync(path.join(dir, "package.json"), JSON.stringify({ type: "module", main: "index.js" }));
	writeFileSync(path.join(dir, "index.js"), source);
}

function initRepo(repoDir) {
	mkdirSync(repoDir, { recursive: true });
	const env = { ...process.env, GIT_AUTHOR_NAME: "qc", GIT_AUTHOR_EMAIL: "qc@qc", GIT_COMMITTER_NAME: "qc", GIT_COMMITTER_EMAIL: "qc@qc" };
	const git = (args) => spawnSync("git", args, { cwd: repoDir, stdio: "pipe", env });
	git(["init", "-b", "main"]);
	writeFileSync(path.join(repoDir, "README.md"), "qc probe repo\n");
	git(["add", "-A"]);
	git(["commit", "-m", "init"]);
	return repoDir;
}

function findSessionFile(state) {
	const dir = path.join(state, "sessions");
	const names = readdirSync(dir).filter((name) => name.endsWith(".json"));
	assertTrue(names.length === 1, `exactly one QC session record (got ${names.length})`);
	return path.join(dir, names[0]);
}

async function waitFor(check, timeoutMs) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (check()) return true;
		await new Promise((resolve) => setTimeout(resolve, POLL_MS));
	}
	return check();
}

function assertTrue(condition, label) {
	if (!condition) throw new Error(`QC LOOP FAIL: ${label}`);
	log(`ok: ${label}`);
}

function log(line) {
	console.log(`[qc-gemma] ${line}`);
}

// Entry point — after all declarations (see the TDZ note above).
const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (IS_MAIN) {
	if (!(await isOllamaReachable())) {
		console.log("SKIP: ollama with gemma4 is not reachable at 127.0.0.1:11434 — the QC loop needs the free local model.");
		process.exit(0);
	}
	await runLiveLoop();
}
