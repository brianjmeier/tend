/**
 * Characterization tests for mcp-run-store.ts
 *
 * These tests lock down the observable behavior of createRunState so that
 * future refactors cannot silently change write semantics.
 */

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// bun resolves .ts imports directly — no bundle step needed here.
const EXT_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * Build a minimal ToolCodeRunRecord that satisfies the shape expected by
 * createRunState / writeRunRecord without depending on private helpers.
 */
function makeRecord(id, home) {
	return {
		id,
		name: "test-snippet",
		status: "running",
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString(),
		details: null,
		savedId: null,
		// The module derives RUNS_DIR from HOME, so we override that via env.
	};
}

/**
 * Run a callback with HOME redirected to a temp directory, then restore it.
 * Returns the temp directory path for assertions.
 */
async function withTempHome(fn) {
	const tmp = mkdtempSync(path.join(tmpdir(), "mcp-run-store-test-"));
	const prev = process.env.HOME;
	const prevToolCodeHome = process.env.PI_TOOL_CODE_HOME;
	process.env.HOME = tmp;
	process.env.PI_TOOL_CODE_HOME = path.join(tmp, ".pi", "tool-code");
	try {
		return await fn(tmp);
	} finally {
		if (prev === undefined) delete process.env.HOME;
		else process.env.HOME = prev;
		if (prevToolCodeHome === undefined) delete process.env.PI_TOOL_CODE_HOME;
		else process.env.PI_TOOL_CODE_HOME = prevToolCodeHome;
		rmSync(tmp, { recursive: true, force: true });
	}
}

// We import after the helper definitions so the module picks up the correct
// HOME at evaluation time — bun caches modules, but we reset HOME inside each
// test via a dynamic import with a cache-busting query string.
async function loadStore(home) {
	const cacheBust = encodeURIComponent(home);
	const url = new URL(`./mcp-run-store.ts?h=${cacheBust}`, import.meta.url);
	return import(url.href);
}

test("createRunState.onProgressChange writes to disk on every call (no throttle)", async () => {
	await withTempHome(async (tmp) => {
		const { createRunState, writeRunRecord, readRunRecord, RUNS_DIR } =
			await loadStore(tmp);

		const id = `tc_test_${Date.now().toString(36)}`;
		const record = makeRecord(id, tmp);

		// Write the initial record so readRunRecord can find it.
		writeRunRecord(record);

		const state = createRunState(record, undefined);

		// --- call 1 ---
		state.onProgressChange({ phase: "init" });
		const after1 = readRunRecord(id);
		assert.ok(after1, "record must exist after first onProgressChange call");
		assert.equal(after1.details?.phase, "init", "phase written after call 1");

		// --- call 2 (immediately after, well within any 1-second throttle) ---
		state.onProgressChange({ phase: "running" });
		const after2 = readRunRecord(id);
		assert.ok(after2, "record must exist after second onProgressChange call");
		assert.equal(after2.details?.phase, "running", "phase updated immediately on call 2 — no throttle");

		// --- call 3 ---
		state.onProgressChange({ phase: "done" });
		const after3 = readRunRecord(id);
		assert.equal(after3.details?.phase, "done", "phase updated immediately on call 3 — no throttle");
	});
});

test("createRunState.onTraceChange delegates to onProgressChange (writes trace on every call)", async () => {
	await withTempHome(async (tmp) => {
		const { createRunState, writeRunRecord, readRunRecord } =
			await loadStore(tmp);

		const id = `tc_trace_${Date.now().toString(36)}`;
		const record = makeRecord(id, tmp);
		writeRunRecord(record);

		const state = createRunState(record, undefined);

		const entry1 = { tool: "bash", args: {}, ok: true, text: "hello" };
		state.onTraceChange([entry1]);
		const after1 = readRunRecord(id);
		assert.equal(after1.details?.trace?.length, 1, "trace length 1 after first onTraceChange");

		const entry2 = { tool: "bash", args: {}, ok: true, text: "world" };
		state.onTraceChange([entry1, entry2]);
		const after2 = readRunRecord(id);
		assert.equal(after2.details?.trace?.length, 2, "trace length 2 written immediately — not deferred");
	});
});

test("createRunState returns correct runId and reads resumeTrace from prior run", async () => {
	await withTempHome(async (tmp) => {
		const { createRunState, writeRunRecord, readRunRecord } =
			await loadStore(tmp);

		// Create a prior run with a trace.
		const priorId = `tc_prior_${Date.now().toString(36)}`;
		const priorRecord = makeRecord(priorId, tmp);
		priorRecord.details = {
			runId: priorId,
			name: "prior",
			trace: [{ tool: "bash", args: {}, ok: true, text: "prior trace" }],
		};
		writeRunRecord(priorRecord);

		// Create a new run that resumes from the prior.
		const newId = `tc_new_${Date.now().toString(36)}`;
		const newRecord = makeRecord(newId, tmp);
		writeRunRecord(newRecord);

		const state = createRunState(newRecord, priorId);

		assert.equal(state.runId, newId, "runId is the new run's id");
		assert.equal(state.resumeTrace?.length, 1, "resumeTrace loaded from prior run");
		assert.equal(state.resumeTrace?.[0].text, "prior trace", "correct prior trace entry");
		assert.equal(state.firstMiss, Number.POSITIVE_INFINITY, "firstMiss starts at POSITIVE_INFINITY");
	});
});

test("writeRunRecord + readRunRecord round-trip", async () => {
	await withTempHome(async (tmp) => {
		const { writeRunRecord, readRunRecord } = await loadStore(tmp);

		const id = `tc_rr_${Date.now().toString(36)}`;
		const record = makeRecord(id, tmp);
		record.details = { runId: id, name: "snippet", trace: [], phase: "init" };

		writeRunRecord(record);
		const roundTripped = readRunRecord(id);

		assert.ok(roundTripped, "record round-trips through disk");
		assert.equal(roundTripped.id, id);
		assert.equal(roundTripped.details?.phase, "init");
	});
});
