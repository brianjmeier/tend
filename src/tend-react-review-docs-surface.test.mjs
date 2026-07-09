import assert from "node:assert/strict";
import test from "node:test";

import { buildDocsSurface } from "../react-app/src/state/reviewDocsSurface.js";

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

test("React docs surface stays honest until the safe rich-doc renderer is ported", () => {
	const docs = buildDocsSurface(session);

	assert.equal(docs.id, "docs:review-1");
	assert.deepEqual(docs.documents, []);
	assert.deepEqual(docs.filePreview, {
		title: "Renderer migration pending",
		path: ".pi/docs",
		lines: [
			{ number: 1, text: "Tend will not render untrusted review documents until the validated React renderer is available." },
		],
	});
	assert.deepEqual(docs.askForm.questions, []);
	assert.equal(docs.askForm.submitDisabled, true);
	assert.deepEqual(docs.availability, {
		id: "docs-availability:review-1",
		title: "Review docs unavailable",
		reason: "Rich review docs are not available in the React renderer yet; published documents remain safely stored in the session workspace.",
	});
});
