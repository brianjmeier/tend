// tend-intent.mjs
//
// `tend_execute_intent` — the action half of the agent-authored UI (ticket 018).
// Port of src-tauri/src/tend_intent.rs. Same closed registry, same error codes.
//
// An agent-authored surface can render an action affordance carrying ONLY an
// intent id — never a command string. The intent id is looked up in a CLOSED
// registry defined here; the safe action lives in code, keyed by the id, so a
// surface can never name a command, only an allowlisted id.

class IntentError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "IntentError";
		this.code = code;
	}
}

/**
 * The closed registry: intent id -> the safe, presentation-level action it
 * resolves to. Port of Rust `resolve_intent`. Returns null when the id is not
 * allowlisted (Rust returns None).
 */
function resolveIntent(intent, data) {
	switch (intent) {
		// Focus the session this surface is bound to.
		case "open_session":
			return { kind: "enter-session" };
		// Re-fetch the board.
		case "refresh_board":
			return { kind: "refresh-board" };
		// Scroll/highlight a context card. The surface names which context via
		// `data.contextId`; it is echoed as pure presentation.
		case "focus_context": {
			const contextId = trimmedString(data?.contextId);
			if (!contextId) return null;
			return { kind: "focus-context", contextId };
		}
		default:
			return null;
	}
}

function trimmedString(value) {
	if (typeof value !== "string") return null;
	const trimmed = value.trim();
	return trimmed ? trimmed : null;
}

/**
 * Backend command entrypoint. `request.intent` (string) is required. Returns the
 * resolved action `{ intent, action }` for an allowlisted id, else throws
 * INTENT_NOT_ALLOWED. Port of Rust `execute_intent`.
 */
export function executeIntent(request = {}) {
	const intent = trimmedString(request?.intent);
	if (!intent) {
		throw new IntentError("INVALID_REQUEST", "intent is required");
	}

	// The intent's payload. Navigational intents may fold a value from here into
	// their resolved action, but it is data only — never a path or a command.
	const data = request?.data ?? null;

	const action = resolveIntent(intent, data);
	if (action == null) {
		throw new IntentError("INTENT_NOT_ALLOWED", `intent "${intent}" is not in the allowlist`);
	}

	return { intent, action };
}
