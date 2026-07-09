const DRAFT_STORAGE_PREFIX = "tend.reviewDrafts.v1";

export function createReviewState(sessionId) {
	return {
		sessionId: String(sessionId ?? ""),
		status: "idle",
		requestId: 0,
		sources: [],
		activeSourceId: null,
		message: "",
	};
}

export function reduceReviewState(state, action) {
	if (action?.type === "session-changed") return createReviewState(action.sessionId);
	if (!action || action.sessionId !== state.sessionId) return state;
	if (action.type === "source-selected") return selectReviewSource(state, action.sourceId);
	if (action.type === "load-started") {
		return {
			...state,
			status: "loading",
			requestId: action.requestId,
			message: "",
		};
	}
	if (action.requestId !== state.requestId) return state;
	if (action.type === "load-failed") {
		return {
			...state,
			status: "error",
			sources: [],
			activeSourceId: null,
			message: String(action.message || "Review snapshot failed."),
		};
	}
	if (action.type === "load-succeeded") {
		const sources = normalizeSources(action.response?.data?.preview?.sources);
		return {
			...state,
			status: "ready",
			sources,
			activeSourceId: sources.some((source) => source.id === state.activeSourceId)
				? state.activeSourceId
				: sources[0]?.id ?? null,
			message: "",
		};
	}
	return state;
}

export function selectReviewSource(state, sourceId) {
	return state.sources.some((source) => source.id === sourceId)
		? { ...state, activeSourceId: sourceId }
		: state;
}

export function loadReviewSnapshot(invokeTend, sessionId) {
	return invokeTend("tend_session_review_snapshot", {
		sessionId: requiredString(sessionId, "sessionId"),
	});
}

export function reviewDraftStorageKey(sessionId, diffHash) {
	return `${DRAFT_STORAGE_PREFIX}:${encodeURIComponent(String(sessionId ?? ""))}:${String(diffHash ?? "")}`;
}

export function loadReviewDrafts(storage, sessionId, diffHash) {
	try {
		const raw = storage?.getItem(reviewDraftStorageKey(sessionId, diffHash));
		if (!raw) return [];
		const value = JSON.parse(raw);
		return Array.isArray(value) ? value.filter(isReviewDraft) : [];
	} catch {
		return [];
	}
}

export function saveReviewDrafts(storage, sessionId, diffHash, drafts) {
	const key = reviewDraftStorageKey(sessionId, diffHash);
	try {
		if (!Array.isArray(drafts) || drafts.length === 0) {
			storage?.removeItem(key);
			return;
		}
		storage?.setItem(key, JSON.stringify(drafts.filter(isReviewDraft)));
	} catch {
		/* Draft persistence is best-effort; the in-memory editor remains usable. */
	}
}

export function buildReviewFeedbackRequest(sessionId, source, drafts) {
	const id = requiredString(sessionId, "sessionId");
	const diffHash = sourceHash(source);
	const items = Array.isArray(drafts) ? drafts.filter(isReviewDraft) : [];
	if (items.length === 0) throw new Error("Add at least one review comment before sending.");
	return {
		sessionId: id,
		feedback: {
			source: "code-review",
			diffHash,
			items,
		},
	};
}

export function buildReviewDecisionRequest(sessionId, source, decision) {
	const id = requiredString(sessionId, "sessionId");
	if (source?.truncated === true) {
		throw new Error("Decisions are unavailable for a truncated diff snapshot.");
	}
	if (decision !== "approve" && decision !== "reject") {
		throw new Error("Review decision must be approve or reject.");
	}
	return {
		sessionId: id,
		decision,
		sourceId: requiredString(source?.id, "sourceId"),
		expectedDiffHash: sourceHash(source),
	};
}

function normalizeSources(value) {
	if (!Array.isArray(value)) return [];
	return value.filter((source) => {
		return source && typeof source === "object" && typeof source.id === "string" && typeof source.diffHash === "string";
	});
}

function sourceHash(source) {
	const hash = requiredString(source?.diffHash, "diffHash");
	if (!/^[0-9a-fA-F]{16}$/.test(hash)) throw new Error("Review source has an invalid diff hash.");
	return hash;
}

function requiredString(value, field) {
	const text = typeof value === "string" ? value.trim() : "";
	if (!text) throw new Error(`${field} is required.`);
	return text;
}

function isReviewDraft(value) {
	return Boolean(
		value &&
			typeof value === "object" &&
			typeof value.id === "string" &&
			value.kind === "comment" &&
			typeof value.text === "string" &&
			value.text.trim() &&
			value.anchor &&
			typeof value.anchor === "object" &&
			typeof value.anchor.file === "string" &&
			Number.isInteger(value.anchor.lineStart),
	);
}
