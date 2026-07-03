// Slice 11 of the reimagine-tend plan: the `review_doc` extension tool
// (locked Spec D). Agents publish validated DSL v2 documents into their OWN
// workspace (`<cwd>/.pi/docs/<docId>.json`) — the app reads them through the
// existing bounded file commands, zero new Rust. One validator on both sides:
// the tool imports validateDescriptors from app/view-schema.js into the
// bundle, so a malformed doc is rejected AT PUBLISH with collected errors the
// agent can self-correct from. A published question-form journals ask_posted
// (askId "<docId>#<blockId>") so the Rail's "Waiting on you" sees it.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
	const root = mkdtempSync(path.join(tmpdir(), "pi-contexts-reviewdoc-test-"));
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
		const mod = await import(`${pathToFileURL(instanceFile).href}?home=${encodeURIComponent(home)}`);
		const tools = new Map();
		const pi = {
			on() {},
			registerCommand() {},
			registerTool: (tool) => tools.set(tool.name, tool),
			sendUserMessage() {},
			events: { emit() {} },
		};
		mod.default(pi);
		return { tools };
	} finally {
		if (previousHome === undefined) delete process.env.HOME;
		else process.env.HOME = previousHome;
	}
}

const fixture = buildExtensionFixture();

test.after(() => {
	rmSync(fixture.root, { recursive: true, force: true });
});

function makeWorld() {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-home-"));
	const workspace = mkdtempSync(path.join(tmpdir(), "pi-contexts-ws-"));
	return { home, workspace, ctx: { cwd: workspace, hasUI: false, sessionManager: { getSessionFile: () => undefined }, ui: { setEditorText() {} } } };
}

const GOOD_DOC = {
	id: "pr-131-review",
	title: "PR #131 review",
	blocks: [
		{ type: "section", id: "finding-1", title: "Finding", children: [{ type: "prose", text: "Looks guarded." }] },
		{ type: "callout", tone: "warning", text: "One risk." },
	],
};

test("publish validates with the shared validator, persists to <cwd>/.pi/docs, and get/list read it back", async () => {
	const { home, workspace, ctx } = makeWorld();
	try {
		const { tools } = await loadExtension(home, fixture);
		const reviewDoc = tools.get("review_doc");
		assert.ok(reviewDoc, "review_doc tool is registered");

		const published = await reviewDoc.execute("test-call", { action: "publish", doc: GOOD_DOC }, undefined, undefined, ctx);
		assert.equal(published.isError, undefined, published.content?.[0]?.text);

		const file = path.join(workspace, ".pi", "docs", "pr-131-review.json");
		assert.ok(existsSync(file), "doc lands in the workspace .pi/docs");
		const stored = JSON.parse(readFileSync(file, "utf8"));
		assert.equal(stored.kind, "tend-doc");
		assert.equal(stored.id, "pr-131-review");
		assert.equal(stored.title, "PR #131 review");
		assert.ok(stored.createdAt && stored.updatedAt);
		assert.equal(stored.blocks.length, 2);

		const got = await reviewDoc.execute("test-call", { action: "get", id: "pr-131-review" }, undefined, undefined, ctx);
		assert.equal(got.isError, undefined);
		assert.equal(got.details.doc.id, "pr-131-review");

		const listed = await reviewDoc.execute("test-call", { action: "list" }, undefined, undefined, ctx);
		assert.equal(listed.isError, undefined);
		assert.ok(listed.details.docs.some((doc) => doc.id === "pr-131-review"));

		// Republish updates in place, preserving createdAt and bumping updatedAt.
		const again = await reviewDoc.execute(
			"test-call",
			{ action: "publish", doc: { ...GOOD_DOC, title: "PR #131 review (v2)" } },
			undefined,
			undefined,
			ctx,
		);
		assert.equal(again.isError, undefined);
		const updated = JSON.parse(readFileSync(file, "utf8"));
		assert.equal(updated.title, "PR #131 review (v2)");
		assert.equal(updated.createdAt, stored.createdAt, "createdAt survives republish");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(workspace, { recursive: true, force: true });
	}
});

test("a malformed doc is rejected at publish with the collected validator errors; nothing is written", async () => {
	const { home, workspace, ctx } = makeWorld();
	try {
		const { tools } = await loadExtension(home, fixture);
		const reviewDoc = tools.get("review_doc");

		const rejected = await reviewDoc.execute(
			"test-call",
			{ action: "publish", doc: { id: "bad-doc", title: "x", blocks: [{ type: "script" }, { type: "prose" }] } },
			undefined,
			undefined,
			ctx,
		);
		assert.equal(rejected.isError, true, "invalid docs are refused");
		const text = rejected.content?.[0]?.text ?? "";
		assert.match(text, /unknown-type|unknown descriptor/i, "unknown block surfaced");
		assert.match(text, /missing-required-prop|missing required/i, "missing prose text surfaced — errors are COLLECTED");
		assert.ok(!existsSync(path.join(workspace, ".pi", "docs", "bad-doc.json")), "nothing persisted");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(workspace, { recursive: true, force: true });
	}
});

test("hostile doc ids cannot escape .pi/docs", async () => {
	const { home, workspace, ctx } = makeWorld();
	try {
		const { tools } = await loadExtension(home, fixture);
		const reviewDoc = tools.get("review_doc");
		const evil = await reviewDoc.execute(
			"test-call",
			{ action: "publish", doc: { id: "../../escape", title: "x", blocks: [{ type: "prose", text: "hi" }] } },
			undefined,
			undefined,
			ctx,
		);
		assert.equal(evil.isError, true, "traversal ids are refused");
		assert.ok(!existsSync(path.join(workspace, "..", "escape.json")), "no escape write");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(workspace, { recursive: true, force: true });
	}
});

test("publishing a question-form journals ask_posted so the Rail can queue it", async () => {
	const { home, workspace, ctx } = makeWorld();
	try {
		const { tools } = await loadExtension(home, fixture);
		const reviewDoc = tools.get("review_doc");
		const doc = {
			id: "review-with-ask",
			title: "Needs a decision",
			blocks: [
				{ type: "prose", text: "Summary." },
				{
					type: "question-form",
					id: "q-block",
					questions: [{ id: "q1", title: "Blocking?", mode: "single", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }] }],
				},
			],
		};
		const published = await reviewDoc.execute("test-call", { action: "publish", doc }, undefined, undefined, ctx);
		assert.equal(published.isError, undefined, published.content?.[0]?.text);

		const records = readRecords(path.join(home, ".pi", "tend", "journal"), { limit: 100 }).records;
		const asks = records.filter((record) => record.kind === "ask_posted");
		assert.equal(asks.length, 1, "one ask_posted per question-form block");
		assert.equal(asks[0].data.askId, "review-with-ask#q-block");
		assert.equal(asks[0].data.docId, "review-with-ask");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(workspace, { recursive: true, force: true });
	}
});
