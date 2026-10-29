use dioxus::prelude::*;
use tend_view::BoardPath;
use tend_wire::next::Opens;

/// A press that opens another board over the open one, through the app's board path.
#[component]
pub fn ShowOpens(entry: Opens) -> Element {
    let path = try_use_context::<Signal<BoardPath>>();
    let Opens { label, subject } = entry;
    rsx! {
        button {
            "data-view": "opens",
            r#type: "button",
            onclick: move |_| {
                if let Some(mut path) = path {
                    path.write().open(subject.clone());
                }
            },
            "{label}"
            span { aria_hidden: "true", " →" }
        }
    }
}
