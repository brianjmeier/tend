//! A22 pairing as the phone and the Mac meet it: the phone scans the invitation the Mac's dialog
//! draws, opens N2's sealed line through N2's in-process relay to D17's door, and pairs; the
//! credential it is handed answers the home's daemon (served for real on a temp socket).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;
mod home;

use dioxus::prelude::VNode;
use home::{DOOR, home};
use serde_json::json;
use tend_app::pairing::{Invitation, PairPhone, PairPhoneProps, PairRefusal, Paired};
use tend_line::Request;
use tend_view::BoardPath;
use tend_wire::r#gen::types::GatewayStatus;
use tend_world::Bytes;

async fn release_as(paired: &Paired, bearer: &str) -> u16 {
    let request = Request {
        method: "POST".into(),
        path: "/v1/rpc/host.release".into(),
        headers: vec![("authorization".into(), format!("Bearer {bearer}"))],
        body: Some(Bytes::from(json!({ "stationId": "home" }).to_string())),
    };
    paired.line.request(request).await.unwrap().status
}

#[tokio::test]
async fn a_phone_that_scans_the_homes_invitation_is_paired_and_its_credential_answers_the_home() {
    let h = home("build-7").await;

    let paired = h.scanned(Ok(h.invitation().text())).await.unwrap();

    assert_eq!(paired.doors, vec![DOOR.to_owned()]);
    assert_eq!(Some(paired.fingerprint.clone()), h.gateway.status().fingerprint);
    let listed = h.gateway.status().devices;
    assert_eq!(listed.len(), 1, "the home lists the phone it paired");
    assert_eq!((listed[0].id.as_str(), listed[0].name.as_str()), (paired.device.as_str(), "Pixel"));
    assert_eq!(release_as(&paired, &paired.credential).await, 200, "the minted credential answers the home's daemon");
}

#[tokio::test]
async fn a_code_the_home_does_not_hold_is_refused_in_the_homes_words_and_pairs_nothing() {
    let h = home("build-7").await;
    let mut wrong = h.invitation();
    wrong.code = "ZZZZ-ZZZZ".to_owned();

    let refused = h.scanned(Ok(wrong.text())).await.err().unwrap();

    let PairRefusal::Refused(words) = &refused else { panic!("a wrong code answered {refused:?}") };
    assert!(!words.trim().is_empty(), "the home's refusal carries its words");
    assert_eq!(refused.to_string(), *words, "the phone shows the home's words as they are");
    assert!(h.gateway.status().devices.is_empty());
}

#[tokio::test]
async fn a_code_that_is_not_a_tend_invitation_is_refused_before_any_door_is_dialed() {
    let h = home("build-7").await;

    for text in ["https://example.test/", r#"{"tend":"pair","doors":[],"fingerprint":"f","code":"c"}"#, r#"{"doors":["wss://x"],"fingerprint":"f","code":"c"}"#]
    {
        let refused = h.scanned(Ok(text.to_owned())).await.err().unwrap();
        assert_eq!(refused, PairRefusal::NotAnInvitation, "{text}");
    }
    assert!(h.relay.dialed().is_empty(), "no door was dialed for a code that is not Tend's");
}

#[tokio::test]
async fn a_scan_the_person_closed_pairs_nothing_and_says_why() {
    let h = home("build-7").await;

    let refused = h.scanned(Err("the camera was closed".to_owned())).await.err().unwrap();

    assert_eq!(refused, PairRefusal::NotScanned("the camera was closed".to_owned()));
    assert!(refused.to_string().contains("the camera was closed"));
    assert!(h.relay.dialed().is_empty());
}

#[tokio::test]
async fn an_invitation_naming_another_homes_seal_never_reaches_the_code() {
    let h = home("build-7").await;
    let mut other = h.invitation();
    other.fingerprint = "another-home".to_owned();

    let refused = h.scanned(Ok(other.text())).await.err().unwrap();

    assert!(matches!(refused, PairRefusal::Unreachable(_)), "answered {refused:?}");
    assert!(h.gateway.status().devices.is_empty());
}

fn status(enabled: bool, code: bool, doors: &[&str]) -> GatewayStatus {
    serde_json::from_value(json!({
        "enabled": enabled, "listening": enabled, "port": 7520, "address": null, "addresses": [], "away": null, "devices": [],
        "code": code.then(|| json!({ "code": "ABCD-EFGH", "expiresAt": "2026-10-31T12:10:00Z", "url": null })),
        "fingerprint": "seal-fp",
        "lines": doors.iter().map(|url| json!({ "kind": "lan", "url": url })).collect::<Vec<_>>(),
        "relayUrl": null,
    }))
    .unwrap()
}

#[test]
fn the_invitation_names_every_door_nearest_first_and_reads_back_whole() {
    let invitation = Invitation::of(&status(true, true, &["ws://192.168.1.4:7520", DOOR])).unwrap();

    assert_eq!(invitation.doors, vec!["ws://192.168.1.4:7520".to_owned(), DOOR.to_owned()]);
    assert_eq!((invitation.fingerprint.as_str(), invitation.code.as_str()), ("seal-fp", "ABCD-EFGH"));
    assert_eq!(Invitation::read(&invitation.text()), Some(invitation));
}

#[test]
fn the_qr_text_is_tagged_as_a_tend_pairing_and_a_text_tagged_otherwise_or_not_at_all_reads_as_none() {
    let invitation = Invitation::of(&status(true, true, &[DOOR])).unwrap();
    let text: serde_json::Value = serde_json::from_str(&invitation.text()).unwrap();

    assert_eq!(text, json!({ "tend": "pair", "doors": [DOOR], "fingerprint": "seal-fp", "code": "ABCD-EFGH" }));
    for other in [json!({ "tend": "other", "doors": [DOOR], "fingerprint": "f", "code": "c" }), json!({ "doors": [DOOR], "fingerprint": "f", "code": "c" })] {
        assert_eq!(Invitation::read(&other.to_string()), None, "{other}");
    }
}

#[test]
fn a_home_with_access_off_no_code_or_no_door_offers_no_invitation() {
    assert_eq!(Invitation::of(&status(false, true, &[DOOR])), None);
    assert_eq!(Invitation::of(&status(true, false, &[DOOR])), None);
    assert_eq!(Invitation::of(&status(true, true, &[])), None);
}

fn dialog(status: GatewayStatus) -> common::El {
    common::render(PairPhone, PairPhoneProps { status, children: VNode::empty() }, BoardPath::home())
}

#[test]
fn the_pair_another_phone_dialog_draws_the_invitation_as_a_qr_naming_its_code() {
    let shown = dialog(status(true, true, &[DOOR]));

    let dialog = shown.with("data-pair-phone");
    assert_eq!(dialog.len(), 1);
    assert_eq!(dialog[0].attr("role"), Some("dialog"));
    assert!(shown.words().contains("Pair another phone"));
    let qr = shown.with("data-pair-qr");
    assert_eq!(qr.len(), 1, "one QR");
    assert!(qr[0].attr("src").unwrap().starts_with("data:image/svg+xml;base64,"));
    assert!(qr[0].attr("alt").unwrap().contains("ABCD-EFGH"), "the QR names its code for a screen reader");
    assert!(shown.words().contains("It expires after one use."));
}

#[test]
fn the_dialog_says_why_it_draws_no_qr() {
    for (status, words) in [
        (status(false, true, &[DOOR]), "Phone access is off"),
        (status(true, false, &[DOOR]), "No pairing code is showing"),
        (status(true, true, &[]), "no door a phone can reach"),
    ] {
        let shown = dialog(status);
        assert!(shown.with("data-pair-qr").is_empty(), "{words}");
        assert!(shown.words().contains(words), "{} lacks {words}", shown.words());
    }
}
