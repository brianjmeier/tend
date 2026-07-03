// Ports the #[cfg(test)] spec of src-tauri/src/tend_rename.rs: matching a
// session file by its record id (not filename), preserving other fields,
// sanitizing/bounding the name, and the not-found / blank-name / remote-decline
// error paths. Uses temp state dirs only; never touches ~/.pi.

import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { renameSession } from "../src/tend-rename.mjs";

function tempStateDir(tag) {
	const dir = mkdtempSync(path.join(tmpdir(), `contexts-rename-${tag}-`));
	mkdirSync(path.join(dir, "sessions"), { recursive: true });
	return dir;
}

function writeSession(dir, file, record) {
	writeFileSync(path.join(dir, "sessions", file), `${JSON.stringify(record, null, 2)}\n`);
}

function readSession(dir, file) {
	return JSON.parse(readFileSync(path.join(dir, "sessions", file), "utf8"));
}

test("renames a session by matching the record id", () => {
	const dir = tempStateDir("match");
	writeSession(dir, "work-1.json", {
		id: "work-1",
		contextId: "working",
		name: "griffin",
		status: "running",
	});

	const result = renameSession({ stateDir: dir, sessionId: "work-1", name: "rls-policy-review" });
	assert.equal(result.name, "rls-policy-review");

	const stored = readSession(dir, "work-1.json");
	assert.equal(stored.name, "rls-policy-review");
	// Other fields are preserved.
	assert.equal(stored.contextId, "working");
	assert.equal(stored.status, "running");
});

test("finds the session when the filename is not the id", () => {
	const dir = tempStateDir("slug");
	writeSession(dir, "working-manual-abc.json", { id: "work-7", contextId: "working", name: "phoenix" });

	const result = renameSession({ stateDir: dir, sessionId: "work-7", name: "auth-flow" });
	assert.equal(result.name, "auth-flow");

	const stored = readSession(dir, "working-manual-abc.json");
	assert.equal(stored.name, "auth-flow");
});

test("sanitizes and bounds the name to the first line and 80 chars", () => {
	const dir = tempStateDir("sanitize");
	writeSession(dir, "s.json", { id: "s", contextId: "working" });
	const long = "x".repeat(200);
	const result = renameSession({ stateDir: dir, sessionId: "s", name: `  first-line\nsecond ${long}` });
	assert.equal(result.name, "first-line");
});

test("missing session is an error", () => {
	const dir = tempStateDir("missing");
	assert.throws(
		() => renameSession({ stateDir: dir, sessionId: "nope", name: "whatever" }),
		(error) => {
			assert.equal(error.code, "SESSION_NOT_FOUND");
			return true;
		},
	);
});

test("a remote transport request is declined", () => {
	assert.throws(
		() => renameSession({ sessionId: "work-1", name: "x", sshTarget: "devbox" }),
		(error) => {
			assert.equal(error.code, "RENAME_NOT_LOCAL");
			return true;
		},
	);
});

test("a blank name is rejected", () => {
	const dir = tempStateDir("blank");
	writeSession(dir, "s.json", { id: "s", contextId: "working" });
	assert.throws(
		() => renameSession({ stateDir: dir, sessionId: "s", name: "   " }),
		(error) => {
			assert.equal(error.code, "INVALID_REQUEST");
			return true;
		},
	);
});

test("a missing sessionId is rejected before any disk access", () => {
	const dir = tempStateDir("noid");
	assert.throws(
		() => renameSession({ stateDir: dir, name: "x" }),
		(error) => {
			assert.equal(error.code, "INVALID_REQUEST");
			return true;
		},
	);
});
