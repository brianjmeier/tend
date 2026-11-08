//! Menu labels stay on one line, cut with an ellipsis, and a cut label shows whole as its tip (R-247).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render, rule};
use tend_app::kit::menu::{MenuWords, MenuWordsProps};
use tend_view::BoardPath;

const SHEET: &str = include_str!("../src/catalog/regions.css");

fn one_line(rule: &str) -> bool {
    ["white-space: nowrap", "overflow: hidden", "text-overflow: ellipsis", "min-width: 0"].iter().all(|part| rule.contains(part))
}

const LONG: &str = "rebase-onto-brian-the-4293-documents-pipeline-register-documents-and-replace-the-old-ones";

// traces: A12 keep "A menu row's label stays on one line, cut with an ellipsis, its whole words its tip"
#[test]
fn a_long_menu_label_renders_on_one_line_with_an_ellipsis_and_its_whole_words_as_its_tip() {
    let page = render(MenuWords, MenuWordsProps { words: LONG.to_owned(), tip: None }, BoardPath::home());
    let tipped = render(MenuWords, MenuWordsProps { words: "End".to_owned(), tip: Some("End this agent for good") }, BoardPath::home());

    let label = page.with("data-menu-words")[0];
    let tip = |page: &El, label| page.tip_of(label).map(|tip| (tip.attr("data-tip").unwrap().to_owned(), tip.attr("data-tip-shows").unwrap().to_owned()));
    assert_eq!(label.words(), LONG);
    assert_eq!(tip(&page, label), Some((LONG.to_owned(), "when-cut".to_owned())));
    assert_eq!(
        tip(&tipped, tipped.with("data-menu-words")[0]),
        Some(("End this agent for good".to_owned(), "always".to_owned())),
        "a row with a tip of its own keeps it"
    );
    assert!(one_line(rule("[data-menu-words]", SHEET)), "{}", rule("[data-menu-words]", SHEET));
}
