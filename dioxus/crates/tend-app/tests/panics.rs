//! A component's panic reaches the window in its own words, not as Dioxus's `Any { .. }`.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::render_settled;
use dioxus::prelude::*;
use tend_app::desktop::panics::{Caught, keep_panic_words};

#[component]
fn Broken() -> Element {
    panic!("the words of this panic")
}

#[component]
fn Page() -> Element {
    rsx! {
        Caught {
            Broken {}
        }
    }
}

#[test]
fn a_panic_in_a_component_shows_its_words_on_the_window() {
    keep_panic_words();

    let page = render_settled(Page);

    let alert = page.with("data-panic");
    assert!(alert[0].text.contains("the words of this panic"), "{}", alert[0].text);
}
