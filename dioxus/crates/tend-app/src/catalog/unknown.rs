use dioxus::prelude::*;
use serde_json::Value;

/// What a draw this build cannot show draws instead of nothing: a box naming the kind it was.
#[component]
pub fn ShowUnknown(value: Value) -> Element {
    let kind = value.get("kind").and_then(Value::as_str).map(str::to_owned);
    let logged = kind.clone();
    use_hook(move || tracing::warn!(kind = logged.as_deref().unwrap_or("none"), "a draw this build cannot show"));
    rsx! {
        div { "data-view": "unknown", role: "note",
            match kind {
                Some(kind) => rsx! { "Can't show this {kind}" },
                None => rsx! { "Can't show this" },
            }
        }
    }
}
