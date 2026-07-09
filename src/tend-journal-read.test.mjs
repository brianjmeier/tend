// Slice 3 of the reimagine-tend plan: the journal READ path. Three consumers of
// one contract: the tend-runtime export (readJournal), the `tend journal` CLI
// verb, and the tend_journal_get command's node spec-mirror. Cursor semantics
// are journal-core's ({segment, offset}, exact resume, hasMore) — pinned here
// against records seeded through the real journal-core writer.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { appendRecord, makeRecord } from "../packages/core/src/journal-core.mjs";
import { dispatchTendCommand } from "../packages/core/src/tend-command-contract.mjs";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_FILE = path.join(DIR, "..", "tools", "tend-runtime.mjs");
const CLI_FILE = path.join(DIR, "..", "tools", "tend");

async function loadRuntime(home) {
	process.env.PI_TEND_HOME = home;
	const url = new URL(pathToFileURL(RUNTIME_FILE));
	url.searchParams.set("home", home);
	url.searchParams.set("t", String(Date.now()) + Math.random().toString(36).slice(2));
	return import(url.href);
}

function seedJournal(home, count) {
	const dir = path.join(home, "journal");
	for (let i = 0; i < count; i++) {
		appendRecord(
			dir,
			makeRecord({
				kind: "narration",
				actor: { type: "agent", id: "sess-1" },
				sessionId: "sess-1",
				id: `j_seed_${i}`,
				data: { line: `line ${i}` },
			}),
		);
	}
	return dir;
}

function makeHome() {
	return mkdtempSync(path.join(tmpdir(), "tend-journal-read-"));
}

test("runtime readJournal pages with exact cursor resume and a latest tail point", async () => {
	const home = makeHome();
	try {
		seedJournal(home, 5);
		const runtime = await loadRuntime(home);
		assert.equal(typeof runtime.readJournal, "function", "tend-runtime exports readJournal");

		const first = runtime.readJournal({ limit: 2 });
		assert.equal(first.records.length, 2);
		assert.equal(first.hasMore, true);
		assert.deepEqual(
			first.records.map((r) => r.id),
			["j_seed_0", "j_seed_1"],
		);

		const rest = runtime.readJournal({ since: first.cursor, limit: 100 });
		assert.deepEqual(
			rest.records.map((r) => r.id),
			["j_seed_2", "j_seed_3", "j_seed_4"],
		);
		assert.equal(rest.hasMore, false);

		// "latest" = nothing yet, just the cursor to tail from.
		const tail = runtime.readJournal({ since: "latest" });
		assert.deepEqual(tail.records, []);
		assert.equal(tail.hasMore, false);
		appendRecord(
			path.join(home, "journal"),
			makeRecord({ kind: "narration", actor: { type: "agent", id: "sess-1" }, sessionId: "sess-1", id: "j_after", data: {} }),
		);
		const resumed = runtime.readJournal({ since: tail.cursor });
		assert.deepEqual(
			resumed.records.map((r) => r.id),
			["j_after"],
		);
	} finally {
		delete process.env.PI_TEND_HOME;
		rmSync(home, { recursive: true, force: true });
	}
});

test("`tend journal --json` prints records + resume cursor and pages via --since", () => {
	const home = makeHome();
	try {
		seedJournal(home, 3);
		const env = { ...process.env, PI_TEND_HOME: home };

		const first = spawnSync(process.execPath, [CLI_FILE, "journal", "--json", "--limit", "2"], { env, encoding: "utf8" });
		assert.equal(first.status, 0, first.stderr);
		const page = JSON.parse(first.stdout);
		assert.equal(page.records.length, 2);
		assert.equal(page.hasMore, true);
		assert.ok(page.cursor && Number.isInteger(page.cursor.segment) && Number.isInteger(page.cursor.offset));

		const second = spawnSync(
			process.execPath,
			[CLI_FILE, "journal", "--json", "--since", JSON.stringify(page.cursor)],
			{ env, encoding: "utf8" },
		);
		assert.equal(second.status, 0, second.stderr);
		const rest = JSON.parse(second.stdout);
		assert.deepEqual(
			rest.records.map((r) => r.id),
			["j_seed_2"],
		);
		assert.equal(rest.hasMore, false);

		const help = spawnSync(process.execPath, [CLI_FILE, "help"], { env, encoding: "utf8" });
		assert.match(help.stdout, /journal/, "usage mentions the journal verb");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("`tend journal --bootstrap` returns a bounded pre-launch tail and its authoritative cursor", () => {
	const home = makeHome();
	try {
		seedJournal(home, 3);
		const env = { ...process.env, PI_TEND_HOME: home };
		const result = spawnSync(process.execPath, [CLI_FILE, "journal", "--json", "--bootstrap", "--limit", "2"], {
			env,
			encoding: "utf8",
		});
		assert.equal(result.status, 0, result.stderr);
		const page = JSON.parse(result.stdout);
		assert.deepEqual(page.records.map((record) => record.id), ["j_seed_1", "j_seed_2"]);
		assert.equal(page.hasMore, false);
		assert.equal(page.bootstrapVersion, 1);
		assert.equal(page.truncated, true);
		assert.ok(page.cursor && Number.isInteger(page.cursor.segment) && Number.isInteger(page.cursor.offset));
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("tend_journal_get node mirror reads a state dir's journal with cursor semantics", () => {
	const home = makeHome();
	try {
		seedJournal(home, 3);

		const first = dispatchTendCommand("tend_journal_get", { stateDir: home, limit: 2 });
		assert.equal(first.ok, true, JSON.stringify(first));
		assert.equal(first.data.records.length, 2);
		assert.equal(first.data.hasMore, true);

		const rest = dispatchTendCommand("tend_journal_get", { stateDir: home, cursor: first.data.cursor });
		assert.equal(rest.ok, true, JSON.stringify(rest));
		assert.deepEqual(
			rest.data.records.map((r) => r.id),
			["j_seed_2"],
		);

		const bootstrap = dispatchTendCommand("tend_journal_get", { stateDir: home, bootstrap: true, limit: 2 });
		assert.equal(bootstrap.ok, true, JSON.stringify(bootstrap));
		assert.equal(bootstrap.data.bootstrapVersion, 1);
		assert.deepEqual(bootstrap.data.records.map((record) => record.id), ["j_seed_1", "j_seed_2"]);

		const missing = dispatchTendCommand("tend_journal_get", {});
		assert.equal(missing.ok, false);
		assert.equal(missing.code, "JOURNAL_STATE_DIR_REQUIRED");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("tend_journal_get latest:true anchors a tail point without reading records", () => {
	const home = makeHome();
	try {
		seedJournal(home, 2);

		const anchor = dispatchTendCommand("tend_journal_get", { stateDir: home, latest: true });
		assert.equal(anchor.ok, true, JSON.stringify(anchor));
		assert.deepEqual(anchor.data.records, []);
		assert.equal(anchor.data.hasMore, false);

		// Nothing behind the anchor; the next append is visible from it.
		const empty = dispatchTendCommand("tend_journal_get", { stateDir: home, cursor: anchor.data.cursor });
		assert.deepEqual(empty.data.records, []);
		appendRecord(
			path.join(home, "journal"),
			makeRecord({ kind: "narration", actor: { type: "agent", id: "sess-1" }, sessionId: "sess-1", id: "j_anchored", data: {} }),
		);
		const next = dispatchTendCommand("tend_journal_get", { stateDir: home, cursor: anchor.data.cursor });
		assert.deepEqual(
			next.data.records.map((r) => r.id),
			["j_anchored"],
		);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
