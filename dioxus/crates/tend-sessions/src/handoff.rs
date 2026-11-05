//! What the program a move lands on is told: a limit's move hands it the work to own, and a move
//! back up hands it the conversation to carry on.

use tend_models::Why;
use tend_programs::{Credential, ModelRefusal, Route};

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

/// A route as its program, model and credential name it.
fn label(route: &Route) -> String {
    let model = route.model.as_ref().map(|model| format!(" · {model}")).unwrap_or_default();
    let on = match &route.credential {
        Credential::Home(name) | Credential::Tag(name) => format!(" on {name}"),
        Credential::Own => String::new(),
    };
    format!("{}{model}{on}", route.program)
}

/// What the route a refusal left came to.
fn reached(refusal: &ModelRefusal) -> String {
    match refusal {
        ModelRefusal::Spent { window, .. } if window.as_str() == "usage" => "hit its usage limit".to_owned(),
        ModelRefusal::Spent { window, .. } => format!("hit its {} usage limit", window.as_str().replace('_', "-")),
        ModelRefusal::SpendLimit => "hit its spend limit".to_owned(),
        ModelRefusal::RateLimited { .. } => "hit its rate limit".to_owned(),
        ModelRefusal::Overloaded => "was overloaded".to_owned(),
        ModelRefusal::ServerError => "had a server error".to_owned(),
        ModelRefusal::SignedOut => "was signed out".to_owned(),
        ModelRefusal::ContentRefused => "refused what it was sent".to_owned(),
    }
}
