use dioxus::prelude::*;
use tend_wire::next::Heading;

/// The HTML heading of the entry's level, kept between 1 and 6.
#[component]
pub fn ShowHeading(entry: Heading) -> Element {
    let text = entry.text;
    match entry.level {
        0 | 1 => rsx! { h1 { "data-view": "heading", "{text}" } },
        2 => rsx! { h2 { "data-view": "heading", "{text}" } },
        3 => rsx! { h3 { "data-view": "heading", "{text}" } },
        4 => rsx! { h4 { "data-view": "heading", "{text}" } },
        5 => rsx! { h5 { "data-view": "heading", "{text}" } },
        _ => rsx! { h6 { "data-view": "heading", "{text}" } },
    }
}
