#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::time::Duration;

use tend_app::options::Options;
use tend_world::{Build, Placement};

fn args(list: &[&str]) -> Vec<String> {
    list.iter().map(|arg| arg.to_string()).collect()
}

#[test]
fn takes_the_install_folder_and_self_check_from_arguments() {
    let options = Options::parse(args(&["--under", "/tmp/a", "--self-check", "5", "--session", "s1"]), Some("/tmp/env".into())).unwrap();
    assert_eq!(options, Options { under: Some(PathBuf::from("/tmp/a")), self_check: Some(Duration::from_secs(5)), session: Some("s1".into()), say: None });
}

#[test]
fn falls_back_to_the_install_folder_from_the_environment() {
    let options = Options::parse(args(&[]), Some("/tmp/env".into())).unwrap();
    assert_eq!(options, Options { under: Some(PathBuf::from("/tmp/env")), self_check: None, session: None, say: None });
}

#[test]
fn takes_the_words_the_self_check_types() {
    let options = Options::parse(args(&["--under", "/tmp/a", "--say", "hello there"]), None).unwrap();
    assert_eq!(options.say.as_deref(), Some("hello there"));
}

// traces: C3 keep "A development build derives its Install from its checkout"
#[test]
fn with_no_folder_a_development_build_runs_on_its_checkouts_install() {
    let options = Options::parse(args(&[]), None).unwrap();

    let placement = options.placement(&Build::Checkout("/Users/someone/dev/tend".into()));

    assert_eq!(placement, Placement::Checkout("/Users/someone/dev/tend".into()));
}

#[test]
fn a_folder_given_is_the_install_whatever_the_build() {
    let options = Options::parse(args(&["--under", "/tmp/a"]), None).unwrap();

    assert_eq!(options.placement(&Build::Checkout("/Users/someone/dev/tend".into())), Placement::Under("/tmp/a".into()));
    assert_eq!(options.placement(&Build::Released), Placement::Under("/tmp/a".into()));
}

// traces: C3 keep "The person's install is the one the install file names, wherever the app is opened from"
#[test]
fn a_released_build_with_no_folder_runs_on_the_persons_install_wherever_it_was_opened_from() {
    let options = Options::parse(args(&[]), None).unwrap();

    assert_eq!(options.placement(&Build::Released), Placement::Home);
}

#[test]
fn refuses_an_unknown_argument() {
    assert!(Options::parse(args(&["--under", "/tmp/a", "--loud"]), None).is_err());
}
