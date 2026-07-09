import assert from "node:assert/strict";
import test from "node:test";

import {
	buildReviewDecisionRequest,
	buildReviewFeedbackRequest,
	createReviewState,
	loadReviewSnapshot,
	loadReviewDrafts,
	reduceReviewState,
	reviewDraftStorageKey,
	saveReviewDrafts,
} from "../react-app/src/state/sessionReview.js";

const DIFF = [
	"diff --git a/src/app.js b/src/app.js",
	"--- a/src/app.js",
	"+++ b/src/app.js",
	"@@ -1,2 +1,2 @@",
	"-old value",
	"+new value",
	" context",
].join("\n");

function snapshot({ hash = "0123456789abcdef", truncated = false } = {}) {
	return {
		ok: true,
		data: {
			preview: {
				sessionId: "session-1",
				sources: [
					{
						id: "working-tree",
						title: "Working tree",
						diff: DIFF,
						diffHash: hash,
						truncated,
						files: [{ path: "src/app.js", additions: 1, deletions: 1, status: "modified" }],
					},
				],
			},
		},
	};
}

test("review loads are session-keyed and ignore stale responses", () => {
	let state = createReviewState("session-1");
	state = reduceReviewState(state, { type: "load-started", sessionId: "session-1", requestId: 1 });
	state = reduceReviewState(state, { type: "load-started", sessionId: "session-1", requestId: 2 });

	const stale = reduceReviewState(state, {
		type: "load-succeeded",
		sessionId: "session-1",
		requestId: 1,
		response: snapshot({ hash: "aaaaaaaaaaaaaaaa" }),
	});
	assert.strictEqual(stale, state);

	state = reduceReviewState(state, {
		type: "load-succeeded",
		sessionId: "session-1",
		requestId: 2,
		response: snapshot(),
	});
	assert.equal(state.status, "ready");
	assert.equal(state.activeSourceId, "working-tree");
	assert.equal(state.sources[0].diffHash, "0123456789abcdef");

	const wrongSession = reduceReviewState(state, {
		type: "load-failed",
		sessionId: "session-2",
		requestId: 2,
		message: "late failure",
	});
	assert.strictEqual(wrongSession, state);
});

test("review source selection stays within the loaded snapshot and session changes reset state", () => {
	let state = createReviewState("session-1");
	state = reduceReviewState(state, { type: "load-started", sessionId: "session-1", requestId: 1 });
	const response = snapshot();
	response.data.preview.sources.push({
		...response.data.preview.sources[0],
		id: "branch-range",
		title: "vs main",
		diffHash: "fedcba9876543210",
	});
	state = reduceReviewState(state, { type: "load-succeeded", sessionId: "session-1", requestId: 1, response });

	state = reduceReviewState(state, { type: "source-selected", sessionId: "session-1", sourceId: "branch-range" });
	assert.equal(state.activeSourceId, "branch-range");
	const unknown = reduceReviewState(state, { type: "source-selected", sessionId: "session-1", sourceId: "unknown" });
	assert.strictEqual(unknown, state);

	state = reduceReviewState(state, { type: "session-changed", sessionId: "session-2" });
	assert.deepEqual(state, createReviewState("session-2"));
});

test("review snapshot loading uses only the trusted session id", async () => {
	const calls = [];
	const response = snapshot();
	const result = await loadReviewSnapshot(async (command, request) => {
		calls.push([command, request]);
		return response;
	}, "session-1");

	assert.deepEqual(calls, [["tend_session_review_snapshot", { sessionId: "session-1" }]]);
	assert.strictEqual(result, response);
});

test("review drafts persist only within their session and exact diff hash", () => {
	const values = new Map();
	const storage = {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => values.set(key, value),
		removeItem: (key) => values.delete(key),
	};
	const drafts = [
		{
			id: "draft-1",
			kind: "comment",
			anchor: { file: "src/app.js", side: "new", lineStart: 2, lineEnd: 2, quote: "new value" },
			text: "Please cover this branch.",
		},
	];

	saveReviewDrafts(storage, "session-1", "0123456789abcdef", drafts);
	assert.match(reviewDraftStorageKey("session-1", "0123456789abcdef"), /session-1.*0123456789abcdef/);
	assert.deepEqual(loadReviewDrafts(storage, "session-1", "0123456789abcdef"), drafts);
	assert.deepEqual(loadReviewDrafts(storage, "session-1", "fedcba9876543210"), []);
	assert.deepEqual(loadReviewDrafts(storage, "session-2", "0123456789abcdef"), []);

	saveReviewDrafts(storage, "session-1", "0123456789abcdef", []);
	assert.equal(values.size, 0);
});

test("review feedback carries line anchors and the exact source hash", () => {
	const source = snapshot().data.preview.sources[0];
	const request = buildReviewFeedbackRequest("session-1", source, [
		{
			id: "draft-1",
			kind: "comment",
			anchor: { file: "src/app.js", side: "new", lineStart: 2, lineEnd: 2, quote: "new value" },
			text: "Please cover this branch.",
		},
	]);

	assert.deepEqual(request, {
		sessionId: "session-1",
		feedback: {
			source: "code-review",
			diffHash: "0123456789abcdef",
			items: [
				{
					id: "draft-1",
					kind: "comment",
					anchor: { file: "src/app.js", side: "new", lineStart: 2, lineEnd: 2, quote: "new value" },
					text: "Please cover this branch.",
				},
			],
		},
	});
});

test("review decisions are exact-hash bound and unavailable for truncated snapshots", () => {
	const source = snapshot().data.preview.sources[0];
	assert.deepEqual(buildReviewDecisionRequest("session-1", source, "approve"), {
		sessionId: "session-1",
		decision: "approve",
		sourceId: "working-tree",
		expectedDiffHash: "0123456789abcdef",
	});
	assert.deepEqual(buildReviewDecisionRequest("session-1", source, "reject"), {
		sessionId: "session-1",
		decision: "reject",
		sourceId: "working-tree",
		expectedDiffHash: "0123456789abcdef",
	});
	assert.throws(
		() => buildReviewDecisionRequest("session-1", snapshot({ truncated: true }).data.preview.sources[0], "approve"),
		/truncated/i,
	);
});
