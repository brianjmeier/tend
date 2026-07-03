// Node-side consumer proof for agent/extensions/journal-core.mjs (reimagine-tend
// slice 1). The journal core must be consumable by BOTH the bun-bundled Pi
// extension and plain Node >= 22 (tools/tend-runtime.mjs style) with zero build
// step — the goal-core.mjs precedent. This suite is the node consumer: golden
// vectors shared with the bun suite (the FNV pattern), plus a temp-dir round
// trip through the public API.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { appendRecord, makeRecord, readRecords, validateRecord } from "../agent/extensions/journal-core.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VECTORS = JSON.parse(readFileSync(path.join(HERE, "journal-golden-vectors.json"), "utf8")).vectors;

test("node consumes the shared journal core: golden vectors are byte-exact", () => {
	for (const vector of VECTORS) {
		assert.equal(JSON.stringify(makeRecord(vector.input)), vector.line, vector.name);
	}
});

test("node round trip: append through the public API, read back validated", () => {
	const base = mkdtempSync(path.join(tmpdir(), "tend-journal-node-"));
	const dir = path.join(base, "journal");
	try {
		for (const vector of VECTORS) appendRecord(dir, makeRecord(vector.input));
		const { records, hasMore } = readRecords(dir, {});
		assert.equal(records.length, VECTORS.length);
		assert.equal(hasMore, false);
		records.forEach((record, i) => {
			assert.equal(record.id, VECTORS[i].input.id);
			assert.deepEqual(validateRecord(record), { ok: true });
		});
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
});
