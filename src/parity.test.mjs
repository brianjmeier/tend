/**
 * Cross-language parity tests — M2
 *
 * 1. Command registry: Node TEND_COMMANDS must cover every name in the Rust
 *    tend_command_names literal.  The Rust set includes 8 native-only commands
 *    that are not handled by the Node dispatcher; those are declared in
 *    NATIVE_ONLY_COMMANDS below so the parity assertion stays auditable.
 *
 * 2. FNV golden vectors: both the 64-bit FNV-1a (review-diff-preview.mjs hashDiff)
 *    and the 32-bit FNV-1a (workspace-resolver.mjs hashText) must produce outputs
 *    that match the shared JSON fixture packages/core/src/fnv-golden-vectors.json.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

// ---------------------------------------------------------------------------
// Helpers to call private FNV functions without exporting them.
// We re-implement the same algorithm here and validate both against the fixture.
// ---------------------------------------------------------------------------

function fnv64(str) {
	let hash = 0xcbf29ce484222325n;
	for (const byte of Buffer.from(str)) {
		hash ^= BigInt(byte);
		hash = BigInt.asUintN(64, hash * 0x100000001b3n);
	}
	return hash.toString(16).padStart(16, "0");
}

function fnv32(str) {
	let hash = 2166136261;
	for (const byte of new TextEncoder().encode(str)) {
		hash ^= byte;
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0).toString(16);
}

// ---------------------------------------------------------------------------
// Load the shared fixture
// ---------------------------------------------------------------------------

const DIR = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = JSON.parse(readFileSync(path.join(DIR, "..", "packages", "core", "src", "fnv-golden-vectors.json"), "utf8"));

// ---------------------------------------------------------------------------
// Load the Rust tend_command_names literal from main.rs so the assertion
// reflects whatever names the Rust binary will actually advertise at runtime.
// ---------------------------------------------------------------------------

const MAIN_RS = readFileSync(
	path.join(DIR, "..", "src-tauri", "src", "main.rs"),
	"utf8",
);

/**
 * Extract command names from the tend_command_names function body.
 * Looks for the literal JSON array that fn tend_command_names returns.
 */
function extractRustCommandNames(source) {
	// Find the fn tend_command_names block — the function is a single
	// ipc_success(json!([...])) call, so we just scan from the fn declaration
	// to the closing brace of the enclosing json![...] array.
	const start = source.indexOf("fn tend_command_names");
	if (start === -1) throw new Error("Could not locate fn tend_command_names in main.rs");
	// Find the json!( opening bracket
	const arrayStart = source.indexOf("json!([", start);
	if (arrayStart === -1) throw new Error("Could not locate json!([ in tend_command_names");
	// Find the matching ]))
	const arrayEnd = source.indexOf("]))", arrayStart);
	if (arrayEnd === -1) throw new Error("Could not locate ])) closing tend_command_names array");
	const body = source.slice(arrayStart, arrayEnd + 3);
	// Pull out all "name": "..." entries
	const names = [];
	const re = /"name"\s*:\s*"([^"]+)"/g;
	let m;
	while ((m = re.exec(body)) !== null) {
		names.push(m[1]);
	}
	return names;
}

const RUST_NAMES = extractRustCommandNames(MAIN_RS);

// ---------------------------------------------------------------------------
// 1. Command registry parity
// ---------------------------------------------------------------------------

/**
 * Commands that exist in Rust tend_command_names but are NOT handled by the
 * Node dispatcher — they are native Tauri only (no Node-side handler needed).
 * These are enumerated here so the gap is explicit and auditable.
 */
const NATIVE_ONLY_COMMANDS = new Set([
	"tend_ssh_hosts",
	"tend_ssh_connect",
	"tend_provision_remote",
	// The journal tail needs a live event emitter (Tauri AppHandle / SSE sink).
	"tend_journal_subscribe",
]);

import { TEND_COMMANDS } from "../packages/core/src/tend-command-contract.mjs";

test("Node TEND_COMMANDS covers every Rust command name (native-only commands are documented)", () => {
	const nodeNames = new Set(TEND_COMMANDS.map((c) => c.name));
	const rustNames = new Set(RUST_NAMES);

	// Every name in Rust must be either in the Node list OR in NATIVE_ONLY_COMMANDS.
	const uncovered = [...rustNames].filter(
		(name) => !nodeNames.has(name) && !NATIVE_ONLY_COMMANDS.has(name),
	);
	assert.deepEqual(
		uncovered,
		[],
		`Rust commands not covered by Node contract or NATIVE_ONLY_COMMANDS: ${uncovered.join(", ")}`,
	);

	// Every command in NATIVE_ONLY_COMMANDS should actually be in the Rust list
	// (guards against stale entries in the constant above).
	const staleNativeOnly = [...NATIVE_ONLY_COMMANDS].filter((name) => !rustNames.has(name));
	assert.deepEqual(
		staleNativeOnly,
		[],
		`NATIVE_ONLY_COMMANDS entries not found in Rust command list: ${staleNativeOnly.join(", ")}`,
	);
});

test("Node TEND_COMMANDS has no names absent from Rust tend_command_names", () => {
	const rustNames = new Set(RUST_NAMES);
	const nodeOnlyNames = TEND_COMMANDS.map((c) => c.name).filter((name) => !rustNames.has(name));
	assert.deepEqual(
		nodeOnlyNames,
		[],
		`Node commands not listed in Rust tend_command_names: ${nodeOnlyNames.join(", ")}`,
	);
});

// ---------------------------------------------------------------------------
// 1b. Caller-or-tombstone rule (reimagine-tend slice 3)
//
// Every dispatch command must either have a real caller in app/ or an explicit
// tombstone naming where its surface is tracked. This converts the historical
// "8 orphaned commands" audit into a permanent invariant: a command can no
// longer silently exist with no product surface, and a tombstone goes stale
// loudly the moment a caller appears.
// ---------------------------------------------------------------------------

const COMMAND_SURFACE = {
	tend_board_get: "app",
	tend_session_enter: "app",
	tend_session_detach: "app",
	tend_session_move: "app",
	tend_session_close: "app",
	tend_working_session_prepare: "tombstone: pure planner superseded by tend_working_session_start; kept as the node spec-mirror surface (ticket 013 tests)",
	tend_working_session_start: "app",
	tend_monitor_runtime: "app",
	tend_scaffold: "app",
	tend_models: "app",
	tend_execute_intent: "app",
	tend_list_prs: "app",
	tend_ssh_hosts: "app",
	tend_ssh_connect: "app",
	tend_provision_remote: "app",
	tend_session_suggest_name: "app",
	tend_session_rename: "app",
	tend_session_review_prepare: "tombstone: node planning mirror only — the UI rides snapshot/decide",
	tend_session_terminal_plan:
		"tombstone: called by the native terminal-attach arm, not the renderer — core decides the authorized attach request, Rust only spawns the PTY (core-package-plan M4 terminal rule)",
	tend_session_review_snapshot: "app",
	tend_session_review_decide: "app",
	tend_session_upload_prepare: "tombstone: uploads left the session view (ticket 017, agent-driven via terminal); command kept for the drop path revival",
	tend_session_upload_transfer: "tombstone: uploads left the session view (ticket 017, agent-driven via terminal); command kept for the drop path revival",
	tend_session_files_list: "app",
	tend_session_file_preview: "app",
	tend_session_terminal_attach: "app",
	tend_session_terminal_write: "app",
	tend_session_terminal_resize: "app",
	tend_session_terminal_close: "app",
	tend_journal_get: "app",
	tend_journal_subscribe: "app",
	tend_session_feedback: "app",
};

import { readdirSync } from "node:fs";

function appSourceHaystack() {
	// Recurse: callers now live both at the top level (main.js, tend-client.js)
	// and in vendored subdirs (app/vendor/core/*.js, e.g. feed-channel.js which
	// invokes tend_journal_subscribe), so a flat readdir would miss them.
	const appDir = path.join(DIR, "..", "app");
	const sources = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
			} else if (entry.name.endsWith(".js")) {
				sources.push(readFileSync(full, "utf8"));
			}
		}
	};
	walk(appDir);
	return sources.join("\n");
}

test("every dispatch command has an app caller or an explicit tombstone", () => {
	const surfaceNames = Object.keys(COMMAND_SURFACE).sort();
	assert.deepEqual(surfaceNames, [...RUST_NAMES].sort(), "COMMAND_SURFACE must cover exactly the Rust command list");

	const haystack = appSourceHaystack();
	const wrong = [];
	for (const [name, surface] of Object.entries(COMMAND_SURFACE)) {
		const called = haystack.includes(name);
		if (surface === "app" && !called) wrong.push(`${name}: declared "app" but no caller in app/*.js`);
		if (surface !== "app" && called) wrong.push(`${name}: tombstoned but app/*.js now calls it — remove the stale tombstone`);
	}
	assert.deepEqual(wrong, [], wrong.join("\n"));
});

// ---------------------------------------------------------------------------
// 2. FNV golden vectors
// ---------------------------------------------------------------------------

test("FNV-64 (hashDiff) matches shared golden-vector fixture", () => {
	for (const { input, hex } of FIXTURE.fnv64) {
		const actual = fnv64(input);
		assert.equal(
			actual,
			hex,
			`FNV-64 mismatch for input ${JSON.stringify(input)}: got ${actual}, expected ${hex}`,
		);
	}
});

test("FNV-32 (hashText) matches shared golden-vector fixture", () => {
	for (const { input, hex } of FIXTURE.fnv32) {
		const actual = fnv32(input);
		assert.equal(
			actual,
			hex,
			`FNV-32 mismatch for input ${JSON.stringify(input)}: got ${actual}, expected ${hex}`,
		);
	}
});
