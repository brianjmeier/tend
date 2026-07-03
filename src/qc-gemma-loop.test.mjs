// Slice 12 of the reimagine-tend plan: the free local-model QC loop (reshaped
// ticket 005). The LIVE loop (scripts/qc-gemma-loop.mjs run directly) drives a
// real monitor → event → route → pi session on ollama/gemma4:latest and makes
// STRUCTURAL assertions only — it is opt-in, reachability-gated, and never part
// of `npm run check`. THIS suite is the in-gate, model-free half: it pins the
// script's pure planning helpers so the harness can't drift from the
// constraints (gemma4 only, tiny prompts for the 8K window, sample-event
// source so no GitHub/gh spawn, start:true so a real pi process runs).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildQcRecords, isOllamaReachable, QC_MODEL, QC_PROMPT } from "../scripts/qc-gemma-loop.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));

test("the QC loop is pinned to the free local model and a window-safe prompt", () => {
	assert.equal(QC_MODEL, "ollama/gemma4:latest", "gemma4 on ollama is the ONLY test model");
	assert.ok(QC_PROMPT.length > 0 && QC_PROMPT.length <= 500, "prompt stays tiny for gemma4's 8K window");
});

test("buildQcRecords wires a self-contained sample-event loop on gemma4", () => {
	const { context, inbox, monitor } = buildQcRecords({ contextId: "qc-loop", cwd: "/tmp/qc-repo", repoUrl: "/tmp/qc-repo" });

	assert.equal(context.model, QC_MODEL, "the QC context runs on gemma4");
	assert.equal(context.kind, "context");
	assert.equal(inbox.contextId, context.id);

	assert.ok(Array.isArray(monitor.poll?.sampleEvents) && monitor.poll.sampleEvents.length >= 1, "sample events — never a GitHub/gh poll");
	const route = monitor.routes?.[0];
	assert.ok(route, "one route");
	assert.equal(route.action, "context_session");
	assert.equal(route.start, true, "the route starts a REAL pi process — that is the point of the loop");
	assert.equal(route.event, monitor.poll.sampleEvents[0].type, "the route matches the sample event type");
});

test("reachability gate: skips cleanly when ollama is down, proceeds when gemma4 is served", async () => {
	const down = await isOllamaReachable(async () => {
		throw new Error("ECONNREFUSED");
	});
	assert.equal(down, false);

	const noModel = await isOllamaReachable(async () => ({ ok: true, json: async () => ({ models: [{ name: "other:latest" }] }) }));
	assert.equal(noModel, false);

	const up = await isOllamaReachable(async () => ({ ok: true, json: async () => ({ models: [{ name: "gemma4:latest" }] }) }));
	assert.equal(up, true);
});

test("the live loop is opt-in: qc:gemma exists and `check` never runs it", () => {
	const pkg = JSON.parse(readFileSync(path.join(DIR, "..", "package.json"), "utf8"));
	assert.ok(pkg.scripts["qc:gemma"], "opt-in npm script exists");
	assert.ok(!pkg.scripts.check.includes("qc"), "the deterministic gate never runs the model loop");
});
