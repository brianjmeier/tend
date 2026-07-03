// app/ask-form.js
// Pure half of "agents ask, the user answers in place" (reimagine-tend
// slice 9): fold a question-form block + the user's input values into ONE
// tend_session_feedback request. Anchors are structural data (blockId +
// questionId) — never interpreted. Submission is renderer chrome calling the
// spine command directly; the closed intent registry stays navigational.

const MAX_FREEFORM = 10_000;

export function buildAskSubmission({ sessionId, form, values, docId }) {
	const questions = Array.isArray(form?.questions) ? form.questions : [];
	const supplied = values && typeof values === "object" ? values : {};
	const items = [];

	for (const question of questions) {
		const value = supplied[question.id];
		if (!value) continue;
		const answer = normalizeAnswer(question, value);
		if (!answer) continue;
		items.push({
			id: `ask-${form.id}-${question.id}`,
			kind: "answer",
			anchor: { blockId: String(form.id), questionId: String(question.id) },
			answer,
		});
	}

	if (items.length === 0) {
		throw new Error("Nothing to send: answer at least one question.");
	}
	const feedback = { source: "ask", items };
	// docId lets the spine journal ask_answered against ask_posted's
	// "<docId>#<blockId>" askId, clearing the Rail's waiting queue.
	if (docId !== undefined && docId !== null && String(docId).trim()) feedback.docId = String(docId);
	return { sessionId, feedback };
}

function normalizeAnswer(question, value) {
	if (question.mode === "freeform") {
		if (value.optionIds !== undefined) throw new Error(`"${question.id}" is freeform — options are not accepted.`);
		const freeform = String(value.freeform ?? "").trim();
		if (!freeform) return null;
		if (freeform.length > MAX_FREEFORM) throw new Error(`Answer exceeds ${MAX_FREEFORM} characters.`);
		return { freeform };
	}

	const optionIds = Array.isArray(value.optionIds) ? value.optionIds.map(String) : [];
	if (optionIds.length === 0) return null;
	const known = new Set((question.options ?? []).map((option) => String(option.id)));
	for (const id of optionIds) {
		if (!known.has(id)) throw new Error(`Unknown option "${id}" for question "${question.id}".`);
	}
	if (question.mode === "single" && optionIds.length > 1) {
		throw new Error(`"${question.id}" is single-choice.`);
	}
	return { optionIds };
}
