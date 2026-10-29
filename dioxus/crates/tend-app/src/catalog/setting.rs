use dioxus::prelude::*;
use tend_wire::next::Setting;

#[component]
pub fn ShowSetting(entry: Setting) -> Element {
    let _unbuilt = entry;
    rsx! {
        div { "data-view": "setting" }
    }
}
