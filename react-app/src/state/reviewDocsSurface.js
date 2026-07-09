const REVIEW_DECISIONS = [
	{ id: "approve", label: "Approve", disabled: true },
	{ id: "changes", label: "Request changes", disabled: true },
	{ id: "comment", label: "Comment", disabled: true },
];

const ASK_QUESTIONS = [
	{ id: "scope", label: "Review focus", type: "freeform", value: "" },
	{ id: "confidence", label: "Decision confidence", type: "choice", options: ["Ready", "Needs changes", "Blocked"], value: "" },
];

export function questionChoiceOptions(question = {}) {
	return (Array.isArray(question.options) ? question.options : [])
		.map((option) => String(option ?? ""))
		.filter(Boolean);
}

export function normalizeQuestionChoiceValue(question = {}) {
	if (question.type !== "choice") return "";
	const value = question.value == null ? "" : String(question.value);
	const options = questionChoiceOptions(question);
	return options.includes(value) ? value : "";
}

/**
 * @param {import("../data/boardSeed").SessionPaneView} session
 */
export function buildReviewSurface(session) {
	const details = sessionDetails(session);
	return {
		id: `review:${details.id}`,
		title: "Code review",
		subtitle: details.title,
		summary: summaryRows(details),
		sources: [
			{
				id: "working-tree",
				label: "Working tree",
				status: details.workspace ? "Workspace ready" : "Workspace pending",
			},
			{
				id: "branch-range",
				label: "Branch range",
				status: details.branch ? details.branch : "Base branch pending",
			},
		],
		files: [
			{
				path: details.workspace || details.title,
				status: "Diff snapshot pending",
				comments: 0,
			},
		],
		decisions: REVIEW_DECISIONS,
		commentDraft: "",
	};
}

/**
 * @param {import("../data/boardSeed").SessionPaneView} session
 */
export function buildDocsSurface(session) {
	const details = sessionDetails(session);
	const note = details.notice || details.activityMessage || "No published review notes yet.";
	return {
		id: `docs:${details.id}`,
		title: "Review docs",
		subtitle: details.title,
		documents: [
			{
				id: "session-notes",
				title: "Session notes",
				status: details.notice ? "Published" : "Empty",
			},
			{
				id: "feedback",
				title: "Feedback",
				status: "Draft",
			},
		],
		filePreview: {
			title: "File preview",
			path: details.workspace || details.title,
			lines: previewLines(note),
		},
		askForm: {
			id: `ask:${details.id}`,
			title: "Questions",
			questions: ASK_QUESTIONS,
			submitDisabled: true,
		},
	};
}

function sessionDetails(session = {}) {
	const metaParts = Array.isArray(session.metaParts) ? session.metaParts.map((part) => String(part ?? "")) : [];
	return {
		id: String(session.id ?? ""),
		title: String(session.title || session.id || "Session"),
		status: String(session.status || "detached"),
		activity: String(session.activity || ""),
		activityMessage: String(session.activityMessage || ""),
		notice: String(session.notice || ""),
		branch: metaParts.find((part) => part && !part.startsWith("/") && !part.endsWith("ago")) ?? "",
		workspace: metaParts.find((part) => part.startsWith("/")) ?? "",
		metaParts,
	};
}

function summaryRows(details) {
	return [
		["Status", details.status],
		["Branch", details.branch || "Pending"],
		["Workspace", details.workspace || "Pending"],
	].map(([label, value]) => ({ label, value }));
}

function previewLines(text) {
	const lines = String(text ?? "")
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
	const safeLines = lines.length ? lines : ["No preview content."];
	return safeLines.slice(0, 6).map((line, index) => ({
		number: index + 1,
		text: line.length > 120 ? `${line.slice(0, 119)}...` : line,
	}));
}
