import assert from "node:assert/strict";
import test from "node:test";
import {
	buildDiffSource,
	buildSessionDiffPreview,
	parseUnifiedDiff,
	planReviewDiffCommands,
	selectUnifiedDiffFile,
} from "../src/review-diff-preview.mjs";

const GENERATED_AT = "2026-06-16T00:00:00.000Z";

const SAMPLE_DIFF = `diff --git a/src/app.js b/src/app.js
index 1111111..2222222 100644
--- a/src/app.js
+++ b/src/app.js
@@ -1,3 +1,4 @@
 import x from "x";
-const answer = 41;
+const answer = 42;
+const label = "tend";
 export { answer };
diff --git a/docs/old.md b/docs/new.md
similarity index 91%
rename from docs/old.md
rename to docs/new.md
--- a/docs/old.md
+++ b/docs/new.md
@@ -1 +1 @@
-Old
+New
diff --git a/assets/logo.png b/assets/logo.png
index 1111111..2222222 100644
Binary files a/assets/logo.png and b/assets/logo.png differ
diff --git a/src/new.js b/src/new.js
new file mode 100644
index 0000000..3333333
--- /dev/null
+++ b/src/new.js
@@ -0,0 +1 @@
+export const created = true;
diff --git a/src/deleted.js b/src/deleted.js
deleted file mode 100644
index 4444444..0000000
--- a/src/deleted.js
+++ /dev/null
@@ -1 +0,0 @@
-export const removed = true;
`;

test("plans safe git diff commands for working tree and optional branch range", () => {
	assert.deepEqual(planReviewDiffCommands({ workspacePath: "/tmp/ws" }), [
		{ id: "working-tree", cwd: "/tmp/ws", args: ["diff", "HEAD"] },
	]);
	assert.deepEqual(planReviewDiffCommands({ workspacePath: "/tmp/ws", baseRef: "origin/main" }), [
		{ id: "working-tree", cwd: "/tmp/ws", args: ["diff", "HEAD"] },
		{ id: "branch-range", cwd: "/tmp/ws", args: ["diff", "origin/main...HEAD"] },
	]);

	for (const baseRef of ["--output=/tmp/x", "main..evil", "main HEAD", "main~1"]) {
		assert.throws(() => planReviewDiffCommands({ workspacePath: "/tmp/ws", baseRef }), {
			name: "ReviewDiffPreviewError",
			code: "INVALID_BASE_REF",
		});
	}
});

test("parses unified diffs into file summaries and selectable line models", () => {
	const parsed = parseUnifiedDiff(SAMPLE_DIFF);
	assert.deepEqual(
		parsed.files.map((file) => file.path),
		["src/app.js", "docs/new.md", "assets/logo.png", "src/new.js", "src/deleted.js"],
	);

	const app = selectUnifiedDiffFile(parsed, "/workspace/src/app.js");
	assert.equal(app.additions, 2);
	assert.equal(app.deletions, 1);
	assert.equal(app.lines.find((line) => line.kind === "context")?.newLineNumber, 1);
	assert.equal(app.lines.find((line) => line.kind === "remove")?.oldLineNumber, 2);
	assert.equal(app.lines.find((line) => line.content.includes("label"))?.newLineNumber, 3);

	const binary = selectUnifiedDiffFile(parsed, "assets/logo.png");
	assert.equal(binary.isBinary, true);
	assert.equal(binary.lines.at(-1).kind, "meta");
});

test("builds session review sources with hashes, totals, and statuses", () => {
	const preview = buildSessionDiffPreview({
		session: { id: "review-1", contextId: "reviewers", workspacePath: "/tmp/review-1" },
		baseRef: "origin/main",
		workingDiff: SAMPLE_DIFF,
		rangeDiff: "",
		generatedAt: GENERATED_AT,
	});

	assert.equal(preview.sessionId, "review-1");
	assert.equal(preview.contextId, "reviewers");
	assert.equal(preview.workspacePath, "/tmp/review-1");
	assert.equal(preview.generatedAt, GENERATED_AT);
	assert.equal(preview.sources.length, 2);

	const working = preview.sources[0];
	assert.equal(working.id, "working-tree");
	assert.equal(working.baseRef, "HEAD");
	assert.equal(working.headRef, "WORKTREE");
	assert.match(working.diffHash, /^[0-9a-f]{16}$/);
	assert.deepEqual(working.totals, {
		files: 5,
		additions: 4,
		deletions: 3,
		binaryFiles: 1,
	});
	assert.deepEqual(
		working.files.map((file) => [file.path, file.status]),
		[
			["src/app.js", "modified"],
			["docs/new.md", "renamed"],
			["assets/logo.png", "binary"],
			["src/new.js", "added"],
			["src/deleted.js", "deleted"],
		],
	);
	assert.deepEqual(working.navigation, {
		fileCount: 5,
		changedFileCount: 5,
		firstChangedAnchor: "file-1-src-app-js",
		anchors: [
			"file-1-src-app-js",
			"file-2-docs-new-md",
			"file-3-assets-logo-png",
			"file-4-src-new-js",
			"file-5-src-deleted-js",
		],
	});
	assert.deepEqual(
		working.files.map((file) => [
			file.anchor,
			file.displayPath,
			file.previewPath,
			file.changeCount,
			file.firstChangedLine?.kind,
		]),
		[
			["file-1-src-app-js", "src/app.js", "src/app.js", 3, "remove"],
			["file-2-docs-new-md", "docs/old.md -> docs/new.md", "docs/new.md", 2, "remove"],
			["file-3-assets-logo-png", "assets/logo.png", "assets/logo.png", 0, undefined],
			["file-4-src-new-js", "src/new.js", "src/new.js", 1, "add"],
			["file-5-src-deleted-js", "src/deleted.js", "src/deleted.js", 1, "remove"],
		],
	);

	const range = preview.sources[1];
	assert.equal(range.id, "branch-range");
	assert.equal(range.title, "vs origin/main");
	assert.equal(range.baseRef, "origin/main");
	assert.equal(range.totals.files, 0);
	assert.deepEqual(range.navigation, {
		fileCount: 0,
		changedFileCount: 0,
		firstChangedAnchor: null,
		anchors: [],
	});
	assert.deepEqual(preview.reviewGate, {
		mode: "human-gated",
		sessionId: "review-1",
		posting: {
			githubReview: "blocked",
			reason: "requires-explicit-human-approval",
		},
		annotations: {
			mode: "local-draft",
			drafts: [],
		},
		decision: {
			requiredFields: ["sessionId", "sourceId", "expectedDiffHash"],
			sourceIds: ["working-tree", "branch-range"],
		},
	});
});

test("keeps clean diffs hashable and truncates oversized diffs before parsing", () => {
	const clean = buildDiffSource({
		id: "working-tree",
		kind: "working-tree",
		title: "Working tree",
		baseRef: "HEAD",
		headRef: "WORKTREE",
		diff: "",
	});
	assert.equal(clean.truncated, false);
	assert.equal(clean.diffHash, "cbf29ce484222325");
	assert.deepEqual(clean.totals, { files: 0, additions: 0, deletions: 0, binaryFiles: 0 });

	const largeDiff = `${SAMPLE_DIFF}\n${"x".repeat(2048)}`;
	const truncated = buildDiffSource({
		id: "working-tree",
		kind: "working-tree",
		title: "Working tree",
		baseRef: "HEAD",
		headRef: "WORKTREE",
		diff: largeDiff,
		truncateBytes: 1024,
	});
	assert.equal(truncated.truncated, true);
	assert.ok(Buffer.byteLength(truncated.diff) <= 1024);
	assert.match(truncated.diffHash, /^[0-9a-f]{16}$/);
});
