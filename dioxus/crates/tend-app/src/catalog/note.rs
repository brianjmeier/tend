use dioxus::prelude::*;
use tend_wire::next::Note;

#[component]
pub fn ShowNote(entry: Note) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "note" }
    }
}
