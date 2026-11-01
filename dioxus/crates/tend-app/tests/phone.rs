//! A23 the phone runtime: the same-version rule against the home it reaches, deep links that open a
//! board path, and where a download is saved.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod home;

use std::path::{Path, PathBuf};

use home::home;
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
    for (phone, home, remedy) in [
        ("0.3.0", "0.4.0", "Update this app, then open it again."),
        ("0.4.0", "0.3.0", "Update Tend there, then open this app again."),
        ("0.3.0", "build-7", "Install the same Tend build on both, then open this app again."),
    ] {
        let refused = same_version(&build(phone), &build(home)).unwrap_err();

        assert_eq!(refused, Outdated::Skew { phone: build(phone), home: build(home) });
        assert_eq!(refused.to_string(), format!("This app runs Tend {phone}; the Tend it reached runs {home}. {remedy}"));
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
