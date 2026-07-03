// Slice 9 of the reimagine-tend plan: app/ask-form.js — the pure half of
// "agents ask, the user answers in place". A question-form block (DSL v2) plus
// the user's raw input values fold into ONE tend_session_feedback request
// (source "ask", kind "answer" items, anchors carrying blockId/questionId —
// structural data only). Submission is RENDERER CHROME calling the spine
// command directly — never an agent-authored action, so the closed intent
// registry stays navigational.

import assert from "node:assert/strict";
import test from "node:test";
import { buildAskSubmission } from "../packages/core/src/ask-form.js";

const FORM = {
	type: "question-form",
	id: "q-form",
	questions: [
		{ id: "q1", title: "Block the merge?", mode: "single", options: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }] },
		{ id: "q2", title: "Which findings apply?", mode: "multi", options: [{ id: "f1", label: "One" }, { id: "f2", label: "Two" }] },
		{ id: "q3", title: "Anything else?", mode: "freeform" },
	],
};

test("folds answered questions into one source=ask feedback payload with structural anchors", () => {
	const request = buildAskSubmission({
		sessionId: "sess-1",
		form: FORM,
		values: { q1: { optionIds: ["yes"] }, q2: { optionIds: ["f1", "f2"] }, q3: { freeform: "ship it" } },
	});

	assert.equal(request.sessionId, "sess-1");
	assert.equal(request.feedback.source, "ask");
	assert.equal(request.feedback.items.length, 3);

	const [a1, a2, a3] = request.feedback.items;
	assert.equal(a1.kind, "answer");
	assert.deepEqual(a1.anchor, { blockId: "q-form", questionId: "q1" });
	assert.deepEqual(a1.answer, { optionIds: ["yes"] });
	assert.deepEqual(a2.answer, { optionIds: ["f1", "f2"] });
	assert.deepEqual(a3.answer, { freeform: "ship it" });
	assert.ok(a1.id && a2.id && a3.id && a1.id !== a2.id, "items carry unique ids");
});

test("docId rides the payload so the spine can journal ask_answered against ask_posted's askId", () => {
	const request = buildAskSubmission({
		sessionId: "s",
		docId: "review-with-ask",
		form: FORM,
		values: { q3: { freeform: "done" } },
	});
	assert.equal(request.feedback.docId, "review-with-ask");
	const bare = buildAskSubmission({ sessionId: "s", form: FORM, values: { q3: { freeform: "done" } } });
	assert.ok(!("docId" in bare.feedback), "docId omitted when absent");
});

test("unanswered questions are omitted; a fully empty submission is rejected", () => {
	const partial = buildAskSubmission({ sessionId: "s", form: FORM, values: { q3: { freeform: "only this" } } });
	assert.equal(partial.feedback.items.length, 1);
	assert.equal(partial.feedback.items[0].anchor.questionId, "q3");

	assert.throws(() => buildAskSubmission({ sessionId: "s", form: FORM, values: {} }), /answer/i);
	assert.throws(() => buildAskSubmission({ sessionId: "s", form: FORM, values: { q3: { freeform: "   " } } }), /answer/i);
});

test("answers are validated against the form: unknown options and modes are refused", () => {
	assert.throws(
		() => buildAskSubmission({ sessionId: "s", form: FORM, values: { q1: { optionIds: ["nope"] } } }),
		/option/i,
	);
	assert.throws(
		() => buildAskSubmission({ sessionId: "s", form: FORM, values: { q1: { optionIds: ["yes", "no"] } } }),
		/single/i,
	);
	assert.throws(
		() => buildAskSubmission({ sessionId: "s", form: FORM, values: { q3: { optionIds: ["yes"] } } }),
		/freeform/i,
	);
});

test("freeform text is bounded and trimmed", () => {
	const request = buildAskSubmission({ sessionId: "s", form: FORM, values: { q3: { freeform: "  padded  " } } });
	assert.equal(request.feedback.items[0].answer.freeform, "padded");
	assert.throws(
		() => buildAskSubmission({ sessionId: "s", form: FORM, values: { q3: { freeform: "x".repeat(10_001) } } }),
		/10/,
	);
});
