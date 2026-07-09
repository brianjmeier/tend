/** @type {Array<{ id: string, title: string, status: string }>} */
const NO_DOCUMENTS = [];

/** @type {Array<{ id: string, label: string, type: string, value: string, options?: string[], disabled: boolean }>} */
const NO_QUESTIONS = [];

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
export function buildDocsSurface(session) {
	const details = sessionDetails(session);
	return {
		id: `docs:${details.id}`,
		title: "Review docs",
		subtitle: details.title,
		availability: {
			id: `docs-availability:${details.id}`,
			title: "Review docs unavailable",
			reason: "Rich review docs are not available in the React renderer yet; published documents remain safely stored in the session workspace.",
		},
		documents: NO_DOCUMENTS,
		filePreview: {
			title: "Renderer migration pending",
			path: ".pi/docs",
			lines: previewLines("Tend will not render untrusted review documents until the validated React renderer is available."),
		},
		askForm: {
			id: `ask:${details.id}`,
			title: "Questions",
			questions: NO_QUESTIONS,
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
