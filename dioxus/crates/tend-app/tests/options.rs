#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::time::Duration;

use tend_app::options::Options;

fn args(list: &[&str]) -> Vec<String> {
    list.iter().map(|arg| arg.to_string()).collect()
}

#[test]
fn takes_the_socket_and_self_check_from_arguments() {
    let options = Options::parse(args(&["--socket", "/tmp/a.sock", "--self-check", "5", "--session", "s1"]), Some("/tmp/env.sock".into())).unwrap();
    assert_eq!(options, Options { socket: PathBuf::from("/tmp/a.sock"), self_check: Some(Duration::from_secs(5)), session: Some("s1".into()), say: None });
}

#[test]
fn falls_back_to_the_socket_from_the_environment() {
    let options = Options::parse(args(&[]), Some("/tmp/env.sock".into())).unwrap();
    assert_eq!(options, Options { socket: PathBuf::from("/tmp/env.sock"), self_check: None, session: None, say: None });
}

#[test]
fn takes_the_words_the_self_check_types() {
    let options = Options::parse(args(&["--socket", "/tmp/a.sock", "--say", "hello there"]), None).unwrap();
    assert_eq!(options.say.as_deref(), Some("hello there"));
}

#[test]
fn refuses_to_guess_a_socket() {
    assert!(Options::parse(args(&[]), None).is_err());
}

#[test]
fn refuses_an_unknown_argument() {
    assert!(Options::parse(args(&["--socket", "/tmp/a.sock", "--loud"]), None).is_err());
}
