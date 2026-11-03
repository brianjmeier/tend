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

fn standing(_: &Subject) -> bool {
    true
}

#[test]
fn back_returns_to_the_board_shown_before_and_forward_undoes_it() {
    let mut path = BoardPath::home();
    path.open(garden());
    path.open(agent());

    path.go_back(standing);
    assert_eq!(path.open_board(), garden());
    assert_eq!(path.back_to(standing), Some(&Subject::Home));
    assert_eq!(path.forward_to(standing), Some(&agent()));

    path.go_forward(standing);
    assert_eq!(path.subjects(), [Subject::Home, garden(), agent()]);
    assert_eq!(path.forward_to(standing), None);
}

#[test]
fn a_new_path_has_nowhere_to_walk() {
    let mut path = BoardPath::home();

    assert_eq!(path.back_to(standing), None);
    assert_eq!(path.forward_to(standing), None);
    path.go_back(standing);
    assert_eq!(path, BoardPath::home());
}

#[test]
fn rising_is_a_step_of_its_own_that_back_returns_from() {
    let mut path = BoardPath::home();
    path.open(garden());

    path.rise();
    assert_eq!(path.open_board(), Subject::Home);

    path.go_back(standing);
    assert_eq!(path.open_board(), garden());
}

#[test]
fn opening_what_is_already_open_or_rising_from_home_is_no_step() {
    let mut path = BoardPath::home();

    path.rise();
    path.open(Subject::Home);

    assert_eq!(path.back_to(standing), None);
}

#[test]
fn going_somewhere_new_forgets_the_way_forward() {
    let mut path = BoardPath::home();
    path.open(garden());
    path.go_back(standing);

    path.open(agent());

    assert_eq!(path.forward_to(standing), None);
}

#[test]
fn a_walk_passes_over_a_board_that_no_longer_stands() {
    let mut path = BoardPath::home();
    path.open(agent());
    path.open(garden());
    let gone = agent();
    let stands = |subject: &Subject| *subject != gone;

    assert_eq!(path.back_to(stands), Some(&Subject::Home));
    path.go_back(stands);
    assert_eq!(path.open_board(), Subject::Home);
    assert_eq!(path.back_to(stands), None);
}

#[test]
fn nothing_standing_behind_leaves_the_path_where_it_is() {
    let mut path = BoardPath::home();
    path.open(garden());
    path.open(agent());
    let stands = |subject: &Subject| *subject == agent();

    assert_eq!(path.back_to(stands), None);
    path.go_back(stands);

    assert_eq!(path.open_board(), agent());
}

#[test]
fn a_board_left_for_good_is_on_no_step_of_the_history_either() {
    let mut path = BoardPath::home();
    path.open(agent());
    path.rise();
    path.open(garden());
    path.open(agent());

    path.leave_for(garden());

    assert_eq!(path.open_board(), garden());
    let mut walked = Vec::new();
    while let Some(to) = path.back_to(standing).cloned() {
        walked.push(to);
        path.go_back(standing);
    }
    assert_eq!(walked, [Subject::Home]);
}

#[test]
fn history_keeps_its_last_fifty_steps() {
    let mut path = BoardPath::home();
    for _ in 0..60 {
        path.open(garden());
        path.rise();
    }

    let mut steps = 0;
    while path.back_to(standing).is_some() {
        path.go_back(standing);
        steps += 1;
    }

    assert_eq!(steps, 50);
}

#[test]
fn a_path_restored_from_its_parts_is_the_path_it_was() {
    let mut path = BoardPath::home();
    path.open(garden());
    path.open(agent());
    path.go_back(standing);

    let restored = BoardPath::restored(path.subjects().to_vec(), path.behind().to_vec(), path.ahead().to_vec());

    assert_eq!(restored, path);
}

#[test]
fn a_restored_path_still_starts_at_home_and_holds_no_board_twice() {
    let restored = BoardPath::restored(vec![garden(), garden()], vec![vec![agent(), agent()]], Vec::new());

    assert_eq!(restored.subjects(), [Subject::Home, garden()]);
    assert_eq!(restored.behind(), [vec![Subject::Home, agent()]]);
}
