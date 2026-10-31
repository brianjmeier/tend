#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::time::Duration;

use tend_app::options::Options;

fn args(list: &[&str]) -> Vec<String> {
    list.iter().map(|arg| arg.to_string()).collect()
}

#[test]
fn takes_the_install_folder_and_self_check_from_arguments() {
    let options = Options::parse(args(&["--under", "/tmp/a", "--self-check", "5", "--session", "s1"]), Some("/tmp/env".into())).unwrap();
    assert_eq!(options, Options { under: PathBuf::from("/tmp/a"), self_check: Some(Duration::from_secs(5)), session: Some("s1".into()), say: None });
}

#[test]
fn falls_back_to_the_install_folder_from_the_environment() {
    let options = Options::parse(args(&[]), Some("/tmp/env".into())).unwrap();
    assert_eq!(options, Options { under: PathBuf::from("/tmp/env"), self_check: None, session: None, say: None });
}

#[test]
fn takes_the_words_the_self_check_types() {
    let options = Options::parse(args(&["--under", "/tmp/a", "--say", "hello there"]), None).unwrap();
    assert_eq!(options.say.as_deref(), Some("hello there"));
}

#[test]
fn refuses_to_guess_an_install() {
    assert!(Options::parse(args(&[]), None).is_err());
}

#[test]
fn refuses_an_unknown_argument() {
    assert!(Options::parse(args(&["--under", "/tmp/a", "--loud"]), None).is_err());
}
