// Slice 10 M1 (locked review-surfaces plan): parseUnifiedDiff moves to
// app/diff-doc.js — the ONE unified-diff core shared by the review view, the
// DSL v2 `diff` block, and the node-side preview packaging. review-diff-preview
// re-imports it, and the identity lock below makes a silent fork impossible.

import assert from "node:assert/strict";
import test from "node:test";
import { displayPath, parseUnifiedDiff } from "../src/diff-doc.js";
import { parseUnifiedDiff as reExported } from "../src/review-diff-preview.mjs";

const PATCH = [
	"diff --git a/src/app.js b/src/app.js",
	"--- a/src/app.js",
	"+++ b/src/app.js",
	"@@ -10,3 +10,4 @@",
	" const a = 1;",
	"-const b = 2;",
	"+const b = 3;",
	"+const c = 4;",
	"diff --git a/old.txt b/new.txt",
	"rename from old.txt",
	"rename to new.txt",
	"diff --git a/logo.png b/logo.png",
	"Binary files a/logo.png and b/logo.png differ",
].join("\n");

test("one parser, both import paths — identity, not equivalence", () => {
	assert.equal(reExported, parseUnifiedDiff, "review-diff-preview must re-export the diff-doc function itself");
});

test("parses files, line kinds, and gutter numbers", () => {
	const { files } = parseUnifiedDiff(PATCH);
	assert.equal(files.length, 3);

	const [app, renamed, binary] = files;
	assert.equal(app.path, "src/app.js");
	assert.equal(app.additions, 2);
	assert.equal(app.deletions, 1);
	assert.deepEqual(
		app.lines.map((line) => line.kind),
		["hunk", "context", "remove", "add", "add"],
	);
	const add = app.lines[3];
	assert.equal(add.newLineNumber, 11);
	assert.equal(add.oldLineNumber, null);
	const context = app.lines[1];
	assert.equal(context.oldLineNumber, 10);
	assert.equal(context.newLineNumber, 10);

	assert.equal(renamed.renameFrom, "old.txt");
	assert.equal(renamed.renameTo, "new.txt");
	assert.equal(binary.isBinary, true);
});

test("displayPath prefers the new side and survives dev/null", () => {
	assert.equal(displayPath({ oldPath: "a.js", newPath: "b.js" }), "b.js");
	assert.equal(displayPath({ oldPath: "gone.js", newPath: null }), "gone.js");
});

test("empty and garbage input parse to zero files, never throw", () => {
	assert.deepEqual(parseUnifiedDiff(""), { files: [] });
	assert.deepEqual(parseUnifiedDiff(null), { files: [] });
	assert.equal(parseUnifiedDiff("not a diff at all").files.length, 0);
});
