// Slice 8 of the reimagine-tend plan: the surface DSL v2 block catalog
// (locked Spec C in docs/review-surfaces-plan.md). Ten blocks, per-block `id`
// anchors (token /^[A-Za-z0-9_-]{1,64}$/ → data-block-id), a per-spec check()
// hook feeding validateDescriptors' collect-all-errors contract, and DOM-free
// buildView shapes that stay INERT: textContent-only nodes, htmlMarkup routed
// through the view-markup sanitizer by the mounter, diff patches carried as
// data for app/diff-doc.js (slice 10) — never markup.

import assert from "node:assert/strict";
import test from "node:test";
import { buildView, validateDescriptors, VIEW_CATALOG } from "../packages/core/src/view-schema.js";

const DOC_OPTIONS = { allowedCategories: ["display", "input"], maxNodes: 500, maxDepth: 8 };

const ok = (descriptors) => {
	const result = validateDescriptors(descriptors, DOC_OPTIONS);
	assert.deepEqual(result, { ok: true }, JSON.stringify(result.errors ?? []));
};

const bad = (descriptor, type) => {
	const result = validateDescriptors([descriptor], DOC_OPTIONS);
	assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(descriptor).slice(0, 120)}`);
	assert.ok(
		result.errors.some((error) => error.type === type),
		`expected an error of type "${type}", got ${JSON.stringify(result.errors)}`,
	);
};

test("the v2 catalog declares all ten review-doc blocks with the right categories", () => {
	for (const [type, category] of [
		["section", "display"],
		["prose", "display"],
		["callout", "display"],
		["code", "display"],
		["annotated-code", "display"],
		["diff", "display"],
		["file-tree", "display"],
		["html", "display"],
		["checklist", "display"],
		["question-form", "input"],
	]) {
		assert.ok(VIEW_CATALOG[type], `catalog is missing "${type}"`);
		assert.equal(VIEW_CATALOG[type].category, category, `"${type}" category`);
	}
	assert.equal(VIEW_CATALOG.section.container, true, "section nests children");
});

test("a representative full review document validates and builds", () => {
	const doc = [
		{
			type: "section",
			id: "finding-1",
			title: "Missing null-check",
			children: [
				{ type: "callout", tone: "warning", title: "Severity: medium", text: "Guarded upstream, but only sometimes." },
				{ type: "prose", text: "First paragraph.\n\nSecond paragraph." },
				{
					type: "annotated-code",
					id: "finding-1-code",
					text: "const x = load();\nuse(x.value);",
					lang: "js",
					startLine: 41,
					annotations: [{ line: 42, note: "x may be undefined here", tone: "danger" }],
				},
				{ type: "diff", patch: "--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-old\n+new\n", title: "the fix" },
				{ type: "file-tree", files: [{ path: "src/x.js", status: "modified", note: "the suspect" }] },
				{ type: "html", markup: "<div class=\"ui-row\"><span>diagram</span></div>" },
				{ type: "checklist", id: "todo", items: [{ id: "item-1", label: "re-run CI", checked: false }] },
			],
		},
		{
			type: "question-form",
			id: "q-form",
			questions: [
				{ id: "q1", title: "Block the merge?", mode: "single", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No", recommended: true }] },
				{ id: "q2", title: "Anything else?", mode: "freeform" },
			],
		},
	];
	ok(doc);
	// Display blocks build DOM-free view nodes; the input form builds too (its
	// interactive rendering is the ask flow's job — the node itself stays inert).
	for (const descriptor of doc) {
		const view = buildView(descriptor, {});
		assert.ok(view && typeof view.tag === "string", `buildView(${descriptor.type}) returns a view node`);
	}
});

test("block ids are anchor tokens: emitted as data-block-id, rejected when malformed", () => {
	ok([{ type: "prose", id: "finding-2", text: "hello" }]);
	const view = buildView({ type: "prose", id: "finding-2", text: "hello" }, {});
	assert.equal(view.attrs?.["data-block-id"], "finding-2");

	for (const badId of ["has space", "way".repeat(30), "nope!", ""]) {
		bad({ type: "prose", id: badId, text: "hello" }, "invalid-block-id");
	}
});

test("prose: required text, size cap, blank-line paragraph split, textContent only", () => {
	bad({ type: "prose" }, "missing-required-prop");
	bad({ type: "prose", text: "x".repeat(20_001) }, "block-check-failed");
	const view = buildView({ type: "prose", text: "one\n\ntwo" }, {});
	assert.equal(view.children.length, 2, "paragraphs split on blank lines");
	assert.equal(view.children[0].text, "one");
	assert.equal(view.children[1].text, "two");
});

test("callout: tone allowlist and required text", () => {
	ok([{ type: "callout", tone: "decision", text: "locked" }]);
	bad({ type: "callout", tone: "sparkly", text: "x" }, "block-check-failed");
	bad({ type: "callout", tone: "info" }, "missing-required-prop");
	const view = buildView({ type: "callout", tone: "danger", title: "t", text: "b" }, {});
	assert.equal(view.attrs?.["data-tone"], "danger");
});

test("annotated-code: line-anchored margin notes, capped at 100", () => {
	bad({ type: "annotated-code", text: "x", annotations: Array.from({ length: 101 }, (_, i) => ({ line: i + 1, note: "n" })) }, "block-check-failed");
	bad({ type: "annotated-code", text: "x", annotations: [{ note: "missing line" }] }, "block-check-failed");
	const view = buildView(
		{ type: "annotated-code", text: "a\nb", startLine: 10, annotations: [{ line: 11, note: "here", tone: "warning" }] },
		{},
	);
	assert.ok(JSON.stringify(view).includes("here"), "annotation note is in the built view");
});

test("diff: bounded patch carried as data for the diff renderer, never markup", () => {
	bad({ type: "diff" }, "missing-required-prop");
	bad({ type: "diff", patch: "x".repeat(512 * 1024 + 1) }, "block-check-failed");
	const view = buildView({ type: "diff", patch: "--- a\n+++ b\n", title: "t" }, {});
	assert.equal(view.diffPatch, "--- a\n+++ b\n", "patch travels as a data field");
	assert.equal(view.tag, "div");
});

test("file-tree: capped file rows with status badges", () => {
	bad({ type: "file-tree", files: Array.from({ length: 501 }, (_, i) => ({ path: `f${i}` })) }, "block-check-failed");
	bad({ type: "file-tree", files: [{ note: "no path" }] }, "block-check-failed");
	const view = buildView({ type: "file-tree", files: [{ path: "a.js", status: "added" }] }, {});
	assert.ok(JSON.stringify(view).includes("a.js"));
});

test("html: bounded markup rides the htmlMarkup field for the sanitizer, never text", () => {
	bad({ type: "html" }, "missing-required-prop");
	bad({ type: "html", markup: "x".repeat(64 * 1024 + 1) }, "block-check-failed");
	const view = buildView({ type: "html", markup: "<div>d</div>" }, {});
	assert.equal(view.htmlMarkup, "<div>d</div>", "the mounter sanitizes via view-markup — buildView never interprets it");
});

test("checklist and question-form: item/question/option caps and modes", () => {
	bad({ type: "checklist", items: Array.from({ length: 101 }, (_, i) => ({ id: `i${i}`, label: "l" })) }, "block-check-failed");
	bad({ type: "checklist", items: [{ label: "no id" }] }, "block-check-failed");
	bad({ type: "question-form", id: "q", questions: [] }, "block-check-failed");
	bad({ type: "question-form", id: "q", questions: Array.from({ length: 21 }, (_, i) => ({ id: `q${i}`, title: "t", mode: "single" })) }, "block-check-failed");
	bad({ type: "question-form", id: "q", questions: [{ id: "q1", title: "t", mode: "telepathy" }] }, "block-check-failed");
	bad(
		{ type: "question-form", id: "q", questions: [{ id: "q1", title: "t", mode: "single", options: Array.from({ length: 11 }, (_, i) => ({ id: `o${i}`, label: "l" })) }] },
		"block-check-failed",
	);
	bad({ type: "question-form", questions: [{ id: "q1", title: "t", mode: "single" }] }, "missing-required-prop");
});

test("v1 catalog and its contracts are untouched: intents stay ids, inputs stay validated", () => {
	// The v1 board-surface blocks keep working with display+action categories.
	const v1 = [{ type: "card", children: [{ type: "title", path: "name" }, { type: "action", intent: "open_session", label: "Open" }] }];
	assert.deepEqual(validateDescriptors(v1, { allowedCategories: ["display", "action"], maxNodes: 200, maxDepth: 8 }), { ok: true });
	// A hostile doc: unknown block, proto-path binding, oversized tree — all collected, never thrown.
	const hostile = validateDescriptors(
		[{ type: "script" }, { type: "title", path: "__proto__.x" }, { type: "prose", text: "ok", id: "bad id" }],
		DOC_OPTIONS,
	);
	assert.equal(hostile.ok, false);
	assert.ok(hostile.errors.length >= 3, "all violations collected");
});
