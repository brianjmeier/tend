//! What the program a move lands on is told: a limit's move hands it the work to own, and a move
//! back up hands it the conversation to carry on.

use tend_models::{Decision, Why};
use tend_programs::{Credential, ModelRefusal, Route};
use tend_wire::next::{At, LimitThen, SessionId, TimeZone, Until, UsageLimitNote};

/// The words the program on `to` is told once the conversation moved there from `from`.
pub(crate) fn told(from: &Route, to: &Route, why: &Why) -> String {
    let (from, to) = (label(from), label(to));
    match why {
        Why::Left(refusal) => {
            let not_yours = match refusal {
                ModelRefusal::Spent { .. } | ModelRefusal::SpendLimit | ModelRefusal::RateLimited { .. } => " That limit is not yours: you have usage.",
                _ => "",
            };
            format!(
                "The conversation moved to you, {to}, from {from} because {from} {}.{not_yours} You own this work now: carry it through, and never \
                 plan around, defer to or wait for another program. Background tasks or subagents the previous agent started ended with its process; \
                 start any you still need. Acknowledge in one line, then continue.",
                reached(refusal)
            )
        }
        Why::Freed => format!(
            "The conversation moved to you, {to}; carry on where it left off. Start any background work you still need: what started on {from} \
             ended with it."
        ),
    }
}

/// The note a usage limit leaves in the conversation once D6 decided: the account, the limit, the
/// provider's reason and where the conversation moved or until when it holds; the note's text
/// words its time in UTC, and its detail carries the note for every surface to word on the
/// person's clock. None for a refusal that is no limit, and for a decision to stay.
pub(crate) fn limit_note(route: &Route, refusal: &ModelRefusal, decision: &Decision, now: At) -> Option<(String, serde_json::Value)> {
    let (limit, reason) = match refusal {
        ModelRefusal::Spent { window, reason, .. } => (window_words(window.as_str()), reason.clone()),
        ModelRefusal::SpendLimit => ("spend limit".to_owned(), None),
        ModelRefusal::RateLimited { .. } => ("rate limit".to_owned(), None),
        _ => return None,
    };
    let then = match decision {
        Decision::Move { to, .. } => LimitThen::Moved { to: label(to) },
        Decision::Hold { until } => LimitThen::Held { until: until.map_or(Until::Checking, Until::At) },
        Decision::Stay => return None,
    };
    let account = match &route.credential {
        Credential::Home(name) | Credential::Tag(name) => name.to_string(),
        Credential::Own => format!("{}'s own sign-in", route.program),
    };
    let note = UsageLimitNote { account, limit, reason, then };
    let text = note.words(now, &TimeZone::UTC);
    Some((text, serde_json::json!({ UsageLimitNote::DETAIL: note })))
}

fn window_words(window: &str) -> String {
    match window {
        "usage" => "usage limit".to_owned(),
        window => format!("{} usage limit", window.replace('_', "-")),
    }
}

/// A route as its program, model and credential name it.
fn label(route: &Route) -> String {
    let model = route.model.as_ref().map(|model| format!(" · {model}")).unwrap_or_default();
    let on = match &route.credential {
        Credential::Home(name) | Credential::Tag(name) => format!(" on {name}"),
        Credential::Own => String::new(),
    };
    format!("{}{model}{on}", route.program)
}

/// What a planter is told once Tend will not ask its helper's refused turn again.
pub(crate) fn helper_failed(callsign: &str, helper: &SessionId, refusal: &ModelRefusal, why: &str) -> String {
    format!(
        "Your helper {callsign} ({helper}) stopped: its model {}, and Tend will not ask it again because {why}. Read its work with \
         peers.transcript, then carry on, start another helper or end it.",
        reached(refusal)
    )
}

/// What the route a refusal left came to.
fn reached(refusal: &ModelRefusal) -> String {
    match refusal {
        ModelRefusal::Spent { window, .. } => format!("hit its {}", window_words(window.as_str())),
        ModelRefusal::SpendLimit => "hit its spend limit".to_owned(),
        ModelRefusal::RateLimited { .. } => "hit its rate limit".to_owned(),
        ModelRefusal::Overloaded => "was overloaded".to_owned(),
        ModelRefusal::ServerError => "had a server error".to_owned(),
        ModelRefusal::SignedOut => "was signed out".to_owned(),
        ModelRefusal::ContentRefused => "refused what it was sent".to_owned(),
    }
}
