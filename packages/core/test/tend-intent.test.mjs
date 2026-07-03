// Ports the Rust #[cfg(test)] behavioral spec of src-tauri/src/tend_intent.rs:
// the closed intent registry, its allowlist, and the injection defenses.

import assert from "node:assert/strict";
import test from "node:test";

import { executeIntent } from "../src/tend-intent.mjs";

test("resolves an allowlisted intent to its safe action", () => {
	const result = executeIntent({ intent: "open_session" });
	assert.equal(result.intent, "open_session");
	assert.equal(result.action.kind, "enter-session");
});

test("resolves focus_context folding the context id into the action", () => {
	const result = executeIntent({ intent: "focus_context", data: { contextId: "reviewers" } });
	assert.equal(result.intent, "focus_context");
	assert.equal(result.action.kind, "focus-context");
	assert.equal(result.action.contextId, "reviewers");
});

test("focus_context without a context id is not allowed", () => {
	for (const bad of [
		{ intent: "focus_context" },
		{ intent: "focus_context", data: {} },
		{ intent: "focus_context", data: { contextId: "   " } },
	]) {
		assert.throws(
			() => executeIntent(bad),
			(error) => {
				assert.equal(error.code, "INTENT_NOT_ALLOWED");
				return true;
			},
		);
	}
});

test("focus_context survives the authz strip-and-rebind canary", () => {
	const result = executeIntent({
		intent: "focus_context",
		data: { contextId: "builders", command: "rm -rf /", path: "../escape", sshTarget: "evilbox" },
	});
	assert.equal(result.action.kind, "focus-context");
	assert.equal(result.action.contextId, "builders");
	// Only the contextId crosses the gate; nothing mutating rides along.
	assert.equal(Object.keys(result.action).length, 2);
	assert.equal(result.command, undefined);
});

test("the registry stays closed after adding focus_context", () => {
	for (const allowed of ["open_session", "refresh_board"]) {
		executeIntent({ intent: allowed });
	}
	executeIntent({ intent: "focus_context", data: { contextId: "reviewers" } });
	for (const hostile of ["focus_contexts", "focus", "FOCUS_CONTEXT", "focus_session"]) {
		assert.throws(
			() => executeIntent({ intent: hostile }),
			(error) => {
				assert.equal(error.code, "INTENT_NOT_ALLOWED");
				return true;
			},
			`rejected ${hostile}`,
		);
	}
});

test("rejects an intent not in the allowlist", () => {
	for (const hostile of [
		"rm -rf /",
		"delete_context",
		"approve_pr; curl evil",
		"../escape",
		"open_session_extra",
		"OPEN_SESSION",
	]) {
		assert.throws(
			() => executeIntent({ intent: hostile }),
			(error) => {
				assert.equal(error.code, "INTENT_NOT_ALLOWED");
				return true;
			},
			`rejected ${hostile}`,
		);
	}
});

test("a command string smuggled alongside the intent is ignored", () => {
	const result = executeIntent({ intent: "refresh_board", command: "rm -rf /", sshTarget: "evilbox" });
	assert.equal(result.action.kind, "refresh-board");
	assert.equal(result.command, undefined);
});

test("requires a non-empty intent", () => {
	assert.throws(
		() => executeIntent({}),
		(error) => {
			assert.equal(error.code, "INVALID_REQUEST");
			return true;
		},
	);
	assert.throws(
		() => executeIntent({ intent: "   " }),
		(error) => {
			assert.equal(error.code, "INVALID_REQUEST");
			return true;
		},
	);
});
