// Behavioral contract for journal-core.mjs — the durable append-only Journal
// spine (reimagine-tend slice 1). Runs under `bun test agent/extensions/`.
//
// Conventions honored from this suite's siblings: node:test + strict assert,
// temp dirs only (never the real ~/.pi), no real workspace clones, and every
// child process both bounded and awaited so a hang cannot poison later files.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
	JOURNAL_SCHEMA_VERSION,
	RECORD_KINDS,
	appendRecord,
	defaultJournalDir,
	latestCursor,
	makeRecord,
	readRecentRecords,
	readRecords,
	validateRecord,
} from "../src/journal-core.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VECTORS = JSON.parse(readFileSync(path.join(HERE, "journal-golden-vectors.json"), "utf8")).vectors;

function tempJournalDir() {
	const dir = mkdtempSync(path.join(tmpdir(), "tend-journal-"));
	return path.join(dir, "journal");
}

function record(overrides = {}) {
	return makeRecord({
		kind: "session_created",
		actor: { type: "system" },
		sessionId: "sess-1",
		...overrides,
	});
}

test("taxonomy: every kind is classed event or heartbeat at the schema", () => {
	const kinds = Object.keys(RECORD_KINDS);
	assert.ok(kinds.length >= 20, `expected a real taxonomy, got ${kinds.length} kinds`);
	for (const kind of kinds) {
		assert.ok(["event", "heartbeat"].includes(RECORD_KINDS[kind]), `${kind} has bad class`);
	}
	// The load-bearing pairs the design names explicitly.
	assert.equal(RECORD_KINDS.event_claimed, "event");
	assert.equal(RECORD_KINDS.draw, "event");
	assert.equal(RECORD_KINDS.ask_posted, "event");
	assert.equal(RECORD_KINDS.feedback_posted, "event");
	assert.equal(RECORD_KINDS.session_activity, "heartbeat");
	assert.equal(RECORD_KINDS.monitor_tick, "heartbeat");
	assert.equal(RECORD_KINDS.narration, "heartbeat");
});

test("makeRecord stamps v/ts/class and rejects unknown kinds", () => {
	const made = record();
	assert.equal(made.v, JOURNAL_SCHEMA_VERSION);
	assert.equal(made.class, "event");
	assert.equal(made.kind, "session_created");
	assert.ok(typeof made.id === "string" && made.id.length > 0);
	assert.ok(!Number.isNaN(Date.parse(made.ts)));
	assert.deepEqual(made.data, {});
	assert.throws(() => makeRecord({ kind: "not_a_kind", actor: { type: "system" } }), /kind/);
	assert.throws(() => makeRecord({ kind: "draw", actor: { type: "martian" } }), /actor/);
});

test("golden vectors: serialization is byte-exact and validateRecord accepts every vector", () => {
	for (const vector of VECTORS) {
		const made = makeRecord(vector.input);
		assert.equal(JSON.stringify(made), vector.line, vector.name);
		const parsed = JSON.parse(vector.line);
		assert.deepEqual(validateRecord(parsed), { ok: true }, vector.name);
	}
});

test("validateRecord never throws and rejects malformed records with reasons", () => {
	for (const garbage of [null, undefined, 7, "x", [], {}]) {
		const result = validateRecord(garbage);
		assert.equal(result.ok, false);
		assert.ok(result.errors.length > 0);
	}
	const good = JSON.parse(JSON.stringify(record()));
	assert.deepEqual(validateRecord(good), { ok: true });
	assert.equal(validateRecord({ ...good, kind: "nope" }).ok, false);
	assert.equal(validateRecord({ ...good, class: "heartbeat" }).ok, false, "class must match the kind's schema class");
	assert.equal(validateRecord({ ...good, actor: { type: "martian" } }).ok, false);
	assert.equal(validateRecord({ ...good, v: 999 }).ok, false);
});

test("append/read round trip: ordered, exact cursor resume, empty tail", () => {
	const dir = tempJournalDir();
	try {
		const first = record({ id: "j_a", data: { n: 1 } });
		const second = record({ id: "j_b", data: { n: 2 } });
		const third = record({ id: "j_c", data: { n: 3 } });
		appendRecord(dir, first);
		appendRecord(dir, second);
		const afterTwo = latestCursor(dir);
		appendRecord(dir, third);

		const all = readRecords(dir, {});
		assert.deepEqual(
			all.records.map((r) => r.id),
			["j_a", "j_b", "j_c"],
		);
		assert.equal(all.hasMore, false);

		const tail = readRecords(dir, { cursor: afterTwo });
		assert.deepEqual(
			tail.records.map((r) => r.id),
			["j_c"],
		);

		const drained = readRecords(dir, { cursor: tail.cursor });
		assert.deepEqual(drained.records, []);
		assert.equal(drained.hasMore, false);
	} finally {
		rmSync(path.dirname(dir), { recursive: true, force: true });
	}
});

test("appendRecord refuses invalid records and leaves the journal untouched", () => {
	const dir = tempJournalDir();
	try {
		assert.throws(() => appendRecord(dir, { junk: true }), /record/i);
		assert.deepEqual(readRecords(dir, {}).records, []);
	} finally {
		rmSync(path.dirname(dir), { recursive: true, force: true });
	}
});

test("limit paging: hasMore and cursors chain without loss or duplication", () => {
	const dir = tempJournalDir();
	try {
		for (let i = 0; i < 5; i++) appendRecord(dir, record({ id: `j_${i}`, data: { i } }));
		const seen = [];
		let cursor;
		let hasMore = true;
		let hops = 0;
		while (hasMore && hops < 10) {
			const page = readRecords(dir, { cursor, limit: 2 });
			seen.push(...page.records.map((r) => r.id));
			cursor = page.cursor;
			hasMore = page.hasMore;
			hops += 1;
		}
		assert.deepEqual(seen, ["j_0", "j_1", "j_2", "j_3", "j_4"]);
		assert.equal(hops, 3);
	} finally {
		rmSync(path.dirname(dir), { recursive: true, force: true });
	}
});

test("recent bootstrap reads the bounded tail in append order and anchors at the journal head", () => {
	const dir = tempJournalDir();
	try {
		for (let i = 0; i < 8; i++) {
			appendRecord(dir, record({ id: `j_recent_${i}`, data: { pad: "x".repeat(80) } }), {
				maxSegmentBytes: 300,
			});
		}
		const page = readRecentRecords(dir, { limit: 3 });
		assert.deepEqual(page.records.map((item) => item.id), ["j_recent_5", "j_recent_6", "j_recent_7"]);
		assert.deepEqual(page.cursor, latestCursor(dir));
		assert.equal(page.hasMore, false, "bootstrap is a tail snapshot, not a forward page");
		assert.equal(page.bootstrapVersion, 1);
		assert.equal(page.truncated, true, "callers can disclose that older history was intentionally omitted");
	} finally {
		rmSync(path.dirname(dir), { recursive: true, force: true });
	}
});

test("recent bootstrap anchors before an in-flight tail so its completed record is fetched exactly once", () => {
	const dir = tempJournalDir();
	try {
		appendRecord(dir, record({ id: "j_complete" }));
		const current = path.join(dir, readdirSync(dir).find((name) => name.endsWith(".jsonl")));
		appendFileSync(current, '{"v":1,"id":"j_raced"');

		const bootstrap = readRecentRecords(dir, { limit: 10 });
		assert.deepEqual(bootstrap.records.map((item) => item.id), ["j_complete"]);

		appendFileSync(current, ',"ts":"2026-07-01T12:00:09.000Z","class":"event","kind":"session_created","actor":{"type":"system"},"data":{}}\n');
		const caughtUp = readRecords(dir, { cursor: bootstrap.cursor });
		assert.deepEqual(caughtUp.records.map((item) => item.id), ["j_raced"]);
	} finally {
		rmSync(path.dirname(dir), { recursive: true, force: true });
	}
});

test("recent bootstrap enforces its byte budget without returning a partial boundary record", () => {
	const dir = tempJournalDir();
	try {
		const first = record({ id: "j_large_first", data: { pad: "a".repeat(300) } });
		const last = record({ id: "j_large_last", data: { pad: "b".repeat(300) } });
		appendRecord(dir, first);
		appendRecord(dir, last);
		const lastLineBytes = Buffer.byteLength(`${JSON.stringify(last)}\n`);

		// One preceding delimiter byte proves the range starts on a line boundary;
		// without it the reader deliberately drops the ambiguous fragment.
		const bootstrap = readRecentRecords(dir, { limit: 10, maxBytes: lastLineBytes + 1 });
		assert.deepEqual(bootstrap.records.map((item) => item.id), ["j_large_last"]);
		assert.equal(bootstrap.truncated, true);
	} finally {
		rmSync(path.dirname(dir), { recursive: true, force: true });
	}
});

test("rotation: reads cross segments with no loss and cursors stay valid", () => {
	const dir = tempJournalDir();
	try {
		// Tiny segment budget so a handful of records spans several files.
		for (let i = 0; i < 12; i++) {
			appendRecord(dir, record({ id: `j_rot_${String(i).padStart(2, "0")}`, data: { i } }), { maxSegmentBytes: 300 });
		}
		const segments = readdirSync(dir).filter((name) => name.endsWith(".jsonl"));
		assert.ok(segments.length >= 2, `expected rotation to produce multiple segments, got ${segments.join(", ")}`);

		const all = readRecords(dir, {});
		assert.deepEqual(
			all.records.map((r) => r.id),
			Array.from({ length: 12 }, (_, i) => `j_rot_${String(i).padStart(2, "0")}`),
		);

		// Page across the segment boundary too.
		const firstPage = readRecords(dir, { limit: 5 });
		const secondPage = readRecords(dir, { cursor: firstPage.cursor, limit: 100 });
		assert.deepEqual([...firstPage.records, ...secondPage.records].map((r) => r.id), all.records.map((r) => r.id));

		const end = latestCursor(dir);
		assert.deepEqual(readRecords(dir, { cursor: end }).records, []);
	} finally {
		rmSync(path.dirname(dir), { recursive: true, force: true });
	}
});

test("torn final line is left in flight; corrupt interior lines are skipped, not fatal", () => {
	const dir = tempJournalDir();
	try {
		appendRecord(dir, record({ id: "j_ok1" }));
		const segments = () => readdirSync(dir).filter((name) => name.endsWith(".jsonl")).sort();
		const current = path.join(dir, segments().at(-1));

		// Corrupt interior line (simulates a crash-glued write): skipped with the read advancing past it.
		appendFileSync(current, "{this is not json}\n");
		appendRecord(dir, record({ id: "j_ok2" }));

		// Torn final line (simulates an in-flight writer): never consumed, cursor stops before it.
		appendFileSync(current, '{"v":1,"id":"j_torn"');

		const read = readRecords(dir, {});
		assert.deepEqual(
			read.records.map((r) => r.id),
			["j_ok1", "j_ok2"],
		);
		const again = readRecords(dir, { cursor: read.cursor });
		assert.deepEqual(again.records, [], "torn tail must not be consumed");

		// The in-flight writer finishes its line: the record now appears from the same cursor.
		appendFileSync(current, ',"ts":"2026-07-01T12:00:09.000Z","class":"event","kind":"session_created","actor":{"type":"system"},"data":{}}\n');
		const finished = readRecords(dir, { cursor: read.cursor });
		assert.deepEqual(
			finished.records.map((r) => r.id),
			["j_torn"],
		);
	} finally {
		rmSync(path.dirname(dir), { recursive: true, force: true });
	}
});

test("two concurrent processes append without interleaving or losing lines", async () => {
	const dir = tempJournalDir();
	const moduleUrl = new URL("../src/journal-core.mjs", import.meta.url).href;
	const child = (tag) =>
		new Promise((resolve, reject) => {
			const script = `
				const { appendRecord, makeRecord } = await import(${JSON.stringify(moduleUrl)});
				for (let i = 0; i < 25; i++) {
					appendRecord(${JSON.stringify(dir)}, makeRecord({
						kind: "narration",
						actor: { type: "agent", id: "${tag}" },
						sessionId: "${tag}",
						data: { line: "writer ${tag} record " + i, pad: "x".repeat(64) },
					}));
				}
			`;
			const proc = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "ignore", "pipe"] });
			let stderr = "";
			proc.stderr.on("data", (chunk) => {
				stderr += chunk;
			});
			const timer = setTimeout(() => {
				proc.kill("SIGKILL");
				reject(new Error(`child ${tag} timed out`));
			}, 4000);
			timer.unref?.();
			proc.on("exit", (code) => {
				clearTimeout(timer);
				code === 0 ? resolve() : reject(new Error(`child ${tag} exited ${code}: ${stderr}`));
			});
			proc.on("error", reject);
		});

	try {
		await Promise.all([child("alpha"), child("beta")]);
		const all = readRecords(dir, { limit: 1000 });
		assert.equal(all.records.length, 50);
		const ids = new Set(all.records.map((r) => r.id));
		assert.equal(ids.size, 50, "record ids must be unique across processes");
		for (const rec of all.records) {
			assert.deepEqual(validateRecord(rec), { ok: true });
		}
	} finally {
		rmSync(path.dirname(dir), { recursive: true, force: true });
	}
});

test("defaultJournalDir derives from PI_TEND_HOME then HOME without touching globals", () => {
	assert.equal(defaultJournalDir({ PI_TEND_HOME: "/x/tend" }), path.join("/x/tend", "journal"));
	assert.equal(defaultJournalDir({ HOME: "/Users/nobody" }), path.join("/Users/nobody", ".pi", "tend", "journal"));
	// Blank PI_TEND_HOME falls through, mirroring tend-store.ts semantics.
	assert.equal(defaultJournalDir({ PI_TEND_HOME: "  ", HOME: "/Users/nobody" }), path.join("/Users/nobody", ".pi", "tend", "journal"));
});
