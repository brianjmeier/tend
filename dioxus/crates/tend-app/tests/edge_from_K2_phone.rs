//! What K2's A4 board and A24 windows need from K4's A22 pairing and A23 phone: a deep link turned
//! into the one board path a pane holds (Home first, each board opened over the one before, no
//! board twice), drawn by the board's own crumbs, and a pairing dialog that stands on its own,
//! taking nothing from the board and drawing none of its chrome.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render, render_bare};
use dioxus::prelude::*;
use tend_app::board::{PaneHead, PaneHeadProps};
use tend_app::mobile::opened;
use tend_app::pairing::PairPhone;
use tend_view::{BoardPath, Subject};
use tend_wire::r#gen::types::GatewayStatus;

fn garden(id: &str) -> Subject {
    Subject::Garden(id.parse().unwrap())
}

fn agent(session: &str) -> Subject {
    Subject::Agent(session.parse().unwrap())
}

fn tendy(id: &str) -> Subject {
    Subject::CodeTendy(id.parse().unwrap())
}

fn link(text: &str) -> BoardPath {
    opened(text).unwrap_or_else(|| panic!("{text} opens nothing"))
}

/// The path as A24 restores a pane: its subjects opened in turn over Home.
fn restored(path: &BoardPath) -> BoardPath {
    let mut back = BoardPath::home();
    path.subjects().iter().cloned().for_each(|s| back.open(s));
    back
}

#[test]
fn a_link_to_an_agent_in_its_garden_opens_home_then_the_garden_then_the_agent() {
    let path = link("tend://open/garden/payments/agent/s-bold-finch");
    assert_eq!(path.subjects(), [Subject::Home, garden("payments"), agent("s-bold-finch")]);
}

#[test]
fn a_bare_link_opens_home_and_a_settings_link_opens_settings_over_it() {
    assert_eq!(link("tend://open").subjects(), [Subject::Home]);
    assert_eq!(link("tend://open/settings").subjects(), [Subject::Home, Subject::Settings]);
}

#[test]
fn a_link_to_a_code_tendy_opens_it_over_home() {
    assert_eq!(link("tend://open/code-tendy/larder").subjects(), [Subject::Home, tendy("larder")]);
}

#[test]
fn a_link_naming_a_board_already_on_its_path_rises_to_it_as_a_press_would() {
    let path = link("tend://open/garden/payments/agent/s-bold-finch/garden/payments");
    assert_eq!(path.subjects(), [Subject::Home, garden("payments")], "the link holds no board twice, as BoardPath::open never does");
}

#[test]
fn a_link_that_is_not_a_tend_board_link_opens_nothing() {
    for text in [
        "https://example.com/garden/payments",
        "tend://elsewhere/garden/payments",
        "tend://open/garden",
        "tend://open/nowhere/x",
        "tend://open/agent/",
        "tend://opensettings",
        "tend://opengarden/payments",
    ] {
        assert_eq!(opened(text), None, "{text} must leave the open board where it is");
    }
}

#[test]
fn a_link_with_one_bad_step_opens_nothing_rather_than_the_steps_before_it() {
    assert_eq!(opened("tend://open/garden/payments/nowhere/x"), None);
}

#[test]
fn a_linked_path_is_the_one_a_pane_restores_from_its_subjects() {
    for text in ["tend://open", "tend://open/settings", "tend://open/garden/payments/agent/s-bold-finch", "tend://open/agent/s-bold-finch/garden/payments"] {
        let path = link(text);
        assert_eq!(restored(&path), path, "{text} must survive A24's save and restore unchanged");
        assert_eq!(path.subjects().first(), Some(&Subject::Home), "{text} must start at Home so a pane can rise back");
    }
}

#[test]
fn the_board_draws_a_linked_path_as_its_crumbs_with_the_linked_board_open() {
    let path = link("tend://open/garden/payments/agent/s-bold-finch");
    let page = render(PaneHead, PaneHeadProps { path: path.clone() }, path);
    let crumbs = page.with("data-crumb");
    let words: Vec<String> = crumbs.iter().map(|el| el.words()).collect();
    assert_eq!(words, ["Home", "Payments", "bold-finch"]);
    assert_eq!(crumbs[2].attr("aria-current"), Some("page"));
}

fn status(enabled: bool, code: bool, lines: bool) -> GatewayStatus {
    serde_json::from_value(serde_json::json!({
        "enabled": enabled,
        "listening": enabled,
        "port": 7777,
        "address": null,
        "addresses": [],
        "away": null,
        "devices": [],
        "code": if code { serde_json::json!({ "code": "QX7-42", "expiresAt": "2026-11-01T12:00:00Z", "url": null }) } else { serde_json::Value::Null },
        "fingerprint": "sha256:abcd",
        "lines": if lines { serde_json::json!([{ "kind": "relay", "url": "wss://relay.example/home" }]) } else { serde_json::json!([]) },
        "relayUrl": null,
    }))
    .unwrap()
}

fn ready_alone() -> Element {
    rsx! { PairPhone { status: status(true, true, true) } }
}

fn off_alone() -> Element {
    rsx! { PairPhone { status: status(false, true, true) } }
}

fn board_chrome(page: &El) -> Vec<&'static str> {
    ["data-board", "data-region", "data-pane-head", "data-crumb", "data-toasts"].into_iter().filter(|name| !page.with(name).is_empty()).collect()
}

#[test]
fn the_pair_dialog_draws_its_qr_under_no_board_context() {
    let page = render_bare(ready_alone);
    let images = page.tagged("img");
    assert_eq!(images.len(), 1, "one QR");
    assert!(images[0].attr("alt").unwrap_or_default().contains("QX7-42"), "the QR's alt names the code a person can type instead");
}

#[test]
fn the_pair_dialog_with_access_off_draws_no_qr_and_says_why() {
    let page = render_bare(off_alone);
    assert!(page.tagged("img").is_empty());
    assert!(!page.words().is_empty(), "it says what is missing");
}

#[test]
fn the_pair_dialog_draws_none_of_the_board_and_no_toast_holder_of_its_own() {
    assert_eq!(board_chrome(&render_bare(ready_alone)), Vec::<&str>::new(), "A4 gives the dialog no slot, and toasts rise under the route's one holder");
    let inside =
        render(PairPhone, tend_app::pairing::PairPhoneProps { status: status(true, true, true), children: dioxus::prelude::VNode::empty() }, BoardPath::home());
    assert_eq!(board_chrome(&inside), Vec::<&str>::new());
}
