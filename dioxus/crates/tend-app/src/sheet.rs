//! The compiled Tailwind sheet (`build.rs` makes it from `tailwind.css`, the fonts inside it), which
//! every root puts on its page.

pub const SHEET: &str = include_str!(concat!(env!("OUT_DIR"), "/tailwind.css"));

/// A page with no appearance setting behind it wears whatever the system does.
pub const FOLLOW_THE_SYSTEM: &str = "document.documentElement.dataset.appearance = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';";

/// The sheet and the faces' atlases on a page dx bundles: the web's and the phone's, whose page no
/// sheet route serves. Its own component so the sheet is read once, not on every render of a root.
#[dioxus::prelude::component]
pub fn Sheet() -> dioxus::prelude::Element {
    use dioxus::prelude::*;
    rsx! {
        document::Style { "{SHEET}" }
        crate::face::BundledAtlases {}
    }
}
