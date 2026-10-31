//! How long an ask or a press has left, as a bar that shrinks to nothing; never a count of seconds.
//! The bar is read against the app's wall clock, `Arc<dyn Clock>` from the root context.

use std::sync::Arc;
use std::time::Duration;

use dioxus::prelude::*;
use tend_view::At;
use tend_wire::next::TimeLeft;
use tend_world::Clock;

/// The share of `ms` after `started_at` still left at `now`, from 1 (all of it) to 0 (none).
pub fn share_left(started_at: At, ms: u64, now: At) -> f64 {
    if ms == 0 {
        return 0.0;
    }
    let spent = Duration::try_from(now.duration_since(started_at)).unwrap_or_default();
    let spent = u64::try_from(spent.as_millis()).unwrap_or(u64::MAX).min(ms);
    (ms - spent) as f64 / ms as f64
}

#[component]
pub fn ShowTimeLeft(entry: TimeLeft) -> Element {
    let clock = use_context::<Arc<dyn Clock>>();
    let TimeLeft { started_at, ms } = entry;
    let left = share_left(started_at, ms, clock.wall());
    let percent = (left * 100.0).round();
    let remaining = (left * ms as f64).round();
    let ends = started_at.saturating_add(Duration::from_millis(ms)).map_or_else(|_| started_at.to_string(), |at| at.to_string());
    rsx! {
        div { "data-view": "timeLeft", role: "meter", aria_label: "Time left", aria_valuemin: "0", aria_valuemax: "100", aria_valuenow: "{percent}",
            aria_valuetext: "until {ends}",
            span { "data-bar": "", style: "width: {percent}%; animation-duration: {remaining}ms" }
        }
    }
}
