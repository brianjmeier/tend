//! A23 the phone runtime: the same-version rule against the home it reaches, deep links that open a
//! board path, and where a download is saved.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use dioxus::prelude::*;
mod home;

use std::path::{Path, PathBuf};

use home::home;
use tend_app::mobile::door::{PairingDoor, PhoneOutdated, PhoneOutdatedProps};
use tend_app::mobile::kept::{self, Kept};
use tend_app::mobile::{Outdated, mobile_launch, opened, same_version, save};
use tend_line::LineFault;
use tend_phone::{DeviceId, SIGNED_OUT};
use tend_view::{BoardPath, Subject};
use tend_wire::next::LinkState;
use tend_wire::stream::BuildId;
use tend_world::{Bytes, FakeWorld};

fn build(text: &str) -> BuildId {
    BuildId::parse(text).unwrap()
}

#[test]
fn a_phone_on_another_build_is_refused_with_the_same_version_line() {
    for (phone, home, words) in [
        ("0.3.0", "0.4.0", "This phone's Tend is older than your Mac's. Update it, then open it again."),
        ("0.4.0", "0.3.0", "Your Mac's Tend is older than this phone's. Update it, then open this app again."),
        ("0.3.0", "build-7", "This phone's Tend and your Mac's are different builds. Install the same one on both, then open this app again."),
    ] {
        let refused = same_version(&build(phone), &build(home)).unwrap_err();

        assert_eq!(refused, Outdated::Skew { phone: build(phone), home: build(home) });
        assert_eq!(refused.to_string(), words);
    }
}

#[test]
fn a_phone_on_the_homes_build_runs() {
    assert_eq!(same_version(&build("0.3.0"), &build("0.3.0")), Ok(()));
}

#[tokio::test]
async fn the_phone_reads_the_homes_build_over_its_line_and_refuses_another() {
    let h = home("0.3.0").await;
    let same = h.scanned(Ok(h.invitation().text())).await.unwrap();
    let other = h.scanned(Ok(h.invitation().text())).await.unwrap();

    assert_eq!(mobile_launch(same.line, build("0.3.0")).check_version().await, Ok(()));
    assert_eq!(mobile_launch(other.line, build("0.2.0")).check_version().await, Err(Outdated::Skew { phone: build("0.2.0"), home: build("0.3.0") }));
}

#[tokio::test]
async fn a_phone_the_home_signed_out_hands_back_the_lines_sign_out_never_a_build_skew() {
    let h = home("0.3.0").await;
    let paired = h.scanned(Ok(h.invitation().text())).await.unwrap();
    h.gateway.revoke(&DeviceId::new(paired.device.clone())).await;
    paired.line.state().wait_for(|state| *state == LinkState::SignedOut).await.unwrap();

    let checked = mobile_launch(paired.line, build("0.3.0")).check_version().await;

    assert_eq!(checked, Err(Outdated::Line(LineFault::Refused(SIGNED_OUT.to_owned()))));
}

fn garden(id: &str) -> Subject {
    Subject::Garden(id.parse().unwrap())
}

fn agent(id: &str) -> Subject {
    Subject::Agent(id.parse().unwrap())
}

fn path(subjects: &[Subject]) -> BoardPath {
    let mut path = BoardPath::home();
    subjects.iter().cloned().for_each(|s| path.open(s));
    path
}

#[test]
fn a_deep_link_opens_its_board_path_from_home_one_board_at_a_time() {
    assert_eq!(opened("tend://open/garden/refunds/agent/s-1"), Some(path(&[garden("refunds"), agent("s-1")])));
    assert_eq!(opened("tend://open/garden/refunds/"), Some(path(&[garden("refunds")])));
    assert_eq!(opened("tend://open/settings"), Some(path(&[Subject::Settings])));
    assert_eq!(opened("tend://open"), Some(BoardPath::home()));
    assert_eq!(opened("tend://open/garden/refunds/garden/refunds"), Some(path(&[garden("refunds")])), "a board twice is risen to");
}

#[test]
fn a_link_that_names_no_board_opens_nothing() {
    for link in [
        "https://tend.test/open/garden/refunds",
        "tend://open/garden",
        "tend://open/shelf/cups",
        "tend://opened/settings",
        "tend://opensettings",
        "tend://opengarden/refunds",
    ] {
        assert_eq!(opened(link), None, "{link}");
    }
}

#[tokio::test]
async fn a_download_is_saved_inside_the_folder_and_never_over_another() {
    let fake = FakeWorld::new();
    let files = fake.world.files.as_ref();
    let dir = Path::new("/phone/Downloads");

    let first = save(files, dir, "report.pdf", Bytes::from_static(b"one")).await.unwrap();
    let second = save(files, dir, "report.pdf", Bytes::from_static(b"two")).await.unwrap();
    let escaped = save(files, dir, "../../etc/passwd", Bytes::from_static(b"three")).await.unwrap();
    let nameless = save(files, dir, "..", Bytes::from_static(b"four")).await.unwrap();

    assert_eq!(first, PathBuf::from("/phone/Downloads/report.pdf"));
    assert_eq!(second, PathBuf::from("/phone/Downloads/report (2).pdf"));
    assert_eq!(escaped, PathBuf::from("/phone/Downloads/passwd"));
    assert_eq!(nameless, PathBuf::from("/phone/Downloads/download"));
    assert_eq!(files.read(&first).await.unwrap(), Bytes::from_static(b"one"), "the first download is kept");
    assert_eq!(files.read(&second).await.unwrap(), Bytes::from_static(b"two"));
}

#[test]
fn the_phone_builds_under_dev_tend_and_asks_for_the_camera_in_the_persons_words() {
    let config: toml::Value = toml::from_str(include_str!("../Dioxus.toml")).unwrap();

    assert_eq!(config["bundle"]["identifier"].as_str(), Some("dev.tend"));
    let asked = config["permissions"]["camera"]["description"].as_str().unwrap();
    assert!(asked.contains("pairing code"), "{asked}");
}

fn kept_pairing() -> Kept {
    Kept { doors: vec!["ws://192.0.2.7:7520/".to_owned()], fingerprint: "seal".to_owned(), device: "d1".to_owned(), credential: "minted".to_owned() }
}

#[tokio::test]
async fn a_pairing_is_kept_across_launches_until_the_home_signs_the_phone_out() {
    let fake = FakeWorld::new();
    let (files, folder) = (fake.world.files.clone(), Path::new("/app"));

    assert_eq!(kept::read(files.as_ref(), folder).await, None, "a phone that never paired keeps nothing");

    kept::keep(files.as_ref(), folder, &kept_pairing()).await.unwrap();
    assert_eq!(kept::read(files.as_ref(), folder).await, Some(kept_pairing()));

    kept::forget(files.as_ref(), folder).await.unwrap();
    assert_eq!(kept::read(files.as_ref(), folder).await, None);
}

#[tokio::test]
async fn a_kept_pairing_that_does_not_read_pairs_again() {
    let fake = FakeWorld::new();
    let (files, folder) = (fake.world.files.clone(), Path::new("/app"));

    files.write_atomic(&folder.join("paired.json"), Bytes::from_static(b"{ not json")).await.unwrap();

    assert_eq!(kept::read(files.as_ref(), folder).await, None);
}

/// The door as its root draws it, the handlers made inside the page's runtime.
#[component]
fn Door(refusal: Option<String>, busy: Option<String>, scanning: bool) -> Element {
    use dioxus::prelude::*;
    rsx! {
        PairingDoor { refusal, busy, scanning, on_scan: |()| {}, on_cancel: |()| {}, camera: rsx! { video { "data-scan": "" } } }
    }
}

fn door(refusal: Option<&str>, busy: Option<&str>, scanning: bool) -> common::El {
    let props = DoorProps { refusal: refusal.map(str::to_owned), busy: busy.map(str::to_owned), scanning };
    common::render(Door, props, BoardPath::home())
}

#[test]
fn a_phone_with_no_home_has_the_one_press_and_where_the_qr_is() {
    let shown = door(None, None, false);

    assert!(words(&shown).contains("Scan the QR Tend shows on your Mac."), "{}", words(&shown));
    assert!(words(&shown).contains("Settings › Phone on your Mac"), "{}", words(&shown));
    let press = shown.with("data-scan-press");
    assert_eq!(press.len(), 1);
    assert!(press[0].text.contains("Scan"), "{}", press[0].text);
    assert_eq!(shown.with("data-face").len(), 1, "Tendy stands at the door");
    assert!(shown.with("data-scan").is_empty(), "no camera until the press");
}

#[test]
fn a_refused_scan_says_why_where_the_hint_stood() {
    let shown = door(Some("The camera wouldn't open."), None, false);

    assert_eq!(shown.with("data-refused")[0].text, "The camera wouldn't open.");
    assert!(shown.with("data-hint").is_empty());
}

#[test]
fn while_scanning_the_camera_shows_and_the_press_gives_way() {
    let shown = door(None, None, true);

    assert_eq!(shown.with("data-scan").len(), 1);
    assert!(shown.with("data-scan-press").is_empty());
    assert!(words(&shown).contains("Cancel"), "{}", words(&shown));
}

#[test]
fn reaching_the_mac_holds_the_press_busy_in_words() {
    let shown = door(None, Some("Reaching your Mac…"), false);

    let press = &shown.with("data-scan-press")[0];
    assert!(press.text.contains("Reaching your Mac…"), "{}", press.text);
    assert_eq!(press.attr("disabled"), Some("true"));
}

#[test]
fn a_phone_of_another_build_reads_one_line_and_nothing_to_press() {
    let shown = common::render(PhoneOutdated, PhoneOutdatedProps { sentence: "This phone's Tend is older than your Mac's.".to_owned() }, BoardPath::home());

    assert!(words(&shown).contains("This phone's Tend is older than your Mac's."), "{}", words(&shown));
    assert!(shown.all().iter().all(|el| el.tag != "button"));
}

fn words(shown: &common::El) -> String {
    shown.all().iter().map(|el| el.text.as_str()).collect::<Vec<_>>().join(" ")
}
