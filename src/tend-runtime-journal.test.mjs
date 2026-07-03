// Slice 2, CLI side: tools/tend-runtime.mjs journals its session mutations
// through the shared journal-core.mjs. Harness mirrors tend-runtime-move.test.mjs
// (temp PI_TEND_HOME + cache-busted runtime import; node can bust with ?t=,
// unlike bun).

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readRecords } from "../packages/core/src/journal-core.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_FILE = path.join(DIR, "..", "tools", "tend-runtime.mjs");

function writeJson(file, value) {
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

async function loadRuntime(home) {
	process.env.PI_TEND_HOME = home;
	const url = new URL(pathToFileURL(RUNTIME_FILE));
	url.searchParams.set("home", home);
	url.searchParams.set("t", String(Date.now()) + Math.random().toString(36).slice(2));
	return import(url.href);
}

function journalRecords(home) {
	return readRecords(path.join(home, "journal"), { limit: 1000 }).records;
}

function ofKind(records, kind) {
	return records.filter((record) => record.kind === kind);
}

function seedContextsAndSession(home) {
	writeJson(path.join(home, "contexts", "working.json"), { kind: "context", id: "working", name: "Working" });
	writeJson(path.join(home, "contexts", "reviewers.json"), { kind: "context", id: "reviewers", name: "Reviewers" });
	writeJson(path.join(home, "sessions", "work-1.json"), {
		id: "work-1",
		contextId: "working",
		sessionKey: "manual:main",
		workspacePath: "/tmp/work-1",
		piSessionFile: "/tmp/work-1.json",
		status: "waiting",
	});
}

test("CLI moveSession journals session_moved with from/to contexts", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-runtime-journal-"));
	try {
		seedContextsAndSession(home);
		const runtime = await loadRuntime(home);
		runtime.moveSession("work-1", "reviewers");

		const moved = ofKind(journalRecords(home), "session_moved");
		assert.equal(moved.length, 1);
		assert.equal(moved[0].class, "event");
		assert.equal(moved[0].sessionId, "work-1");
		assert.equal(moved[0].contextId, "reviewers", "record carries the destination context");
		assert.equal(moved[0].data.fromContextId, "working");
		assert.equal(moved[0].data.toContextId, "reviewers");
	} finally {
		delete process.env.PI_TEND_HOME;
		rmSync(home, { recursive: true, force: true });
	}
});

test("CLI stopSession journals session_closed / session_archived", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-runtime-journal-"));
	try {
		seedContextsAndSession(home);
		writeJson(path.join(home, "sessions", "work-2.json"), {
			id: "work-2",
			contextId: "working",
			sessionKey: "manual:other",
			workspacePath: "/tmp/work-2",
			piSessionFile: "/tmp/work-2.json",
			status: "waiting",
		});

		const runtime = await loadRuntime(home);
		runtime.stopSession("work-1", "closed");
		runtime.stopSession("work-2", "archived");

		const records = journalRecords(home);
		const closed = ofKind(records, "session_closed");
		const archived = ofKind(records, "session_archived");
		assert.equal(closed.length, 1);
		assert.equal(closed[0].sessionId, "work-1");
		assert.equal(archived.length, 1);
		assert.equal(archived[0].sessionId, "work-2");
	} finally {
		delete process.env.PI_TEND_HOME;
		rmSync(home, { recursive: true, force: true });
	}
});

test("CLI journal writes are fail-soft: mutations succeed when the journal dir is unwritable", async () => {
	const home = mkdtempSync(path.join(tmpdir(), "pi-contexts-runtime-journal-"));
	try {
		seedContextsAndSession(home);
		writeFileSync(path.join(home, "journal"), "not a directory", "utf8");

		const runtime = await loadRuntime(home);
		const moved = runtime.moveSession("work-1", "reviewers");
		assert.equal(moved.session.contextId, "reviewers", "move still succeeds");
	} finally {
		delete process.env.PI_TEND_HOME;
		rmSync(home, { recursive: true, force: true });
	}
});
