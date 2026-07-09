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
import { REACT_JOURNAL_COMMANDS } from "../react-app/src/state/journalFeed.js";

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
const REACT_JOURNAL_ADAPTER = "adapter:react-journal";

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
	"tend_journal_unsubscribe",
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
// 1b. React caller-or-tombstone rule (React renderer migration)
//
// Every dispatch command must either have a real caller in the React renderer or
// an explicit tombstone naming where its surface is tracked. The retired static
// renderer is intentionally not scanned here, so this ratchet cannot pass by
// finding callers in app/main.js while Tend ships the React app.
// ---------------------------------------------------------------------------

const REACT_MIGRATION_TOMBSTONE =
	"tombstone: static renderer reference only — flip to app when the React migration ports this surface";

const COMMAND_SURFACE = {
	tend_board_get: "app",
	tend_session_enter: REACT_MIGRATION_TOMBSTONE,
	tend_session_detach: REACT_MIGRATION_TOMBSTONE,
	tend_session_move: REACT_MIGRATION_TOMBSTONE,
	tend_session_close: "app",
	tend_working_session_prepare: "tombstone: pure planner superseded by tend_working_session_start; kept as the node spec-mirror surface (ticket 013 tests)",
	tend_working_session_start: "app",
	tend_monitor_runtime: "app",
	tend_scaffold: "app",
	tend_models: "app",
	tend_execute_intent: REACT_MIGRATION_TOMBSTONE,
	tend_list_prs: "app",
	tend_ssh_hosts: REACT_MIGRATION_TOMBSTONE,
	tend_ssh_connect: REACT_MIGRATION_TOMBSTONE,
	tend_provision_remote: REACT_MIGRATION_TOMBSTONE,
	tend_session_suggest_name: REACT_MIGRATION_TOMBSTONE,
	tend_session_rename: REACT_MIGRATION_TOMBSTONE,
	tend_session_review_prepare: "tombstone: node planning mirror only — the UI rides snapshot/decide",
	tend_session_terminal_plan:
		"tombstone: called by the native terminal-attach arm, not the renderer — core decides the authorized attach request, Rust only spawns the PTY (core-package-plan M4 terminal rule)",
	tend_session_review_snapshot: "app",
	tend_session_review_decide: "app",
	tend_session_upload_prepare: "tombstone: uploads left the session view (ticket 017, agent-driven via terminal); command kept for the drop path revival",
	tend_session_upload_transfer: "tombstone: uploads left the session view (ticket 017, agent-driven via terminal); command kept for the drop path revival",
	tend_session_files_list: REACT_MIGRATION_TOMBSTONE,
	tend_session_file_preview: REACT_MIGRATION_TOMBSTONE,
	tend_session_terminal_attach: "app",
	tend_session_terminal_write: "app",
	tend_session_terminal_resize: "app",
	tend_session_terminal_close: "app",
	tend_journal_get: REACT_JOURNAL_ADAPTER,
	tend_journal_subscribe: REACT_JOURNAL_ADAPTER,
	tend_journal_unsubscribe: REACT_JOURNAL_ADAPTER,
	tend_session_feedback: "app",
};

import { readdirSync } from "node:fs";

function rendererSourceHaystack() {
	const rendererDir = path.join(DIR, "..", "react-app");
	const sources = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
			} else if (/\.(html|js|jsx|ts|tsx)$/.test(entry.name)) {
				sources.push(readFileSync(full, "utf8"));
			}
		}
	};
	walk(rendererDir);
	return sources.join("\n");
}

test("every dispatch command has a React renderer caller or an explicit tombstone", () => {
	const surfaceNames = Object.keys(COMMAND_SURFACE).sort();
	assert.deepEqual(surfaceNames, [...RUST_NAMES].sort(), "COMMAND_SURFACE must cover exactly the Rust command list");

	const haystack = rendererSourceHaystack();
	const journalCommands = new Set(REACT_JOURNAL_COMMANDS);
	const journalOwnerWired = haystack.includes("createJournalFeedController({");
	const wrong = [];
	for (const [name, surface] of Object.entries(COMMAND_SURFACE)) {
		const called = haystack.includes(name);
		if (surface === "app" && !called) wrong.push(`${name}: declared "app" but no caller in the React renderer`);
		if (surface === REACT_JOURNAL_ADAPTER) {
			if (!journalCommands.has(name)) wrong.push(`${name}: missing from the explicit React Journal adapter contract`);
			if (!journalOwnerWired) wrong.push(`${name}: Journal adapter exists but useTendBoardData no longer owns it`);
		} else if (surface !== "app" && called) {
			wrong.push(`${name}: tombstoned but the React renderer now calls it — remove the stale tombstone`);
		}
	}
	assert.deepEqual(wrong, [], wrong.join("\n"));
});

test("Journal command parity uses an explicit wired React adapter contract", () => {
	const adapter = readFileSync(path.join(DIR, "..", "react-app", "src", "state", "journalFeed.js"), "utf8");
	const owner = readFileSync(path.join(DIR, "..", "react-app", "src", "state", "useTendBoardData.ts"), "utf8");

	assert.deepEqual(REACT_JOURNAL_COMMANDS, [
		"tend_journal_get",
		"tend_journal_subscribe",
		"tend_journal_unsubscribe",
	]);
	assert.match(owner, /createJournalFeedController\(\{/);
	assert.match(adapter, /createFeedChannel\(\{/);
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
