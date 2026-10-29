#![allow(clippy::unwrap_used, clippy::expect_used)]

use tend_view::{BoardPath, Subject};

fn garden() -> Subject {
    Subject::Garden("payments".parse().unwrap())
}

fn agent() -> Subject {
    Subject::Agent("s-bold-finch".parse().unwrap())
}

#[test]
fn a_new_path_has_home_open() {
    assert_eq!(BoardPath::home().subjects(), [Subject::Home]);
}

#[test]
fn opening_a_board_puts_it_on_top_of_the_board_it_was_opened_from() {
    let mut path = BoardPath::home();

    path.open(garden());
    path.open(agent());

    assert_eq!(path.subjects(), [Subject::Home, garden(), agent()]);
}

#[test]
fn rising_returns_to_the_board_the_open_one_was_opened_from() {
    let mut path = BoardPath::home();
    path.open(garden());
    path.open(agent());

    path.rise();

    assert_eq!(path.subjects(), [Subject::Home, garden()]);
}

#[test]
fn opening_a_board_already_on_the_path_rises_to_it_instead_of_repeating_it() {
    let mut path = BoardPath::home();
    path.open(garden());
    path.open(agent());

    path.open(garden());
    let mut home = path.clone();
    home.open(Subject::Home);

    assert_eq!(path.subjects(), [Subject::Home, garden()]);
    assert_eq!(home.subjects(), [Subject::Home]);
}

#[test]
fn rising_from_home_stays_on_home() {
    let mut path = BoardPath::home();

    path.rise();

    assert_eq!(path.subjects(), [Subject::Home]);
}
