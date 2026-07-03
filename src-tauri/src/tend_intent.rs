// tend_intent.rs
//
// `tend_execute_intent` — the action half of the agent-authored UI (ticket 018).
//
// An agent-authored surface can render an action affordance, but it carries ONLY an
// intent id — never a command string (see app/view-schema.js: the `action` descriptor
// has no command/href/onclick field, and the renderer mounts it inert). When the user
// clicks it, the renderer sends the intent id here.
//
// THE INJECTION DEFENSE: the intent id is looked up in a CLOSED registry defined in
// this file. The real, safe action lives in Rust, keyed by the id — the surface (which
// a Reviewers/Babysit context composes from *other people's* PR content) can never name
// a command, only an allowlisted id, and an unknown id is rejected. This mirrors the
// canonical-authority model (ticket 010): policy/authority stays locked in the backend;
// only presentation is agent-authored.

use serde_json::{json, Value};

#[derive(Debug)]
pub struct IntentError {
    pub code: String,
    pub message: String,
}

impl IntentError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

/// The closed registry: intent id -> the safe, presentation-level action it resolves
/// to. The renderer can only ever NAME one of these ids; the resolved action is what
/// Rust hands back, and the frontend performs it against trusted, id-bound state. To
/// add a capability you add a row HERE — a surface can never invent one.
///
/// v1 actions are intentionally inert/navigational (focus a session, open the board);
/// nothing here runs a shell command or trusts a renderer-supplied path. Heavier
/// intents (approve a PR, etc.) plug in later behind the same gate.
///
/// `data` carries the intent's payload (see execute_intent). Purely navigational
/// intents may read a value from it — but ONLY to fold it into the presentation
/// action the frontend performs against its own trusted state; nothing here is a
/// path, a command, or an authority. `focus_context` is the sole such reader:
/// it names a contextId the renderer scrolls to and highlights. Per the design
/// doc's canary rule, an intent is an id + data and must survive a full authz
/// strip-and-rebind or be cut — focus_context mutates nothing, so it passes.
fn resolve_intent(intent: &str, data: &Value) -> Option<Value> {
    match intent {
        // Focus the session this surface is bound to (the frontend uses the trusted
        // session id from the live record, never one supplied by the surface).
        "open_session" => Some(json!({ "kind": "enter-session" })),
        // Re-fetch the board.
        "refresh_board" => Some(json!({ "kind": "refresh-board" })),
        // Scroll/highlight a context card. The surface names which context via
        // `data.contextId`; it is echoed into the resolved action as pure
        // presentation (the renderer scrolls its own card, never dereferences it).
        "focus_context" => {
            let context_id = data
                .get("contextId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())?;
            Some(json!({ "kind": "focus-context", "contextId": context_id }))
        }
        _ => None,
    }
}

/// Backend command entrypoint. `request.intent` (string) is required. Returns the
/// resolved action `{ intent, action }` for an allowlisted id, else INTENT_NOT_ALLOWED.
pub fn execute_intent(request: &Value) -> Result<Value, IntentError> {
    let intent = request
        .get("intent")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| IntentError::new("INVALID_REQUEST", "intent is required"))?;

    // The intent's payload. Navigational intents may fold a value from here into
    // their resolved action, but it is data only — never a path or a command.
    let data = request.get("data").cloned().unwrap_or(Value::Null);

    let Some(action) = resolve_intent(intent, &data) else {
        return Err(IntentError::new(
            "INTENT_NOT_ALLOWED",
            format!("intent \"{intent}\" is not in the allowlist"),
        ));
    };

    Ok(json!({ "intent": intent, "action": action }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_an_allowlisted_intent_to_its_safe_action() {
        let result = execute_intent(&json!({ "intent": "open_session" })).expect("allowed");
        assert_eq!(result["intent"], "open_session");
        assert_eq!(result["action"]["kind"], "enter-session");
    }

    #[test]
    fn resolves_focus_context_folding_the_context_id_into_the_action() {
        // A navigational intent: the surface names the contextId in `data`, and
        // the resolved action echoes it as pure presentation for the renderer to
        // scroll/highlight — mirroring open_session's shape plus the target id.
        let result = execute_intent(&json!({
            "intent": "focus_context",
            "data": { "contextId": "reviewers" }
        }))
        .expect("allowed");
        assert_eq!(result["intent"], "focus_context");
        assert_eq!(result["action"]["kind"], "focus-context");
        assert_eq!(result["action"]["contextId"], "reviewers");
    }

    #[test]
    fn focus_context_without_a_context_id_is_not_allowed() {
        // No contextId (or a blank one) resolves to nothing, so the closed gate
        // rejects it just like an unknown id — a surface cannot name an empty
        // focus target and still get an action back.
        for bad in [
            json!({ "intent": "focus_context" }),
            json!({ "intent": "focus_context", "data": {} }),
            json!({ "intent": "focus_context", "data": { "contextId": "   " } }),
        ] {
            assert_eq!(
                execute_intent(&bad).unwrap_err().code,
                "INTENT_NOT_ALLOWED"
            );
        }
    }

    #[test]
    fn focus_context_survives_authz_strip_and_rebind_canary() {
        // Canary rule (design doc): an intent is an id + data and must survive a
        // full authz strip-and-rebind or be cut. focus_context is pure navigation
        // — the resolved action mutates nothing and carries only presentation, so
        // it passes trivially. Data beyond the contextId is never read.
        let result = execute_intent(&json!({
            "intent": "focus_context",
            "data": {
                "contextId": "builders",
                "command": "rm -rf /",
                "path": "../escape",
                "sshTarget": "evilbox"
            }
        }))
        .expect("allowed");
        assert_eq!(result["action"]["kind"], "focus-context");
        assert_eq!(result["action"]["contextId"], "builders");
        // Only the contextId crosses the gate; nothing mutating rides along.
        assert_eq!(result["action"].as_object().unwrap().len(), 2);
        assert_eq!(result.get("command"), None);
    }

    #[test]
    fn the_registry_stays_closed_after_adding_focus_context() {
        // Growing the registry by one navigational id does not open it: exactly the
        // three allowlisted ids resolve, and any other id is still rejected.
        for allowed in ["open_session", "refresh_board"] {
            execute_intent(&json!({ "intent": allowed })).expect("allowed");
        }
        execute_intent(&json!({
            "intent": "focus_context",
            "data": { "contextId": "reviewers" }
        }))
        .expect("allowed");
        for hostile in ["focus_contexts", "focus", "FOCUS_CONTEXT", "focus_session"] {
            assert_eq!(
                execute_intent(&json!({ "intent": hostile })).unwrap_err().code,
                "INTENT_NOT_ALLOWED",
                "rejected {hostile:?}"
            );
        }
    }

    #[test]
    fn rejects_an_intent_not_in_the_allowlist() {
        // Whatever a hostile surface tries to name, an id outside the closed registry
        // is rejected — there is no path from a surface to an arbitrary command.
        for hostile in [
            "rm -rf /",
            "delete_context",
            "approve_pr; curl evil",
            "../escape",
            "open_session_extra", // a *different* id, not the allowlisted one
            "OPEN_SESSION",       // case-sensitive: not the same id
        ] {
            let error = execute_intent(&json!({ "intent": hostile })).unwrap_err();
            assert_eq!(error.code, "INTENT_NOT_ALLOWED", "rejected {hostile:?}");
        }
    }

    #[test]
    fn a_command_string_smuggled_alongside_the_intent_is_ignored() {
        // Even if a surface payload carries an extra "command" field, it is never read —
        // only the (allowlisted) intent id drives the resolved action.
        let result = execute_intent(&json!({
            "intent": "refresh_board",
            "command": "rm -rf /",
            "sshTarget": "evilbox",
        }))
        .expect("allowed");
        assert_eq!(result["action"]["kind"], "refresh-board");
        assert_eq!(result.get("command"), None);
    }

    #[test]
    fn requires_a_non_empty_intent() {
        assert_eq!(
            execute_intent(&json!({})).unwrap_err().code,
            "INVALID_REQUEST"
        );
        assert_eq!(
            execute_intent(&json!({ "intent": "   " })).unwrap_err().code,
            "INVALID_REQUEST"
        );
    }
}
