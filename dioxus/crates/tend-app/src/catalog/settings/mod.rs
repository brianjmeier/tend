use dioxus::prelude::*;
use tend_wire::next::SettingsSection as Section;

#[component]
pub fn SettingsSection(section: Section) -> Element {
    let _unbuilt = section;
    rsx! {
        div { "data-own": "section" }
    }
}
