#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::time::Duration;

use tend_view::{Attention, Dot, Pose, Resolved, WorkState, resolve, roll_up};

fn working() -> WorkState {
    WorkState::Working { verb: "building".to_owned() }
}

fn stalled() -> WorkState {
    WorkState::Stalled { silent_for: Duration::from_secs(18 * 60) }
}

fn waiting() -> WorkState {
    WorkState::WaitingOnYou { ask: "ask-7".parse().unwrap(), since: "2026-01-05T08:02:00Z".parse().unwrap() }
}

fn resolved(dot: Dot, pose: Pose, word: &str) -> Resolved {
    Resolved { dot, pose, word: word.to_owned() }
}

#[test]
fn each_state_resolves_to_one_dot_one_pose_and_one_plain_word() {
    let table = [
        (working(), resolved(Dot::None, Pose::Working, "building")),
        (stalled(), resolved(Dot::Stall, Pose::Quiet, "silent 18 min")),
        (waiting(), resolved(Dot::You, Pose::Attentive, "waiting on you")),
        (WorkState::Done { handed_to: Some("builder".parse().unwrap()) }, resolved(Dot::None, Pose::Presenting, "handed to builder")),
        (WorkState::Done { handed_to: None }, resolved(Dot::None, Pose::Presenting, "done")),
        (WorkState::Waits { for_step: "spec".to_owned() }, resolved(Dot::None, Pose::Quiet, "waits for spec")),
        (WorkState::Idle, resolved(Dot::None, Pose::Quiet, "idle")),
        (WorkState::StoppedByDaemon, resolved(Dot::None, Pose::Quiet, "interrupted by a restart")),
    ];

    for (state, expected) in table {
        assert_eq!(resolve(&state), expected, "{state:?}");
    }
}

#[test]
fn a_long_silence_reads_in_hours() {
    let state = WorkState::Stalled { silent_for: Duration::from_secs(2 * 60 * 60 + 5 * 60) };

    assert_eq!(resolve(&state).word, "silent 2 h");
}

#[test]
fn a_garden_rolls_up_its_cells_and_takes_the_strongest_dot() {
    let calm = roll_up(&[working(), WorkState::Idle, WorkState::StoppedByDaemon]);
    let asking = roll_up(&[working(), waiting()]);
    let stuck = roll_up(&[working(), waiting(), stalled()]);

    assert_eq!(calm, Attention { working: 1, stalled: 0, waiting: 0 });
    assert_eq!((calm.dot(), asking.dot(), stuck.dot()), (Dot::None, Dot::You, Dot::Stall));
}

#[test]
fn one_stalled_cell_makes_its_garden_red_and_leaves_the_home_count_unchanged() {
    let garden = [working(), working()];
    let other = [working()];
    let home_before: Vec<WorkState> = garden.iter().chain(&other).cloned().collect();
    let with_stall: Vec<WorkState> = garden.iter().cloned().chain([stalled()]).collect();
    let home_after: Vec<WorkState> = with_stall.iter().chain(&other).cloned().collect();

    assert_eq!(roll_up(&with_stall).dot(), Dot::Stall);
    assert_eq!(roll_up(&home_after).working, roll_up(&home_before).working);
}

#[test]
fn an_empty_garden_asks_for_nothing() {
    assert_eq!(roll_up(&[]), Attention::default());
    assert_eq!(Attention::default().dot(), Dot::None);
}
