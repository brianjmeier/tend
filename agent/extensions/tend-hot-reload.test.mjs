import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

// The "demo" recipe defines one context, one inbox, one monitor.
const DEMO_RECIPE = `import { defineContext, defineInbox, defineMonitor } from "./define.mjs";
export default ({ cwd }) =>
\tdefineContext({
\t\tid: "demo",
\t\tname: "Demo",
\t\trecipe: {
\t\t\tcontext: { cwd, newSession: { input: "pr", label: "Demo it" } },
\t\t\tinboxes: [defineInbox({ id: "demo-inbox" })],
\t\t\tmonitors: [defineMonitor({ id: "demo-monitor-a", sourceType: "github", inboxId: "demo-inbox" })],
\t\t},
\t});
`;

// Build tend.ts into <root>/ext so CONTEXT_CODE_DIR resolves to <root>/contexts
// (an isolated recipe dir), and point durable storage at <root>/store.
function buildFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-contexts-hot-reload-"));
	const extDir = path.join(root, "ext");
	const contextsDir = path.join(root, "contexts");
	const store = path.join(root, "store");
	mkdirSync(extDir, { recursive: true });
	mkdirSync(contextsDir, { recursive: true });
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
	writeStubModule(root, "@mariozechner/pi-coding-agent", "export class SessionManager {}\n");
	writeStubModule(
		root,
		"@sinclair/typebox",
		"const schema=(k)=>(...a)=>({kind:k,args:a});export const Type=new Proxy({},{get:(_t,p)=>schema(String(p))});\n",
	);
	copyFileSync(path.join(EXTENSION_DIR, "..", "contexts", "define.mjs"), path.join(contextsDir, "define.mjs"));
	writeFileSync(path.join(contextsDir, "demo.mjs"), DEMO_RECIPE, "utf8");
	return { root, outFile, contextsDir, store };
}

async function loadTools(fixture) {
	// The bundle captures TEND_HOME (from PI_TEND_HOME) at module-eval time,
	// so the override only needs to be live across the import. Restore it
	// immediately afterward — bun runs all test files in one process and leaking
	// PI_TEND_HOME would poison sibling suites that isolate via HOME.
	const previous = process.env.PI_TEND_HOME;
	process.env.PI_TEND_HOME = fixture.store;
	try {
		const mod = await import(`${pathToFileURL(fixture.outFile).href}?store=${encodeURIComponent(fixture.store)}`);
		const tools = new Map();
		const pi = { on() {}, registerCommand() {}, registerTool: (tool) => tools.set(tool.name, tool), events: { emit() {} } };
		mod.default(pi);
		return tools;
	} finally {
		if (previous === undefined) delete process.env.PI_TEND_HOME;
		else process.env.PI_TEND_HOME = previous;
	}
}

const KIND_DIR = { context: "contexts", source: "sources", monitor: "monitors", inbox: "inboxes" };
const recordPath = (store, kind, id) => path.join(store, KIND_DIR[kind], `${id}.json`);
const schedulerPath = (store, monitorId) => path.join(store, "scheduler", `${monitorId}.json`);
const eventPath = (store, inboxId, eventId) => path.join(store, "events", inboxId, `${eventId}.json`);
const syncDemo = (monitorRuntime, root) =>
	monitorRuntime.execute("test-call", { action: "sync_code", id: "demo" }, undefined, undefined, { cwd: root });

test("sync prunes the context's orphan inbox/monitor records (+ scheduler) and re-sync preserves in-flight inbox events", async () => {
	const fixture = buildFixture();
	const { store, root } = fixture;
	try {
		const tools = await loadTools(fixture);
		const monitorRuntime = tools.get("monitor_runtime");
		const contexts = tools.get("tend");
		const inboxEvents = tools.get("inbox_events");
		assert.ok(monitorRuntime && contexts && inboxEvents, "monitor_runtime, contexts, inbox_events tools should register");

		// Pre-seed orphan records the recipe does NOT define, plus a running scheduler
		// for the orphan monitor, plus an UNRELATED context that must survive.
		await contexts.execute("test-call", {
			action: "upsert",
			kind: "inbox",
			record: { id: "demo-orphan-inbox", kind: "inbox", contextId: "demo" },
		});
		await contexts.execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: { id: "demo-monitor-b", kind: "monitor", contextId: "demo", sourceType: "github", inboxId: "demo-inbox" },
		});
		await contexts.execute("test-call", {
			action: "upsert",
			kind: "context",
			record: { id: "other", kind: "context", name: "Other", cwd: root },
		});
		await contexts.execute("test-call", {
			action: "upsert",
			kind: "monitor",
			record: { id: "other-monitor", kind: "monitor", contextId: "other", sourceType: "github", inboxId: "other-inbox" },
		});
		mkdirSync(path.join(store, "scheduler"), { recursive: true });
		writeFileSync(
			schedulerPath(store, "demo-monitor-b"),
			JSON.stringify({ monitorId: "demo-monitor-b", status: "running", intervalMs: 300000 }),
			"utf8",
		);

		// Sync the recipe (defines only demo-inbox + demo-monitor-a). Pruning removes
		// the orphan inbox/monitor that share the context id but aren't in the recipe.
		const first = await syncDemo(monitorRuntime, root);
		assert.equal(first.isError, undefined, first.content?.[0]?.text);
		const pruned = first.details?.synced?.find((entry) => entry.id === "demo")?.pruned ?? [];
		assert.ok(
			pruned.some((p) => p.kind === "monitor" && p.id === "demo-monitor-b"),
			`orphan monitor should be reported pruned: ${JSON.stringify(pruned)}`,
		);
		assert.ok(pruned.some((p) => p.kind === "inbox" && p.id === "demo-orphan-inbox"), "orphan inbox should be reported pruned");

		assert.equal(existsSync(recordPath(store, "monitor", "demo-monitor-b")), false, "orphan monitor record pruned");
		assert.equal(existsSync(schedulerPath(store, "demo-monitor-b")), false, "orphan monitor scheduler pruned");
		assert.equal(existsSync(recordPath(store, "inbox", "demo-orphan-inbox")), false, "orphan inbox record pruned");

		// Recipe-defined records, the context, and the unrelated context all survive.
		assert.ok(existsSync(recordPath(store, "monitor", "demo-monitor-a")), "recipe monitor present");
		assert.ok(existsSync(recordPath(store, "inbox", "demo-inbox")), "recipe inbox present");
		assert.ok(existsSync(recordPath(store, "context", "demo")), "context present");
		assert.ok(existsSync(recordPath(store, "monitor", "other-monitor")), "unrelated context's monitor untouched");

		// The recipe's newSession CTA config must land on the context record —
		// the board payload spreads records verbatim, so dropping it here is what
		// silently hides the per-context "+ New session" affordance.
		const demoRecord = JSON.parse(readFileSync(recordPath(store, "context", "demo"), "utf8"));
		assert.deepEqual(demoRecord.newSession, { input: "pr", label: "Demo it" }, "newSession passes through to the record");

		// An in-flight pending inbox event must survive a re-sync of the same recipe.
		await inboxEvents.execute("test-call", {
			action: "emit",
			inboxId: "demo-inbox",
			event: { id: "evt-1", type: "demo", dedupeKey: "demo:1", payload: { n: 1 } },
		});
		const eventFile = eventPath(store, "demo-inbox", "evt-1");
		assert.ok(existsSync(eventFile), "in-flight inbox event written");

		const second = await syncDemo(monitorRuntime, root);
		assert.equal(second.isError, undefined, second.content?.[0]?.text);
		assert.deepEqual(second.details?.synced?.find((entry) => entry.id === "demo")?.pruned, [], "re-sync prunes nothing new");
		assert.ok(existsSync(eventFile), "in-flight inbox event survives the re-sync");
		const event = JSON.parse(readFileSync(eventFile, "utf8"));
		assert.equal(event.status, "pending");
		assert.deepEqual(event.payload, { n: 1 });
		assert.ok(existsSync(recordPath(store, "monitor", "demo-monitor-a")), "recipe monitor still present after re-sync");
	} finally {
		rmSync(fixture.root, { recursive: true, force: true });
	}
});
