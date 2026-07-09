import assert from "node:assert/strict";
import test from "node:test";

import { buildDocsSurface, buildReviewSurface } from "../react-app/src/state/reviewDocsSurface.js";

const session = {
	id: "review-1",
	contextId: "reviewers",
	title: "PR comment pass",
	status: "blocked",
	activity: "idle",
	activityMessage: "Review requested",
	notice: "Line 12 needs another look.\nDocs are ready.",
	metaParts: ["feature/react-review", "/work/tend/review", "8m ago", "Review"],
	crumbs: [],
	terminals: {
		agent: { key: "agent:pane-1", terminalId: "pane:pane-1", role: "pi", label: "Pi", status: "detached" },
		shell: { key: "shell:pane-1", terminalId: "pane:pane-1:shell", role: "shell", label: "Shell", status: "closed" },
	},
};

test("React review surface projects decision chrome from session snapshot only", () => {
	const review = buildReviewSurface(session);

	assert.equal(review.id, "review:review-1");
	assert.equal(review.title, "Code review");
	assert.equal(review.subtitle, "PR comment pass");
	assert.deepEqual(review.summary, [
		{ label: "Status", value: "blocked" },
		{ label: "Branch", value: "feature/react-review" },
		{ label: "Workspace", value: "/work/tend/review" },
	]);
	assert.deepEqual(review.sources.map((source) => [source.id, source.status]), [
		["working-tree", "Workspace ready"],
		["branch-range", "feature/react-review"],
	]);
	assert.deepEqual(review.files, [{ path: "/work/tend/review", status: "Diff snapshot pending", comments: 0 }]);
	assert.deepEqual(
		review.decisions.map((decision) => [decision.id, decision.label, decision.disabled]),
		[
			["approve", "Approve", true],
			["changes", "Request changes", true],
			["comment", "Comment", true],
		],
	);
});

test("React docs surface projects file preview and ask-form shells", () => {
	const docs = buildDocsSurface(session);

	assert.equal(docs.id, "docs:review-1");
	assert.deepEqual(docs.documents.map((doc) => [doc.id, doc.title, doc.status]), [
		["session-notes", "Session notes", "Published"],
		["feedback", "Feedback", "Draft"],
	]);
	assert.deepEqual(docs.filePreview, {
		title: "File preview",
		path: "/work/tend/review",
		lines: [
			{ number: 1, text: "Line 12 needs another look." },
			{ number: 2, text: "Docs are ready." },
		],
	});
	assert.deepEqual(docs.askForm.questions.map((question) => question.id), ["scope", "confidence"]);
	assert.equal(docs.askForm.submitDisabled, true);
});
